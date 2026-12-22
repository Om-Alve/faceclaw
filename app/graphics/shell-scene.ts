import { encodePresentation } from "./presentation-wire"
import { GrayImage, type PlacedImage } from './image'
import type { Plane } from './plane'

/** Largest surface the glasses take: a header, then two pixels to a byte. */
const MAX_SURFACE_BYTES = 65536
const SURFACE_HEADER_BYTES = 5

/** Most rows a surface `width` wide can have. */
export function maxSurfaceRows(width: number): number {
  return Math.floor((MAX_SURFACE_BYTES - SURFACE_HEADER_BYTES) / Math.ceil(width / 2))
}

/** The part of an image that holds any pixel; null when none does. */
function paintedBounds(image: GrayImage): { x: number; y: number; width: number; height: number } | null {
  let left = image.width, top = image.height, right = -1, bottom = -1
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    if (image.pixels[y * image.width + x] === 0) continue
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  return right < left ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/**
 * A layer's plane as surfaces the glasses take: the plane itself where it
 * fits, else bands of it one above the other. The scene is refused whole when
 * one surface is too large, which would leave the last picture on the lens
 * with the new layer taking input unseen. `keyFor` gives the bands after the
 * first their shell keys. Retained presentations (a menu's selection) belong
 * to one surface, so in bands they are drawn into the pixels.
 */
export function fittingSurfaces(plane: Plane, keyFor: (band: number) => number): Plane[] {
  const retained = paintedBounds(plane.image.withDrawsBaked(false))
  if (!retained || retained.height <= maxSurfaceRows(retained.width)) return [plane]
  const image = plane.image.withDrawsBaked(), bounds = paintedBounds(image) ?? retained
  const rows = maxSurfaceRows(bounds.width)
  const bands: Plane[] = []
  for (let top = 0; top < bounds.height; top += rows) {
    const band = bands.length
    const crop = shellCrop(image, bounds.x, bounds.y + top, bounds.width, Math.min(rows, bounds.height - top), band ? keyFor(band) : plane.shellKey!)
    // Only the lowest band dims what is beneath the layer, once.
    bands.push({ ...plane, ...crop, x: plane.x + crop.x, y: plane.y + crop.y, ...(band ? { dimUnderneath: 1 } : {}) })
  }
  return bands
}

/**
 * Crop one independently owned, opaque shell surface. A fractional rect
 * (TTF-measured layout) widens to the whole pixels it touches, since a fractional row stride overruns the crop's buffer.
 */
export function shellCrop(image: GrayImage, x: number, y: number, width: number, height: number, key: number): Plane {
  const right = Math.ceil(x + width), bottom = Math.ceil(y + height)
  x = Math.floor(x); y = Math.floor(y); width = right - x; height = bottom - y
  const baked = image.withDrawsBaked(false), crop = new GrayImage(width, height, 0)
  for (let row = 0; row < height; row++) crop.pixels.set(baked.pixels.subarray((y + row) * image.width + x, (y + row) * image.width + x + width), row * width)
  image.copyPresentationsInto(crop, -x, -y)
  return { image: crop, x, y, shellKey: key }
}

/**
 * Shared Kotlin receives original 8-bit pixels and quantizes once, before
 * composing. `screenDepth` is the whole display's stereo depth (geometry.ts
 * uiDepth), trailing the layers.
 */
export function encodeShellScene(planes: readonly Plane[], screenDepth = 0): Uint8Array {
  const layers: { image: GrayImage; x: number; y: number; key: number; depth: number; dim: number; selections: Uint8Array[] }[] = []
  for (const plane of planes) {
    const image = plane.image.withDrawsBaked(false)
    const bounds = paintedBounds(image)
    if (!bounds) continue
    const { x: left, y: top, width: w, height: h } = bounds
    if (h > maxSurfaceRows(w)) throw new Error(`Shell surface ${plane.shellKey} exceeds 64 KiB (${w}×${h})`)
    const cropped = shellCrop(image, left, top, w, h, plane.shellKey!)
    const selections = plane.image.draws
      .filter((d): d is PlacedImage => d.kind === "image" && !!d.presentation)
      .map(d => encodePresentation({ ...d, x: d.x + plane.x, y: d.y + plane.y,
        presentation: { ...d.presentation!, depth: d.presentation!.depth + (plane.depth ?? 0) } }))
    layers.push({ depth: plane.depth ?? 0, selections, image: cropped.image, x: plane.x + left, y: plane.y + top, key: plane.shellKey!, dim: Math.round((plane.dimUnderneath ?? 1) * 256) })
  }
  const result = new Uint8Array(4 + layers.reduce((n, l) => n + 16 + l.image.pixels.length + l.selections.reduce((sum, b) => sum + b.length, 0), 0))
  const view = new DataView(result.buffer); let p = 0
  const word = (n: number) => { view.setUint16(p, n, true); p += 2 }
  word(layers.length)
  for (const l of layers) { word(l.key); word(l.x); word(l.y); word(l.image.width); word(l.image.height); word(l.dim); word(l.selections.length); word(l.depth); result.set(l.image.pixels, p); p += l.image.pixels.length; for (const selection of l.selections) { result.set(selection, p); p += selection.length } }
  word(screenDepth)
  return result
}
