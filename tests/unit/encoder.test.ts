import { describe, expect, test } from "vite-plus/test";
import { TerrainRGB, Terrarium } from "../../src/lib";
import {
  encodeTerrainRGB,
  encodeTerrarium,
  writeTerrainRGBPixel,
  writeTerrariumPixel,
} from "../../src/lib/encoder";
import { decodePng, mockFetch, terrainRgb, terrarium, toPng } from "../helpers";

const SIZE = 256;
const url = "https://tiles.test/{z}/{x}/{y}.png";

function code(data: Uint8Array, k: number): number {
  return (data[k * 4] << 16) | (data[k * 4 + 1] << 8) | data[k * 4 + 2];
}

function grid(elevations: number[]) {
  return { width: elevations.length, height: 1, elevations };
}

/** Pseudo-random RGBA tile with opaque pixels whose codes stay below `maxCode`. */
function randomTile(maxCode: number): Uint8Array {
  const data = new Uint8Array(SIZE * SIZE * 4);
  let seed = 42;

  for (let k = 0; k < SIZE * SIZE; k += 1) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const v = seed % maxCode;

    data.set([v >> 16, (v >> 8) & 255, v & 255, k % 97 === 0 ? 0 : 255], k * 4);
  }

  return data;
}

describe("round trip through getTileElevations", () => {
  test.for([
    { Dem: Terrarium, encode: encodeTerrarium, maxCode: 256 ** 3 },
    { Dem: TerrainRGB, encode: encodeTerrainRGB, maxCode: 2_621_440 },
  ])("$Dem.name gives back the same bytes", async ({ Dem, encode, maxCode }, { expect }) => {
    const source = randomTile(maxCode);
    const expected = source.slice();

    for (let k = 0; k < SIZE * SIZE; k += 1) {
      if (expected[k * 4 + 3] === 0) {
        expected.fill(0, k * 4, k * 4 + 3);
      }
    }

    mockFetch({ "https://tiles.test/10/600/400.png": toPng(source, SIZE) });
    const tile = await new Dem(url, { decode: decodePng }).getTileElevations(10, 600, 400);

    expect(tile).toBeDefined();
    expect(encode(tile!)).toEqual({ data: expected, width: SIZE, height: SIZE });
  });

  test("every Terrarium code survives a float32 decode", () => {
    const elevations = new Float32Array(256 ** 3);

    for (let v = 0; v < elevations.length; v += 1) {
      elevations[v] = (v >> 16) * 256 + ((v >> 8) & 255) + (v & 255) / 256 - 32768;
    }

    const { data } = encodeTerrarium({ width: 4096, height: 4096, elevations });
    let mismatches = 0;

    for (let v = 0; v < elevations.length; v += 1) {
      if (code(data, v) !== v || data[v * 4 + 3] !== 255) {
        mismatches += 1;
      }
    }

    expect(mismatches).toBe(0);
  });
});

describe("pixel values", () => {
  test.for([
    { encode: encodeTerrarium, color: terrarium },
    { encode: encodeTerrainRGB, color: terrainRgb },
  ])("match the reference encodings", ({ encode, color }, { expect }) => {
    const heights = [-25, 0, 12.5, 256, 700.5, 8848.8];
    const { data } = encode(grid(heights));

    expect(Array.from(data)).toEqual(heights.flatMap(color));
  });

  test.for([
    { encode: encodeTerrarium, name: "Terrarium" },
    { encode: encodeTerrainRGB, name: "TerrainRGB" },
  ])("$name writes NaN as a transparent black pixel", ({ encode }, { expect }) => {
    const { data } = encode(grid([NaN, 100]));

    expect(Array.from(data.subarray(0, 4))).toEqual([0, 0, 0, 0]);
    expect(data[7]).toBe(255);
  });

  test.for([
    { encode: encodeTerrarium, min: -32768, max: 32768 - 1 / 256, offset: 32768, scale: 256 },
    { encode: encodeTerrainRGB, min: -10000, max: 1_667_721.5, offset: 10000, scale: 10 },
  ])("clamps to [$min, $max]", ({ encode, min, max, offset, scale }, { expect }) => {
    const { data } = encode(grid([min - 1, -Infinity, max + 1, Infinity, min, max]));
    const codes = [0, 1, 2, 3, 4, 5].map((k) => code(data, k));
    const top = 256 ** 3 - 1;

    expect(codes).toEqual([0, 0, top, top, 0, top]);
    expect((top / scale - offset).toFixed(4)).toBe(max.toFixed(4));
  });
});

describe("step", () => {
  test("rounds Terrarium heights to the nearest multiple", () => {
    const { data } = encodeTerrarium(grid([100.06, 100.07, -3.2, 5.5]), { step: 1 / 8 });
    const heights = [0, 1, 2, 3].map((k) => code(data, k) / 256 - 32768);

    expect(heights).toEqual([100, 100.125, -3.25, 5.5]);
  });

  test("rounds Terrain RGB heights to whole metres", () => {
    const { data } = encodeTerrainRGB(grid([10.4, 10.5, -0.6]), { step: 1 });
    const heights = [0, 1, 2].map((k) => code(data, k) / 10 - 10000);

    expect(heights).toEqual([10, 11, -1]);
  });

  test("leaves NaN transparent and still clamps", () => {
    const { data } = encodeTerrarium(grid([NaN, 40000]), { step: 1 / 8 });

    expect(data[3]).toBe(0);
    expect(code(data, 1)).toBe(256 ** 3 - 1);
  });

  test.for([0, -1, NaN, Infinity])("rejects step %s", (step, { expect }) => {
    expect(() => encodeTerrarium(grid([0]), { step })).toThrow(RangeError);
    expect(() => writeTerrainRGBPixel(new Uint8Array(4), 0, 0, step)).toThrow(RangeError);
  });
});

test("rejects elevations that do not match the tile size", () => {
  expect(() => encodeTerrarium({ width: 2, height: 2, elevations: [0, 0, 0] })).toThrow(RangeError);
});

test("pixel writers fill one pixel at an offset", () => {
  const target = new Uint8Array(12).fill(7);

  writeTerrariumPixel(target, 4, 100.06, 1 / 8);
  writeTerrainRGBPixel(target, 8, NaN);

  expect(Array.from(target)).toEqual([7, 7, 7, 7, ...terrarium(100), 0, 0, 0, 0]);
});
