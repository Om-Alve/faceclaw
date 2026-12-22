const { createCanvas, GlobalFonts, Image } = require("@napi-rs/canvas");
const fonts = new Map();
function font(file, size) {
  const key = file + size;
  if (!fonts.has(key)) {
    const name = "Face" + fonts.size;
    if (!GlobalFonts.registerFromPath(file, name)) throw Error(file);
    const ctx = createCanvas(size * 4, size * 4).getContext("2d");
    ctx.font = `${size}px "${name}"`;
    const metrics = ctx.measureText("Hg");
    fonts.set(key, {
      ctx,
      ascent: Math.ceil(metrics.fontBoundingBoxAscent),
      descent: Math.ceil(metrics.fontBoundingBoxDescent),
    });
  }
  return fonts.get(key);
}
const fontRenderer = {
  getFontMetrics(file, size) {
    const { ascent, descent } = font(file, size);
    return [ascent, descent, 0].join(" ");
  },
  measureTextExact(file, text, size) {
    return font(file, size).ctx.measureText(text).width;
  },
  renderGlyphCell(file, size, cp) {
    const { ctx, ascent } = font(file, size);
    const text = String.fromCodePoint(cp);
    const m = ctx.measureText(text);
    const left = Math.ceil(m.actualBoundingBoxLeft),
      top = Math.ceil(m.actualBoundingBoxAscent);
    const w = Math.max(0, left + Math.ceil(m.actualBoundingBoxRight)),
      h = Math.max(0, top + Math.ceil(m.actualBoundingBoxDescent));
    // FontFileRenderer header, advance in 26.6 fixed point.
    const header = [Math.round(m.width * 64), -left, ascent - top, w, h];
    const bytes = Buffer.alloc(header.length * 2 + w * h);
    header.forEach((n, i) => bytes.writeInt16LE(n, i * 2));
    if (w && h) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillText(text, left, top);
      const { data } = ctx.getImageData(0, 0, w, h);
      for (let i = 0; i < w * h; i++) bytes[header.length * 2 + i] = data[i * 4 + 3];
    }
    return bytes;
  },
};
function rasterizeSvg(GrayImage, svg, size, stroke) {
  const ctx = createCanvas(size, size).getContext("2d");
  const img = new Image();
  const attrs = svg.includes('fill="none"')
    ? `stroke="white" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"`
    : "";
  img.src = Buffer.from(
    svg.replace(
      "<svg ",
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ${attrs} `,
    ),
  );
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const out = new GrayImage(size, size, 0);
  for (let i = 0; i < size * size; i++) out.pixels[i] = data[i * 4 + 3];
  return out;
}
module.exports = { fontRenderer, rasterizeSvg };
