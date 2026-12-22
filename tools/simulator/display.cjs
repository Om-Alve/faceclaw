const { createCanvas } = require("@napi-rs/canvas");
const { Renderer, Target, OP, SCREEN, depthOffset } = require("../screen-recording-visualizer/emulator.js");
const MAX = 15,
  STEP = 16,
  FULL_DIM = 256,
  PREVIEW_GAMMA = 0.7;
const level = (n) => Math.min(MAX, (n + 8) >> 4);
const word = (n) => [n & 255, (n >> 8) & 255];
function pack({ width, height, pixels }) {
  const target = new Target(new Uint8Array(Math.ceil(width / 2) * height), width, height);
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++) target.set(x, y, level(pixels[i++]));
  return target;
}
// Convert local bridge calls to firmware draw sequences. The app evaluates
// timeline expressions, the recording emulator handles clipping and drawing.
function replay(app, row, screen, output) {
  const list = row.displayList;
  const elapsed = list.timeline ? Math.max(0, list.presentedAt - list.timeline.startedAt) : 0;
  const presentTime = Date.now() - list.presentedAt;
  let pending = false;
  const at = (v) => {
    const result = app.evaluate(v, elapsed, presentTime);
    pending ||= result.pending;
    return result.value;
  };
  const resources = new Map();
  const LARGE = 4,
    CLIP = 4,
    DEPTH = 2,
    TRANSPARENT = 16;
  list.resources.forEach((image, id) =>
    resources.set(
      id,
      Buffer.concat([Buffer.from([LARGE, ...word(image.width), ...word(image.height)]), pack(image).bytes]),
    ),
  );
  const renderer = new Renderer({ resources, right: false, resourceOrigin: () => null });
  const sequence = [];
  const textures = new Map();
  function texture(image) {
    if (!textures.has(image)) {
      const id = resources.size;
      textures.set(image, id);
      resources.set(
        id,
        Buffer.concat([Buffer.from([LARGE, ...word(image.width), ...word(image.height)]), pack(image).bytes]),
      );
    }
    return textures.get(image);
  }
  for (const c of list.calls) {
    const call = [c.op, DEPTH | (c.clip ? CLIP : 0), (row.depth + (c.depth ?? 0)) & 255];
    const x = (v) => app.encodeValue(row.x + at(v)),
      y = (v) => app.encodeValue(row.y + at(v));
    if (c.clip) {
      const r = c.clip;
      if (at(r.width) <= 0 || at(r.height) <= 0) continue;
      call.push(
        ...word(row.x + at(r.x)),
        ...word(row.y + at(r.y)),
        ...word(at(r.width)),
        ...word(at(r.height)),
      );
    }
    switch (c.op) {
      case app.DrawOp.DRAWS:
        // Translate the bridge-only batch to transparent firmware images.
        call[0] = OP.IMAGE;
        for (const { image, x: dx, y: dy, brightness } of require("./atlas.cjs").draws(app, c.records)) {
          const draw = [
            ...call,
            ...word(texture(image)),
            ...x(at(c.x) + dx),
            ...y(at(c.y) + dy),
            TRANSPARENT | level(brightness),
          ];
          sequence.push([...word(draw.length), ...draw]);
        }
        continue;
      case OP.CLEAR:
        call.push(c.color);
        break;
      case OP.LINE:
        call.push(...x(c.x0), ...y(c.y0), ...x(c.x1), ...y(c.y1), c.color);
        break;
      case OP.ROUNDED_RECT:
        call.push(
          ...x(c.x),
          ...y(c.y),
          ...word(c.width),
          ...word(c.height),
          ...word(c.radius),
          c.background,
          c.border,
        );
        if (c.outside !== undefined) call.push(c.outside);
        break;
      case OP.IMAGE:
        call.push(...word(c.resource), ...x(c.x), ...y(c.y), MAX | (c.transparent ? TRANSPARENT : 0));
        break;
      case OP.COPY:
        call.push(
          ...word(c.resource),
          ...(c.resource === SCREEN ? x(c.x) : app.encodeValue(at(c.x))),
          ...(c.resource === SCREEN ? y(c.y) : app.encodeValue(at(c.y))),
          ...word(c.width),
          ...word(c.height),
          ...x(c.dx),
          ...y(c.dy),
        );
        break;
      default:
        throw Error("Unsupported draw " + c.op);
    }
    sequence.push([...word(call.length), ...call]);
  }
  renderer.execute(Uint8Array.from([...word(sequence.length), ...sequence.flat()]), output, screen);
  return pending;
}
function shellLayers(app, bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const read = () => {
    const n = v.getInt16(p, true);
    p += 2;
    return n;
  };
  return Array.from({ length: read() }, () => {
    // ShellScene.kt draws each cropped shell image opaquely, including black.
    const key = read(),
      x = read(),
      y = read(),
      width = read(),
      height = read(),
      dim = read() / FULL_DIM,
      count = read(),
      depth = read();
    const pixels = bytes.subarray(p, p + width * height);
    p += pixels.length;
    const rows = Array.from({ length: count }, () => {
      const { selection, end } = app.readPresentation(bytes, p);
      p = end;
      return selection;
    });
    return { key, x, y, width, height, dim, depth, pixels, rows, transparency: "opaque" };
  });
}
module.exports = class Display {
  surfaces = new Map();
  async configureCompositorScreen(width, height) {
    this.cached = null;
    Object.assign(this, { width, height });
  }
  async configureSurface(id, opts) {
    this.cached = null;
    const old = this.surfaces.get(id);
    const retain = old?.width === opts.width && old.height === opts.height;
    this.surfaces.set(id, { visible: true, depth: 0, ...(retain ? old : {}), ...opts });
  }
  async removeSurface(id) {
    this.cached = null;
    this.surfaces.delete(id);
  }
  async setUnderlayDim(z, factor) {
    this.cached = null;
    this.threshold = z;
    this.factor = factor;
  }
  async setSurfaceVisible(id, visible) {
    this.cached = null;
    this.surfaces.get(id).visible = visible;
  }
  async setSurfaceDepth(id, depth) {
    this.cached = null;
    this.surfaces.get(id).depth = depth;
  }
  async setScreenBlanked(value) {
    this.cached = null;
    this.blank = value;
  }
  activate() {}
  isSurfaceCurrent() {
    return false;
  }
  async waitForFrameFinished() {
    return "composited";
  }
  async submitShellScene(bytes) {
    this.cached = null;
    this.surfaces.get("shell").layers = shellLayers(this.app, bytes);
  }
  async submitSurfaceFrame(id, pixels, rect, fingerprint, ms, frame, draws) {
    this.cached = null;
    const s = this.surfaces.get(id);
    if (!s) return; // An app may request a paint during construction, before its surface exists.
    s.pixels ??= new Uint8Array(s.width * s.height);
    for (let y = 0; y < rect.height && y + rect.y < s.height; y++) {
      const start = y * rect.width;
      s.pixels.set(
        pixels.subarray(start, start + Math.min(rect.width, s.width - rect.x)),
        (y + rect.y) * s.width + rect.x,
      );
    }
    s.rows = this.app.presentationRecords(draws).map((r) => ({ ...r, x: r.x + s.x, y: r.y + s.y }));
  }
  png() {
    // A browser poll can reuse the frame until a surface changes or an
    // expression still has time left to run.
    if (this.cached) return this.cached;
    let animating = false;
    const { width, height } = this;
    const pixels = new Uint8Array(width * height);
    const dim = (f) => {
      if (f < 1) for (let i = 0; i < pixels.length; i++) pixels[i] = Math.round(level(pixels[i]) * f) * STEP;
    };
    if (!this.blank)
      for (const surface of [...this.surfaces.values()].sort((a, b) => a.zOrder - b.zOrder)) {
        if (!surface.visible) continue;
        for (const layer of surface.layers ?? [surface]) {
          if (!layer.pixels) continue;
          dim(layer.dim);
          const left = layer.x + depthOffset(layer.depth, false);
          for (let y = 0; y < layer.height; y++)
            for (let x = 0; x < layer.width; x++) {
              const v = layer.pixels[y * layer.width + x],
                dx = x + left,
                dy = y + layer.y;
              if (
                dx < 0 ||
                dx >= width ||
                dy < 0 ||
                dy >= height ||
                (!v && layer.transparency === "color-key")
              )
                continue;
              pixels[dy * width + dx] = level(v * (surface.zOrder < this.threshold ? this.factor : 1)) * STEP;
            }
          if (layer.rows?.length) {
            const screen = pixels.slice();
            for (const row of layer.rows) {
              dim(row.dimUnderneath);
              if (row.displayList) {
                const target = pack({ width, height, pixels });
                if (replay(this.app, row, pack({ width, height, pixels: screen }), target)) animating = true;
                for (let i = 0; i < pixels.length; i++)
                  pixels[i] = target.get(i % width, Math.floor(i / width)) * STEP;
              } else this.app.paintPresentation(pixels, screen, width, height, row);
            }
          }
        }
      }
    const canvas = createCanvas(width, height),
      ctx = canvas.getContext("2d"),
      image = ctx.createImageData(width, height);
    for (let i = 0; i < pixels.length; i++) {
      image.data[i * 4 + 1] = Math.round(255 * (level(pixels[i]) / MAX) ** PREVIEW_GAMMA);
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    const png = canvas.toBuffer("image/png");
    if (!animating) this.cached = png;
    return png;
  }
};
