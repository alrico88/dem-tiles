import type { DecodedTile } from "./base";

export interface EncodeOptions {
  /**
   * Rounds heights to the nearest multiple of this many metres before encoding,
   * which makes smaller PNGs. Defaults to the format's full precision: 1/256 m
   * for Terrarium and 0.1 m for Terrain RGB.
   */
  step?: number;
}

/**
 * Elevations to encode. `TileElevations` from `getTileElevations` fits as is.
 */
export interface ElevationGrid {
  width: number;
  height: number;
  /** Elevation in metres in row-major order. NaN pixels become transparent. */
  elevations: ArrayLike<number>;
}

/**
 * Encoded RGBA pixels. A `DecodedTile` whose data is always a `Uint8Array`.
 */
export interface EncodedTile extends DecodedTile {
  data: Uint8Array;
}

type PixelTarget = Uint8Array | Uint8ClampedArray;

const MAX_CODE = 256 ** 3 - 1;

function checkStep(step: number | undefined): void {
  if (step !== undefined && !(step > 0 && Number.isFinite(step))) {
    throw new RangeError(`Expected a positive finite step, got ${step}`);
  }
}

function writePixel(
  target: PixelTarget,
  offset: number,
  meters: number,
  step: number | undefined,
  toCode: (meters: number) => number,
): void {
  if (Number.isNaN(meters)) {
    target.fill(0, offset, offset + 4);

    return;
  }

  const quantized = step === undefined ? meters : Math.round(meters / step) * step;
  const code = Math.min(Math.max(Math.round(toCode(quantized)), 0), MAX_CODE);

  target[offset] = code >> 16;
  target[offset + 1] = (code >> 8) & 255;
  target[offset + 2] = code & 255;
  target[offset + 3] = 255;
}

function terrariumCode(meters: number): number {
  return (meters + 32768) * 256;
}

function terrainRgbCode(meters: number): number {
  return (meters + 10000) * 10;
}

function encodeGrid(
  grid: ElevationGrid,
  options: EncodeOptions | undefined,
  toCode: (meters: number) => number,
): EncodedTile {
  const { width, height, elevations } = grid;
  const step = options?.step;

  checkStep(step);

  if (elevations.length !== width * height) {
    throw new RangeError(
      `Expected ${width * height} elevations for a ${width}x${height} tile, got ${elevations.length}`,
    );
  }

  const data = new Uint8Array(elevations.length * 4);

  for (let index = 0; index < elevations.length; index += 1) {
    writePixel(data, index * 4, elevations[index], step, toCode);
  }

  return { data, width, height };
}

/**
 * Writes one Terrarium RGBA pixel at `offset`. Heights are clamped to the
 * representable range, -32768 to 32768 - 1/256 m. NaN writes a transparent pixel.
 *
 * @param target RGBA pixel buffer
 * @param offset byte offset of the pixel's red channel
 * @param meters elevation in metres
 * @param step optional quantization in metres, as in `EncodeOptions`
 */
export function writeTerrariumPixel(
  target: PixelTarget,
  offset: number,
  meters: number,
  step?: number,
): void {
  checkStep(step);
  writePixel(target, offset, meters, step, terrariumCode);
}

/**
 * Writes one Terrain RGB (Mapbox) RGBA pixel at `offset`. Heights are clamped to
 * the representable range, -10000 to 1667721.5 m. NaN writes a transparent pixel.
 *
 * @param target RGBA pixel buffer
 * @param offset byte offset of the pixel's red channel
 * @param meters elevation in metres
 * @param step optional quantization in metres, as in `EncodeOptions`
 */
export function writeTerrainRGBPixel(
  target: PixelTarget,
  offset: number,
  meters: number,
  step?: number,
): void {
  checkStep(step);
  writePixel(target, offset, meters, step, terrainRgbCode);
}

/**
 * Encodes elevations as Terrarium RGBA pixels, the inverse of
 * `Terrarium.getTileElevations`. Re-encoding a decoded tile gives back the same bytes.
 *
 * @param grid elevations in metres, NaN for no data
 * @param options quantization step
 * @returns RGBA pixels, ready for a PNG or WebP encoder
 */
export function encodeTerrarium(grid: ElevationGrid, options?: EncodeOptions): EncodedTile {
  return encodeGrid(grid, options, terrariumCode);
}

/**
 * Encodes elevations as Terrain RGB (Mapbox) RGBA pixels, the inverse of
 * `TerrainRGB.getTileElevations`. Re-encoding a decoded tile gives back the same
 * bytes for heights below 262144 m, where float32 still resolves 0.1 m steps.
 *
 * @param grid elevations in metres, NaN for no data
 * @param options quantization step
 * @returns RGBA pixels, ready for a PNG or WebP encoder
 */
export function encodeTerrainRGB(grid: ElevationGrid, options?: EncodeOptions): EncodedTile {
  return encodeGrid(grid, options, terrainRgbCode);
}
