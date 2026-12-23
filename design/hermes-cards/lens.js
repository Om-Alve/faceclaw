// A lens that moves between states: each view is a list of keyed parts, and parts with the same key glide.
const HI = 1, MID = 0.74, LOW = 0.5, OFF = 0.26;
const FONT = "Mont, sans-serif", MOVE_MS = 260, LEAVE_MS = 110;
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
const probe = document.createElement("canvas").getContext("2d");
const wide = (s, z) => { probe.font = `${z}px ${FONT}`; return probe.measureText(s).width; };
// Parts. Text is keyed by what it says too, so words cross-fade and never morph.
const t = (k, x, y, s, z = 26, o = HI, a = "left") => ({ k: `${k}|${s}`, type: "text", n: { x, y, z, o }, s, a });
const ln = (k, x1, y1, x2, y2, o = HI, w = 2.5) => ({ k, type: "line", n: { x1, y1, x2, y2, o, w } });
const box = (k, x, y, w, h, o = HI, r = 7) => ({ k, type: "box", n: { x, y, w, h, o, r } });
/** A claim as a moon: a ring when sent, half when approved, full when paid. */
const moon = (k, x, y, r, fill, o = HI, inner = 1) => ({ k, type: "moon", n: { x, y, r, fill, o, inner } });
const dot = (k, x, y, r, o = HI) => moon(k, x, y, r, 1, o);
const ic = (k, name, x, y, size, o = HI) => ({ k, type: "icon", n: { x, y, size, o }, s: name });
const PATHS = {
  plane: "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z",
  ticket: "M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2",
  clock: "M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
  door: "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M12 7a3 3 0 1 0 .01 0",
  seat: "M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0zM5 18v2M19 18v2",
  bag: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
};
const GREEN = "#28ff5a";
function draw(c, p, n) {
  if (n.o < 0.01) return;
  c.globalAlpha = Math.min(1, n.o); c.fillStyle = c.strokeStyle = GREEN; c.lineCap = c.lineJoin = "round";
  if (p.type === "text") { c.font = `${n.z}px ${FONT}`; c.textAlign = p.a; c.fillText(p.s, n.x, n.y); }
  else if (p.type === "line") { c.lineWidth = n.w; c.beginPath(); c.moveTo(n.x1, n.y1); c.lineTo(n.x2, n.y2); c.stroke(); }
  else if (p.type === "box") { c.beginPath(); c.roundRect(n.x, n.y, Math.max(0, n.w), n.h, Math.min(n.r, n.w / 2)); c.fill(); }
  else if (p.type === "moon") {
    if (n.fill < 0.99) { c.lineWidth = 2.5; c.beginPath(); c.arc(n.x, n.y, Math.max(0, n.r - 1.2), 0, 7); c.stroke(); }
    c.globalAlpha *= n.inner;
    if (n.fill > 0.01) { c.save(); c.beginPath(); c.rect(n.x - n.r, n.y + n.r - 2 * n.r * n.fill, 2 * n.r, 2 * n.r); c.clip(); c.beginPath(); c.arc(n.x, n.y, n.r, 0, 7); c.fill(); c.restore(); }
  } else if (p.type === "seat") { c.lineWidth = 2.5; c.beginPath(); c.roundRect(n.x, n.y, 48, 44, 10); c.stroke();
  } else if (p.type === "icon") {
    c.save(); c.translate(n.x - n.size / 2, n.y - n.size / 2); c.scale(n.size / 24, n.size / 24); c.lineWidth = Math.min(2, 60 / n.size); c.stroke(new Path2D(PATHS[p.s])); c.restore();
  }
}
/** Plays views on a canvas. `show(parts)` glides from what is there now. */
function player(canvas) {
  const live = new Map(); let raf = 0;
  const ease = (x) => 1 - (1 - x) ** 3;
  const at = (l, now) => { const f = still ? 1 : ease(Math.max(0, Math.min(1, (now - l.t0) / l.ms))), n = {}; for (const k in l.to) n[k] = l.from[k] + (l.to[k] - l.from[k]) * f; return n; };
  const frame = () => {
    // Not the frame's own timestamp, which can be from before a move began.
    const now = performance.now(); raf = 0;
    const c = canvas.getContext("2d"), r = canvas.width / 640;
    c.setTransform(r, 0, 0, r, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, 640, 480);
    let busy = false;
    for (const [k, l] of live) { const over = still || now - l.t0 >= l.ms; if (over && l.gone) { live.delete(k); continue; } if (!over) busy = true; draw(c, l.p, at(l, now)); }
    if (busy) raf = requestAnimationFrame(frame);
  };
  return (parts, from = 0) => {
    const now = performance.now(), keep = new Set(), first = !live.size;
    for (const p of parts) {
      keep.add(p.k);
      const old = live.get(p.k), start = first ? p.n : old && !old.gone ? at(old, now) : { ...p.n, o: 0, ...("y" in p.n ? { y: p.n.y + from } : {}) };
      live.delete(p.k); live.set(p.k, { p, from: start, to: p.n, t0: now, ms: MOVE_MS });
    }
    for (const [k, l] of live) if (!keep.has(k) && !l.gone) live.set(k, { p: l.p, from: at(l, now), to: { ...at(l, now), o: 0 }, t0: now, ms: LEAVE_MS, gone: true });
    canvas.setAttribute("aria-label", parts.filter((p) => p.type === "text").map((p) => p.s).join(", "));
    if (!raf) raf = requestAnimationFrame(frame);
  };
}
