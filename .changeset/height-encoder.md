---
"dem-tiles": minor
---

Add `dem-tiles/encoder` to encode heights in metres as Terrarium or Terrain RGB RGBA pixels, the inverse of `getTileElevations`. It has `encodeTerrarium` and `encodeTerrainRGB` for whole tiles and `writeTerrariumPixel` and `writeTerrainRGBPixel` for single pixels, with an optional quantization `step`. Out-of-range heights are clamped and NaN becomes a transparent pixel.
