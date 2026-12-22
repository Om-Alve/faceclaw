// Shared by every design set: the sample data and SVG helpers. A design draws the
// same eight screens on the 640x480 lens as a pure function of the state.
const HI = 1, MID = 0.66, LOW = 0.36, FAINT = 0.2;
const D = { time: "10:42", date: "Tue 22 Dec", temp: "24°", sky: "clear", ev: "Design review", evAt: "11:00", evIn: "18 min", notes: 2,
  heard: "Do I need an umbrella tonight?", ans: "No. Dry until Thursday, 18° by nine.", who: "Priya", msg: "Running ten minutes late. Start without me?" };
const ICON = { "AI Chat": "message-circle", Blocks: "l-piece", Calculator: "calculator", Calendar: "calendar", Compass: "compass", Developer: "wrench", EvenHub: "package",
  Files: "folder", Flappy: "bird", Freecell: "spade", Glanceboard: "eye", Health: "activity", Microphones: "mic", Minesweeper: "bomb", Music: "music", Navigate: "map",
  Nightscout: "nightscout", Notifications: "bell", Pinball: "pinball", Roam: "roam", Settings: "settings", "T3 Code": "t3code", Teleprompter: "scroll-text", Terminal: "terminal",
  Timers: "timer", Transcribe: "sparkles", Translate: "languages", Weather: "cloud-sun" };
const LIKELY = ["Calendar", "Timers", "Translate", "AI Chat", "Weather"];
const AZ = [...LIKELY.slice(0, 3), ...Object.keys(ICON).filter((a) => !LIKELY.includes(a)), ...LIKELY.slice(3)];
const CATS = [["Daily", ["Calendar", "Weather", "Music", "Navigate", "Timers", "Health"]], ["Voice", ["AI Chat", "Transcribe", "Translate", "Teleprompter", "Microphones"]],
  ["Work", ["Terminal", "T3 Code", "Files", "Roam", "Calculator", "Notifications"]], ["Play", ["Blocks", "Flappy", "Freecell", "Minesweeper", "Pinball"]],
  ["System", ["Settings", "EvenHub", "Glanceboard", "Compass", "Nightscout", "Developer"]]];
const CAT = CATS.flatMap(([, apps]) => apps);
const RUN = ["Navigate", "Music", "Terminal"];
const FACT = { Navigate: "Left in 200 m", Music: "Night Drive", Terminal: "Build passed" };
const MENU = [["Overview", "map"], ["Mute", "music"], ["Brightness", "eye"], ["Close", "x"]];
const APP = { Navigate: { ic: "left", big: "200 m", mid: "Left on Park Street", sm: "8 min", p: 0.62 }, Music: { ic: "music", big: "Night Drive", mid: "Low Roads", sm: "2:14", p: 0.45 },
  Terminal: { ic: "terminal", big: "Build passed", mid: "3 checks in 41 s", sm: "main", p: 1 } };
const appOf = (s) => APP[s.app] || { ic: ICON[s.app], big: s.app, mid: "Opens here", sm: "", p: 0 };

const cv = document.createElement("canvas").getContext("2d");
const width = (t, size, f, w) => { cv.font = `${w} ${size}px "${f}"`; return cv.measureText(t).width; };
let F = "Geist", W0 = 500;
const T = (x, y, t, size, o = HI, a = "start", w = W0, f = F, extra = "") => o < 0.03 ? "" :
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${f}" font-weight="${w}" font-size="${size.toFixed(1)}" text-anchor="${a}" opacity="${o.toFixed(2)}" ${extra}>${String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`;
const I = (n, cx, cy, size, o = HI, col = "") => o < 0.03 ? "" : `<use href="#i-${n}" x="${(cx - size / 2).toFixed(1)}" y="${(cy - size / 2).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" opacity="${o.toFixed(2)}" ${col ? `style="color:${col}"` : ""}/>`;
const L = (x1, y1, x2, y2, o = HI, w = 2) => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" opacity="${o.toFixed(2)}"/>`;
const C = (x, y, r, o = HI) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="currentColor" opacity="${o.toFixed(2)}"/>`;
const pt = (cx, cy, r, deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
const A = (cx, cy, r, a0, a1, o = HI, w = 3) => { if (a1 - a0 >= 359.9) return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="${w}" opacity="${o.toFixed(2)}"/>`; const [x0, y0] = pt(cx, cy, r, a0), [x1, y1] = pt(cx, cy, r, a1);
  return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" opacity="${o.toFixed(2)}"/>`; };
const fit = (t, size, max, w = W0, f = F) => Math.min(size, (size * max) / width(t, size, f, w));
const wrap = (t, size, max, w = W0, f = F) => { const out = [""]; for (const word of t.split(" ")) { const n = out[out.length - 1] ? out[out.length - 1] + " " + word : word;
  if (width(n, size, f, w) > max && out[out.length - 1]) out.push(word); else out[out.length - 1] = n; } return out; };
/** Wrapped text whose LAST baseline is `y`. */
const up = (x, y, t, size, max, o = HI, a = "start", lh = 1.24, w = W0) => { const ls = wrap(t, size, max, w); return ls.map((l, i) => T(x, y - (ls.length - 1 - i) * size * lh, l, size, o, a, w)).join(""); };
/** Wrapped text whose FIRST baseline is `y`. */
const down = (x, y, t, size, max, o = HI, a = "start", lh = 1.24, w = W0) => wrap(t, size, max, w).map((l, i) => T(x, y + i * size * lh, l, size, o, a, w)).join("");
const around = (n, sel, reach) => Array.from({ length: n }, (_, i) => ({ i, k: ((((i - sel + n / 2) % n) + n) % n) - n / 2 })).filter((e) => Math.abs(e.k) <= reach).sort((a, b) => Math.abs(b.k) - Math.abs(a.k));
const line = (n, sel) => Array.from({ length: n }, (_, i) => ({ i, k: i - sel }));
const fall = (k, near = 0.52, step = 0.09) => { const a = Math.abs(k); return a < 1 ? 1 - (1 - near) * a : Math.max(0.2, near - step * (a - 1)); };
const mix = (k, big, small) => { const a = Math.min(1, Math.abs(k)); return big + (small - big) * a; };
const shift = (k, first, step) => { const a = Math.abs(k); return Math.sign(k) * (a < 1 ? a * first : first + (a - 1) * step); };
const near = (sel, n) => (((Math.round(sel) % n) + n) % n);
const level = (i, t) => 0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + t * 5) * Math.cos(i * 0.6 - t * 3));

const SCREENS = [["glance", "Wake"], ["running", "Running apps"], ["drawer", "App drawer"], ["app", "In an app"], ["menu", "App menu"], ["listen", "Hey Even"], ["answer", "Answer"], ["note", "Notification"]];
const fresh = () => ({ sel: 0, run: 0, menu: 0, app: "Navigate", t: 0.35 });
function draw(d, scr, s) { F = d.font; W0 = d.w; return scr === "dark" ? "" : d[scr](s); }
