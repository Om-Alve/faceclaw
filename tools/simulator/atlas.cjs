// Counterpart of app/graphics/glyph-wire.ts. The regular surface pixels
// already include text. Only retained DRAWS records need these rasters.
const fonts = new Map(),
  glyphs = new Map(),
  images = new Map(),
  ids = new Map();
function textureFontId(key) {
  if (!fonts.has(key)) fonts.set(key, fonts.size + 1);
  return fonts.get(key);
}
function textureImageId(key, width, height, pixels) {
  if (!ids.has(key)) {
    const id = ids.size + 1;
    ids.set(key, id);
    images.set(id, { width, height, pixels });
  }
  return ids.get(key);
}
function registerTextureGlyphs(buffer, aa) {
  const bytes = Buffer.from(buffer);
  let p = 0;
  while (p < bytes.length) {
    const length = bytes[p++];
    const font = textureFontId(bytes.toString("utf8", p, p + length));
    p += length + 1; // cell height
    const count = bytes.readUInt16LE(p);
    p += 2;
    for (let i = 0; i < count; i++) {
      const cp = bytes.readUInt32LE(p);
      p += 4;
      const left = bytes.readInt8(p++),
        top = bytes[p++],
        width = bytes[p++],
        height = bytes[p++];
      const pixels = new Uint8Array(width * height);
      const stride = aa ? Math.ceil(width / 2) : 4;
      for (let y = 0; y < height; y++, p += stride) {
        for (let x = 0; x < width; x++) {
          const coverage = aa
            ? (bytes[p + (x >> 1)] >> (x % 2 ? 0 : 4)) & 15
            : (bytes.readUInt32LE(p) >> (Math.ceil(width / 8) * 8 - x - 1)) & 1
              ? 15
              : 0;
          pixels[y * width + x] = coverage * 16;
        }
      }
      glyphs.set(font + ":" + cp, { width, height, left, top, pixels });
    }
  }
}
function* draws(app, records) {
  const r = new app.DrawBytes(records);
  while (r.offset < records.length) {
    const glyph = r.u8() === app.DrawRecordKind.GLYPH;
    const image = glyph ? glyphs.get(r.u16() + ":" + r.u32()) : images.get(r.u32());
    const x = r.i16() + (image.left ?? 0),
      y = r.i16() + (image.top ?? 0);
    yield { image, x, y, brightness: glyph ? r.u8() : 255 };
  }
}
module.exports = {
  native: { textureAtlasAvailable: () => true, textureFontId, textureImageId, registerTextureGlyphs },
  draws,
};
