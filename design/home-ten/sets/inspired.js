// Ten designs, each carried by one object borrowed from film, products, instruments or toys. `from` names the source.
// Weights stay at 400 or more and text at 22px or more: thin type disappears on see-through lenses.
const LOW = 0.44, FAINT = 0.32, TAU = Math.PI * 2, CX = 320;
let ids = 0; const uid = () => "q" + ++ids;
const path = (d, o = HI) => (o < 0.03 ? "" : `<path d="${d}" fill="currentColor" fill-rule="evenodd" opacity="${o.toFixed(2)}"/>`);
const strokeP = (d, o = HI, w = 3) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o.toFixed(2)}"/>`;
const pts = (a, close = true) => "M" + a.map(([x, y]) => x.toFixed(1) + " " + y.toFixed(1)).join("L") + (close ? "Z" : "");
const G = (tf, body, o = 1) => `<g transform="${tf}" opacity="${o.toFixed(2)}">${body}</g>`;
const ringD = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const wrapN = (v, n) => ((v % n) + n) % n, lerp = (a, b, f) => a + (b - a) * f, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A repeatable stream of 0..1 numbers from a name, so each app keeps its own shape. */
const stream = (name) => { let h = 2166136261; for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const dim = (k, near = 0.6, step = 0.08) => { const a = Math.abs(k); return a < 1 ? 1 - (1 - near) * a : Math.max(0.34, near - step * (a - 1)); };
/** Fades an icon out while it crosses the ring round the selection. */
const cross = (k) => (Math.abs(k) < 1 ? clamp(Math.abs(Math.abs(k) - 0.56) * 3.4 - 0.45, 0, 1) : 1);
const catOf = (app) => CATS.findIndex(([, a]) => a.includes(app));
/** `body` everywhere except where `hole` is drawn (hole is drawn in black). */
const cut = (body, hole) => { const id = uid(); return `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="640" height="480"><rect width="640" height="480" fill="#fff"/><g style="color:#000">${hole}</g></mask><g mask="url(#${id})">${body}</g>`; };
const sub = (x, y, t, a = "start", o = MID, z = 23) => T(x, y, t, z, o, a);

/** Wrapped text with even lines: the narrowest width that needs no extra line. First baseline is `y`. */
const even = (t, z, max, w = W0) => { const n = wrap(t, z, max, w).length; let m = max; while (m > 80 && wrap(t, z, m - 12, w).length === n) m -= 12; return wrap(t, z, m, w); };
const para = (x, y, t, z, max, o = HI, a = "start", lh = 1.24, w = W0) => even(t, z, max, w).map((l, i) => T(x, y + i * z * lh, l, z, o, a, w)).join("");
const paraUp = (x, y, t, z, max, o = HI, a = "start", lh = 1.24, w = W0) => { const ls = even(t, z, max, w); return ls.map((l, i) => T(x, y - (ls.length - 1 - i) * z * lh, l, z, o, a, w)).join(""); };

// 1 --------------------------------------------------------------- Logogram
{ const BLOTS = 4, TENDRILS = 3;
  const shape = (name) => { const r = stream(name); r(); r(); return { b: Array.from({ length: BLOTS }, (_, i) => ({ a: ((i + r() * 0.8) / BLOTS) * TAU, w: 2 + 17 * r() ** 1.3, s: 0.24 + 0.34 * r() })), n: Array.from({ length: TENDRILS }, (_, i) => ({ a: ((i + r()) / TENDRILS) * TAU, l: 9 + 15 * r(), c: 0.55 + 0.4 * r() })) }; };
  const turn = (a, b, f) => { const d = wrapN(b - a + Math.PI, TAU) - Math.PI; return a + d * f; };
  const blend = (p, q, f) => ({ b: p.b.map((x, i) => ({ a: turn(x.a, q.b[i].a, f), w: lerp(x.w, q.b[i].w, f), s: lerp(x.s, q.b[i].s, f) })), n: p.n.map((x, i) => ({ a: turn(x.a, q.n[i].a, f), l: lerp(x.l, q.n[i].l, f), c: lerp(x.c, q.n[i].c, f) })) });
  const ink = (cx, cy, r, p, o = HI, extra = () => 0) => { const u = r / 88, out = [], inn = [];
    for (let i = 0; i < 200; i++) { const a = (i / 200) * TAU; let th = 3.4 + extra(a); for (const b of p.b) { const d = wrapN(a - b.a + Math.PI, TAU) - Math.PI; th += b.w * Math.exp(-((d / b.s) ** 2)); }
      const rough = Math.sin(a * 9 + p.b[0].a * 5) * 0.7 + Math.sin(a * 17 + p.b[1].a * 7) * 0.5, sway = Math.sin(a * 2 + p.b[2].a) * 1.6;
      out.push(pt(cx, cy, r + (sway + th * 0.62 + rough) * u, (a * 360) / TAU)); inn.push(pt(cx, cy, r + (sway - th * 0.38) * u, (a * 360) / TAU)); }
    const curls = p.n.map((n) => { const L1 = [], L2 = []; for (let j = 0; j <= 14; j++) { const q = j / 14, a = ((n.a + n.c * q * 1.1) * 360) / TAU, R = r + (n.l * q ** 2 + 1) * u, w = 4.6 * Math.sin(Math.PI * (0.35 + 0.65 * q)) ** 0.7 * u; L1.push(pt(cx, cy, R + w, a)); L2.unshift(pt(cx, cy, R - w, a)); } return pts([...L1, ...L2]); }).join("");
    return `<g opacity="${o.toFixed(2)}">` + path(pts(out) + pts(inn)) + (r > 40 ? path(curls) : "") + "</g>"; };
  const hour = { b: [{ a: 5.6, w: 0, s: 1 }, { a: 2, w: 0, s: 1 }, { a: 3, w: 0, s: 1 }, { a: 1, w: 0, s: 1 }], n: [{ a: 4.55, l: 22, c: 0.62 }, { a: 4.2, l: 16, c: 0.8 }, { a: 3.6, l: 9, c: 0.9 }] };
  // Ink runs clockwise from now (minute 42) to the next event (minute 60) and is wettest where the event is.
  const nextHour = (a) => { const q = (wrapN(a + TAU / 4, TAU) / TAU) * 60; return q >= 42 ? 2 + 15 * ((q - 42) / 18) ** 1.3 : q < 1.2 ? 17 * (1 - q / 1.2) : 0; };
  const morph = (names, sel) => { const n = names.length, i = Math.floor(sel), f = sel - i; return blend(shape(names[wrapN(i, n)]), shape(names[wrapN(i + 1, n)]), f); };
  const row = (names, icons, sel, wrapIt) => (wrapIt ? around(names.length, sel, 2.45) : line(names.length, sel)).map(({ i, k }) => { const a = Math.abs(k); return I(icons[i], CX + shift(k, 152, 70), 250, mix(k, 66, 38), dim(k, 0.55) * cross(k)); }).join("");
  add({ name: "Logogram", font: "Geist", w: 500, order: AZ, from: "The circular ink language in Arrival, designed by Patrice Vermette's team with artist Martine Bertrand.",
    idea: "One brushed ring of ink. Every app has its own mark, so the ring changes shape as you turn through them. On waking, the ink thickens from now to your next event, like a wet clock hand.",
    good: "The most distinctive single object of the ten.", cost: "The marks are decoration until you learn them; the icon inside does the explaining.",
    glance: () => ink(146, 344, 86, hour, HI, nextHour) + T(146, 361, D.time, 48, HI, "middle", 600) + T(270, 336, D.ev, 32, HI, "start", 600) + sub(270, 368, "in " + D.evIn) + sub(270, 398, `${D.temp} ${D.sky}`),
    running: (s) => { const q = near(s.run, 3); return ink(CX, 250, 78, morph(RUN, clamp(s.run, 0, 2))) + row(RUN, RUN.map((a) => ICON[a]), s.run, false) + T(CX, 402, RUN[q], 40, HI, "middle", 600) + sub(CX, 438, FACT[RUN[q]], "middle"); },
    drawer: (s) => ink(CX, 250, 78, morph(AZ, s.sel)) + row(AZ, AZ.map((a) => ICON[a]), s.sel, true) + T(CX, 410, AZ[near(s.sel, AZ.length)], 42, HI, "middle", 600),
    app: (s) => { const a = appOf(s); return ink(118, 360, 62, shape(s.app)) + I(a.ic, 118, 360, 56) + T(220, 362, a.big, fit(a.big, 54, 376, 600), HI, "start", 600) + sub(220, 398, a.mid + (a.sm ? ", " + a.sm : "")); },
    menu: (s) => { const q = near(s.menu, 4); return ink(CX, 250, 78, morph(MENU.map((m) => m[0]), clamp(s.menu, 0, 3))) + row(MENU, MENU.map((m) => m[1]), s.menu, false) + T(CX, 402, MENU[q][0], 40, HI, "middle", 600) + sub(CX, 438, s.app, "middle"); },
    listen: (s) => { const p = shape("Hey Even"); return ink(CX, 246, 74, { b: p.b.map((b, i) => ({ ...b, w: 4 + 22 * level(i * 3, s.t), a: b.a + s.t * 0.4 })), n: p.n.map((n, i) => ({ ...n, l: 8 + 26 * level(i * 5 + 1, s.t), a: n.a + s.t * 0.4 })) }) + para(CX, 396, D.heard, 34, 540, HI, "middle"); },
    answer: () => ink(96, 322, 38, shape("Hey Even")) + para(168, 322, D.ans, 35, 420, HI, "start", 1.24, 600) + sub(168, 420, D.heard),
    note: () => ink(112, 344, 58, shape(D.who)) + T(112, 361, D.who[0], 48, HI, "middle", 600) + T(208, 320, D.who, 24, MID) + para(208, 358, D.msg, 30, 390),
  }); }

// 2 ------------------------------------------------------------------ Lunar
{ const N = 28;
  /** The lit part of a moon; phase 0 is new, 0.5 full. */
  const moon = (x, y, r, phase, o = HI) => { const wax = phase <= 0.5, q = wax ? phase : 1 - phase, c = Math.cos(q * TAU), rx = Math.abs(c) * r; return G(`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${wax ? 1 : -1} 1)`, path(`M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${c > 0 ? 0 : 1} 0 ${-r}Z`), o); };
  const whole = (x, y, r, phase) => A(x, y, r, 0, 360, FAINT, 2) + moon(x, y, r, phase);
  const shadow = (x, y, R, deg, o = HI) => G(`translate(${x} ${y}) rotate(${deg.toFixed(1)})`, path(ringD(0, 0, R) + ringD(-7, 0, R - 9.5)), o);
  const row = (icons, sel, wrapIt, first = 124, step = 72) => (wrapIt ? around(icons.length, sel, 3.4) : line(icons.length, sel)).map(({ i, k }) => I(icons[i], CX + shift(k, first, step), 262, mix(k, 64, 36), dim(k) * cross(k) * (Math.abs(k) > 3 ? (3.4 - Math.abs(k)) / 0.4 : 1))).join("");
  add({ name: "Lunar", font: "Space Grotesk", w: 500, order: AZ, from: "Moon phase calendars and the eclipses in 2001: A Space Odyssey.",
    idea: "Faceclaw has 28 apps and a moon cycle is about 28 days, so each app is a night. The moon waxes as your next event gets closer and is full when it starts. When you talk, it becomes an eclipse.",
    good: "You always know where you are in the list, and the wake screen says 'soon' without numbers.", cost: "A full moon is a fair amount of light.",
    glance: () => whole(118, 358, 56, 0.32) + T(200, 366, D.time, 68, HI, "start", 700, F, 'letter-spacing="-2"') + sub(202, 402, `${D.temp} ${D.sky}`) + T(596, 340, D.ev, 27, HI, "end", 700) + sub(596, 370, "in " + D.evIn, "end"),
    running: (s) => { const q = near(s.run, 3); return shadow(CX, 262, 62, -90 + s.run * 120) + row(RUN.map((a) => ICON[a]), s.run, false, 150, 100) + T(CX, 392, RUN[q], 38, HI, "middle", 700) + sub(CX, 428, FACT[RUN[q]], "middle"); },
    drawer: (s) => { const p = wrapN(s.sel, N); let o = ""; for (let i = 0; i < N; i++) { const k = Math.min(Math.abs(i - p), N - Math.abs(i - p)), a = Math.min(1, k), r = lerp(11, 6.5, a), x = CX + (i - 13.5) * 20.4; o += A(x, 440, r, 0, 360, lerp(0.7, 0.26, a), 1.5) + moon(x, 440, r, (i + 0.5) / N, lerp(1, 0.55, a)); }
      return shadow(CX, 262, 62, -90 + (p / N) * 360) + row(AZ.map((a) => ICON[a]), s.sel, true) + T(CX, 392, AZ[near(s.sel, N)], 40, HI, "middle", 700) + o; },
    app: (s) => { const a = appOf(s); return (a.p ? whole(118, 358, 56, a.p / 2) : shadow(118, 358, 56, -60)) + T(206, 360, a.big, fit(a.big, 56, 390, 700), HI, "start", 700) + sub(206, 398, a.mid + (a.sm ? ", " + a.sm : "")) + (a.p ? "" : I(a.ic, 118, 358, 52)); },
    menu: (s) => { const q = near(s.menu, 4); return shadow(CX, 262, 62, -90 + s.menu * 90) + row(MENU.map((m) => m[1]), s.menu, false, 124, 80) + T(CX, 392, MENU[q][0], 38, HI, "middle", 700) + sub(CX, 428, s.app, "middle"); },
    listen: (s) => { let o = ""; for (const [amp, op] of [[54, 0.2], [34, 0.4], [14, 1]]) { const a = []; for (let i = 0; i < 120; i++) { const g = (i / 120) * TAU, w = 0.5 + 0.5 * Math.sin(g * 3 + s.t * 1.3) * Math.sin(g * 2 - s.t * 0.9 + 1); a.push(pt(CX, 246, 66 + amp * (0.3 + 0.7 * w * (0.4 + 0.6 * level(3, s.t))), i * 3)); } o += path(pts(a) + ringD(CX, 246, 62), op); } return o + para(CX, 396, D.heard, 34, 540, HI, "middle"); },
    answer: () => shadow(92, 316, 34, -150) + para(160, 322, D.ans, 35, 430, HI, "start", 1.24, 700) + sub(160, 420, D.heard),
    note: () => shadow(112, 344, 52, -40) + T(112, 361, D.who[0], 46, HI, "middle", 700) + T(204, 320, D.who, 24, MID) + para(204, 358, D.msg, 29, 392),
  }); }

// 3 ------------------------------------------------------------------ Reels
{ const LX = 112, RX = 528, Y = 286, TAPE = 372, SMALL = 38, FULL = 78, ROLL = [214, 426];
  const reel = (x, y, r, rot, u = 1) => { let holes = ringD(x, y, r) + ringD(x, y, 25 * u); let hub = ""; for (let i = 0; i < 3; i++) { const [a, b] = pt(x, y, 14 * u, rot + i * 120), [c, d] = pt(x, y, 24 * u, rot + i * 120); hub += L(a, b, c, d, HI, 4.5 * u); }
    return path(holes, 0.24) + A(x, y, r, 0, 360, HI, 2.5) + A(x, y, 25 * u, 0, 360, HI, 2.5) + hub; };
  const size = (f) => Math.sqrt(SMALL ** 2 + clamp(f, 0, 1) * (FULL ** 2 - SMALL ** 2));
  const deck = (f, rot, mid = true) => { const a = size(f), b = size(1 - f); return reel(LX, Y, a, rot) + reel(RX, Y, b, rot) + L(LX - a * 0.28, Y + a * 0.96, ROLL[0], TAPE, HI, 2.5) + L(ROLL[1], TAPE, RX + b * 0.28, Y + b * 0.96, HI, 2.5) + (mid ? L(ROLL[0], TAPE, ROLL[1], TAPE, HI, 2.5) : "") + C(ROLL[0], TAPE - 5, 5) + C(ROLL[1], TAPE - 5, 5); };
  const ride = (icons, sel, wrapIt) => (wrapIt ? around(icons.length, sel, 1.6) : line(icons.length, sel).filter((e) => Math.abs(e.k) <= 1.6)).map(({ i, k }) => { const z = mix(k, 72, 34); return I(icons[i], CX + shift(k, 82, 60), TAPE - 14 - z / 2, z, dim(k) * clamp((1.6 - Math.abs(k)) / 0.5, 0, 1)); }).join("");
  const words = (big, small) => T(CX, 420, big, 34, HI, "middle", 600) + (small ? sub(CX, 450, small, "middle", MID, 22) : "");
  add({ name: "Reels", font: "Geist", w: 500, order: AZ, from: "The tape screen on Teenage Engineering's OP-1, and the Nagra recorders in spy films.",
    idea: "Two tape reels. The left one is what has passed, the right one what is left: of your day, your app list or your route. Turning the ring winds the tape, and apps ride past on it. Hey Even records on the same tape.",
    good: "The ring on your finger and the reels on screen move as one. The most fun to scroll.", cost: "Only three apps fit between the reels at a time.",
    glance: () => deck(0.5, 20) + T(CX, 348, D.time, 68, HI, "middle", 600, F, 'letter-spacing="-2"') + sub(CX, 274, `${D.temp} ${D.sky}`, "middle") + T(CX, 420, D.ev, 30, HI, "middle", 600) + sub(CX, 450, "in " + D.evIn, "middle", MID, 22),
    running: (s) => { const q = near(s.run, 3); return deck(0.2 + s.run * 0.3, s.run * 120) + ride(RUN.map((a) => ICON[a]), s.run, false) + words(RUN[q], FACT[RUN[q]]); },
    drawer: (s) => { const n = AZ.length, p = wrapN(s.sel, n); return deck(Math.min(p, n - 1) / (n - 1), s.sel * 60) + ride(AZ.map((a) => ICON[a]), s.sel, true) + words(AZ[near(s.sel, n)]); },
    app: (s) => { const a = appOf(s); return deck(a.p || 0.5, 40) + I(a.ic, CX, 262, 58) + T(CX, 350, a.big, fit(a.big, 52, 216, 600), HI, "middle", 600) + T(CX, 420, a.mid, 28, HI, "middle") + sub(CX, 450, a.sm, "middle", MID, 22); },
    menu: (s) => { const q = near(s.menu, 4); return deck(0.2 + s.menu * 0.2, s.menu * 120) + ride(MENU.map((m) => m[1]), s.menu, false) + words(MENU[q][0], s.app); },
    listen: (s) => { let o = ""; for (let i = 0; i <= 20; i++) { const h = 3 + 40 * level(i, s.t) * Math.sin(((i + 1) / 22) * Math.PI); o += L(ROLL[0] + 12 + i * 9.4, TAPE - 40 - h, ROLL[0] + 12 + i * 9.4, TAPE - 40 + h, HI, 4); } return deck(0.35 + s.t * 0.01, s.t * 130) + o + T(CX, 428, D.heard, fit(D.heard, 32, 580), HI, "middle", 600); },
    answer: () => reel(82, 306, 32, 20, 0.6) + reel(82, 386, 24, 50, 0.6) + L(50, 306, 58, 386, HI, 2.5) + para(148, 322, D.ans, 35, 440, HI, "start", 1.24, 600) + sub(148, 420, D.heard),
    note: () => reel(92, 318, 34, 20, 0.6) + reel(92, 400, 24, 50, 0.6) + L(58, 318, 68, 400, HI, 2.5) + T(160, 322, D.who, 24, MID) + para(160, 360, D.msg, 31, 430),
  }); }

// 4 ------------------------------------------------------------------ Stave
{ const TOP = 226, GAP = 26, X0 = 44, X1 = 596, yOf = (app) => TOP + catOf(app) * GAP;
  const lines = (top, gap, x0 = X0, x1 = X1, o = LOW) => [0, 1, 2, 3, 4].map((i) => L(x0, top + i * gap, x1, top + i * gap, o, 2)).join("");
  const head = (x, y, o = HI) => G(`translate(${x} ${y}) rotate(-20)`, `<ellipse rx="10" ry="7.5" fill="currentColor"/>`, o) + L(x + 8.5, y - 3, x + 8.5, y - 42, o, 2.5);
  const notes = (items, sel, wrapIt, first, step, reach) => { const at = (wrapIt ? around(items.length, sel, reach) : line(items.length, sel)).map(({ i, k }) => ({ k, x: CX + shift(k, first, step), y: items[i].y, ic: items[i].ic, z: mix(k, 64, 30) }));
    return cut(lines(TOP, GAP), at.map((e) => C(e.x, e.y, e.z * 0.68)).join("")) + at.map((e) => I(e.ic, e.x, e.y, e.z, dim(e.k, 0.66, 0.05) * clamp((reach - Math.abs(e.k)) / 0.5, 0, 1))).join(""); };
  add({ name: "Stave", font: "Geist", w: 500, order: AZ, from: "Sheet music, player piano rolls, and the strings of a guitar.",
    idea: "Your apps are written as a tune. Each of the five lines is a kind of app (daily, voice, work, play, system), so the list has a melody you start to recognise. When you speak, the lines vibrate like strings.",
    good: "Shows what kind of app comes next before you can read its name.", cost: "The wide staff crosses your whole view while the drawer is open.",
    glance: () => T(X0 - 3, 344, D.time, 80, HI, "start", 600, F, 'letter-spacing="-3"') + T(X1, 310, D.ev, 28, HI, "end", 600) + sub(X1, 340, "in " + D.evIn, "end") + lines(384, 14) + head(150, 412) + head(330, 419, 0.6) + head(366, 412, 0.6) + head(516, 426, 0.6),
    running: (s) => { const q = near(s.run, 3); return notes(RUN.map((a) => ({ ic: ICON[a], y: yOf(a) })), s.run, false, 130, 110, 3) + T(CX, 414, RUN[q], 42, HI, "middle", 600) + sub(CX, 448, FACT[RUN[q]], "middle"); },
    drawer: (s) => { const a = AZ[near(s.sel, AZ.length)]; return notes(AZ.map((n) => ({ ic: ICON[n], y: yOf(n) })), s.sel, true, 82, 52, 4.6) + T(CX, 414, a, 42, HI, "middle", 600) + sub(CX, 448, CATS[catOf(a)][0], "middle"); },
    app: (s) => { const a = appOf(s); return I(a.ic, 78, 318, 68) + T(134, 338, a.big, fit(a.big, 60, 460, 600), HI, "start", 600) + lines(370, 10) + (a.p ? lines(370, 10, X0, X0 + (X1 - X0) * a.p, HI) : "") + T(X0, 450, a.mid, 25) + sub(X1, 450, a.sm, "end"); },
    menu: (s) => { const q = near(s.menu, 4); return notes(MENU.map((m, i) => ({ ic: m[1], y: TOP + [2, 1, 3, 4][i] * GAP })), s.menu, false, 104, 76, 4) + T(CX, 414, MENU[q][0], 42, HI, "middle", 600) + sub(CX, 448, s.app, "middle"); },
    listen: (s) => { let o = ""; for (let j = 0; j < 5; j++) { const p = [], amp = 11 * level(j * 4 + 2, s.t) + 1; for (let i = 0; i <= 92; i++) { const u = i / 92; p.push([X0 + u * (X1 - X0), 252 + j * 26 + Math.sin(u * Math.PI) * Math.sin(u * Math.PI * (4 + j * 2) + s.t * 9) * amp]); } o += strokeP(pts(p, false), HI, 2.5); } return o + para(CX, 426, D.heard, 34, 560, HI, "middle", 1.2, 600); },
    answer: () => paraUp(X0, 380, D.ans, 38, 540, HI, "start", 1.22, 600) + lines(404, 7) + sub(X0, 464, D.heard),
    note: () => paraUp(X0, 380, D.msg, 34, 540, HI, "start", 1.22, 600) + T(X0, 296, D.who, 24, MID) + lines(404, 7) + head(X1 - 30, 418) + sub(X0, 464, "Tap to reply"),
  }); }

// 5 ---------------------------------------------------------------- Droplet
{ const Y = 300;
  /** Two circles joined by a neck, as one liquid outline. */
  const goo = (x1, y1, r1, x2, y2, r2) => { const d = Math.hypot(x2 - x1, y2 - y1), one = ringD(x1, y1, r1), two = r2 > 1 ? ringD(x2, y2, r2) : ""; if (r1 < 1) return two; if (r2 <= 1 || d > (r1 + r2) * 1.55 || d <= Math.abs(r1 - r2)) return one + two;
    const HALF = Math.PI / 2, v = 0.5, u1 = d < r1 + r2 ? Math.acos((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d)) : 0, u2 = d < r1 + r2 ? Math.acos((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d)) : 0, b = Math.atan2(y2 - y1, x2 - x1), m = Math.acos((r1 - r2) / d);
    const a = [b + u1 + (m - u1) * v, b - u1 - (m - u1) * v, b + Math.PI - u2 - (Math.PI - u2 - m) * v, b - Math.PI + u2 + (Math.PI - u2 - m) * v], P = (x, y, r, g) => [x + r * Math.cos(g), y + r * Math.sin(g)];
    const p1 = P(x1, y1, r1, a[0]), p2 = P(x1, y1, r1, a[1]), p3 = P(x2, y2, r2, a[2]), p4 = P(x2, y2, r2, a[3]), h = Math.min(v * 2.4, Math.hypot(p1[0] - p3[0], p1[1] - p3[1]) / (r1 + r2)) * Math.min(1, (d * 2) / (r1 + r2));
    const c1 = P(p1[0], p1[1], r1 * h, a[0] - HALF), c2 = P(p2[0], p2[1], r1 * h, a[1] + HALF), c3 = P(p3[0], p3[1], r2 * h, a[2] + HALF), c4 = P(p4[0], p4[1], r2 * h, a[3] - HALF), f = (q) => q.map((n) => n.toFixed(1)).join(" ");
    return { one, two, neck: `M${f(p1)}C${f(c1)} ${f(c3)} ${f(p3)}L${f(p4)}C${f(c4)} ${f(c2)} ${f(p2)}Z` }; };
  const wet = (g) => (typeof g === "string" ? path(g) : path(g.one) + path(g.two) + path(g.neck));
  const pour = (icons, sel, wrapIt, step, reach) => { const f = sel - Math.floor(sel), r = 50, a = CX - f * step, b = CX + (1 - f) * step, ra = r * Math.sqrt(1 - f), rb = r * Math.sqrt(f);
    const at = (wrapIt ? around(icons.length, sel, reach) : line(icons.length, sel)).map(({ i, k }) => ({ i, k, x: CX + k * step }));
    return at.map((e) => I(icons[e.i], e.x, Y, 40, dim(e.k) * clamp(Math.abs(e.k) * 2.4 - 0.7, 0, 1) * clamp((reach - Math.abs(e.k)) / 0.5, 0, 1))).join("") + cut(wet(goo(a, Y, ra, b, Y, rb)), at.filter((e) => Math.abs(e.k) < 1).map((e) => I(icons[e.i], e.x, Y, mix(e.k, 56, 30), HI)).join("")); };
  const drop = (x, y, r, hole) => cut(path(ringD(x, y, r)), hole);
  const pill = (x, y, w, h) => `M${x + h / 2} ${y}h${w - h}a${h / 2} ${h / 2} 0 0 1 0 ${h}h${-(w - h)}a${h / 2} ${h / 2} 0 0 1 0 ${-h}Z`;
  const inkT = (x, y, t, z, w, a = "middle") => `<text x="${x}" y="${y}" font-family="${F}" font-weight="${w}" font-size="${z}" text-anchor="${a}" style="fill:#000">${t}</text>`;
  add({ name: "Droplet", font: "Geist", w: 500, order: AZ, from: "Apple's Dynamic Island and the liquid metal in Terminator 2.",
    idea: "The only solid thing you ever see is one drop of light, with what matters cut out of it. Turn the ring and the drop pours from one app into the next. It splits when something new arrives and ripples when you talk.",
    good: "The selection is impossible to miss, even in bright sun.", cost: "The brightest of the ten; solid light can glow in the dark.",
    glance: () => { const p = pill(44, 318, 216, 88), g = goo(216, 362, 44, 300, 362, 29); return cut(path(p) + (typeof g === "string" ? path(g) : path(g.two) + path(g.neck)), inkT(150, 382, D.time, 58, 600) + inkT(300, 371, "18m", 24, 600)) + T(350, 356, D.ev, 30, HI, "start", 600) + sub(350, 388, "at " + D.evAt) + sub(66, 440, `${D.date}, ${D.temp} ${D.sky}`); },
    running: (s) => { const q = near(s.run, 3); return pour(RUN.map((a) => ICON[a]), clamp(s.run, 0, 2), false, 112, 3) + T(CX, 408, RUN[q], 40, HI, "middle", 600) + sub(CX, 442, FACT[RUN[q]], "middle"); },
    drawer: (s) => pour(AZ.map((a) => ICON[a]), s.sel, true, 92, 3.4) + T(CX, 414, AZ[near(s.sel, AZ.length)], 42, HI, "middle", 600),
    app: (s) => { const a = appOf(s); return drop(102, 356, 54, I(a.ic, 102, 356, 60)) + T(182, 360, a.big, fit(a.big, 58, 410, 600), HI, "start", 600) + sub(182, 396, a.mid + (a.sm ? ", " + a.sm : "")) + (a.p ? path(pill(182, 420, 410 * a.p, 8)) + path(pill(182 + 410 * a.p + 6, 422, Math.max(4, 404 - 410 * a.p), 4), a.p < 1 ? LOW : 0) : ""); },
    menu: (s) => { const q = near(s.menu, 4); return pour(MENU.map((m) => m[1]), clamp(s.menu, 0, 3), false, 92, 4) + T(CX, 408, MENU[q][0], 40, HI, "middle", 600) + sub(CX, 442, s.app, "middle"); },
    listen: (s) => { const a = [], v = 0.4 + 0.6 * level(2, s.t); for (let i = 0; i < 120; i++) { const g = (i / 120) * TAU; a.push(pt(CX, 270, 56 + v * (8 * Math.sin(g * 3 + s.t * 3) + 2.5 * Math.sin(g * 5 - s.t * 4) + 9 * Math.cos(g * 2 + s.t * 2)), i * 3)); } return path(pts(a)) + para(CX, 400, D.heard, 34, 540, HI, "middle", 1.2, 600); },
    answer: () => path(ringD(66, 310, 17)) + path(ringD(94, 288, 7)) + para(118, 322, D.ans, 36, 460, HI, "start", 1.24, 600) + sub(118, 420, D.heard),
    note: () => { const g = goo(104, 356, 50, 168, 300, 15); return cut(wet(g), inkT(104, 373, D.who[0], 48, 600)) + T(206, 320, D.who, 24, MID) + para(206, 358, D.msg, 30, 390); },
  }); }

// 6 ------------------------------------------------------------------- Gaze
{ /** One eye: a soft lozenge cut by an upper lid and a smiling cheek. open 0..1; lid tilts by `tilt`. */
  const eye = (cx, cy, w, h, { open = 1, smile = 0, tilt = 0, side = 1 } = {}) => { const topL = [], bot = []; for (let i = 0; i <= 40; i++) { const u = -Math.cos((i / 40) * Math.PI), f = (1 - Math.abs(u) ** 2.15) ** (1 / 2.15), hi = -h * f, lo = h * f, lid = -h * (2 * open - 1) + tilt * side * u * h + (1 - open) * h * 0.9 * u * u, cheek = h - smile * h * 1.75 * (1 - 0.62 * u * u) ; const a = Math.max(hi, lid), b = Math.min(lo, cheek); if (b > a) { topL.push([cx + u * w, cy + a]); bot.unshift([cx + u * w, cy + b]); } } return path(pts([...topL, ...bot])); };
  const eyes = (cx, cy, u, m = {}) => { m = { tilt: 0, ...m }; const dx = (m.dx || 0) * u, dy = (m.dy || 0) * u, g = 45 * u; return [-1, 1].map((side) => { const far = 1 - 0.1 * side * -(m.dx || 0) / 14; return eye(cx + side * g + dx, cy + dy, 31 * u * far, (m.tall || 24) * u * far, { ...m, side }); }).join(""); };
  const MOOD = [{ dy: 4 }, { tall: 27, dy: -3 }, { open: 0.72 }, { smile: 0.55 }, { open: 0.82, dx: 6 }];
  const mood = (app) => (app === "Music" ? { smile: 0.62 } : MOOD[catOf(app)] || {});
  const mixMood = (a, b, f) => { const o = {}; for (const [k, d] of Object.entries({ dx: 0, dy: 0, tall: 24, open: 1, smile: 0, tilt: 0 })) o[k] = lerp(a[k] ?? d, b[k] ?? d, f); return o; };
  const look = (names, sel) => { const n = names.length, i = Math.floor(sel), f = sel - i, m = mixMood(mood(names[wrapN(i, n)]), mood(names[wrapN(i + 1, n)]), f), go = Math.sin(f * Math.PI); m.dx += go * 14; m.open *= 1 - 0.35 * go; return m; };
  const row = (icons, sel, wrapIt, first = 104, step = 78) => (wrapIt ? around(icons.length, sel, 3.3) : line(icons.length, sel)).map(({ i, k }) => I(icons[i], CX + shift(k, first, step), 328, mix(k, 72, 40), dim(k) * clamp((3.3 - Math.abs(k)) / 0.4, 0, 1))).join("");
  add({ name: "Gaze", font: "Montserrat", w: 400, order: AZ, from: "EVE in WALL·E, and Anki's Cozmo and Vector robots, whose eyes do all the talking.",
    idea: "Hey Even gets a face: two soft eyes and nothing else. They look towards the app you are turning to, widen when you speak, and smile when they have an answer. The rest of the screen stays plain.",
    good: "Warm, and you can tell what it is doing without reading a word.", cost: "Some people will not want a character in their glasses.",
    glance: () => eyes(CX, 262, 0.8, { dy: 5 }) + T(CX, 386, D.time, 82, HI, "middle", 400, F, 'letter-spacing="-2"') + T(CX, 426, `${D.ev} in ${D.evIn}`, 26, HI, "middle") + sub(CX, 458, `${D.temp} ${D.sky}`, "middle"),
    running: (s) => { const q = near(s.run, 3); return eyes(CX, 222, 0.8, look(RUN, clamp(s.run, 0, 2))) + row(RUN.map((a) => ICON[a]), s.run, false, 130, 100) + T(CX, 420, RUN[q], 38, HI, "middle") + sub(CX, 454, FACT[RUN[q]], "middle"); },
    drawer: (s) => eyes(CX, 222, 0.8, look(AZ, s.sel)) + row(AZ.map((a) => ICON[a]), s.sel, true) + T(CX, 428, AZ[near(s.sel, AZ.length)], 42, HI, "middle"),
    app: (s) => { const a = appOf(s); return eyes(100, 356, 0.86, s.app === "Navigate" ? { dx: -12 } : mood(s.app)) + T(208, 362, a.big, fit(a.big, 58, 388), HI) + T(208, 398, a.mid, 25) + sub(208, 430, a.sm); },
    menu: (s) => { const q = near(s.menu, 4); return eyes(CX, 222, 0.8, { open: 0.62, dx: (s.menu - 1.5) * 5 }) + row(MENU.map((m) => m[1]), s.menu, false, 104, 78) + T(CX, 420, MENU[q][0], 38, HI, "middle") + sub(CX, 454, s.app, "middle"); },
    listen: (s) => eyes(CX, 262, 1.45, { tall: 25 + 7 * level(2, s.t), dy: -2 }) + para(CX, 396, D.heard, 34, 560, HI, "middle"),
    answer: () => eyes(108, 320, 0.95, { smile: 0.64 }) + para(212, 318, D.ans, 34, 390) + sub(212, 414, D.heard),
    note: () => eyes(108, 344, 0.95, { dx: 10, tall: 27 }) + T(212, 314, D.who, 25, MID) + para(212, 352, D.msg, 30, 390),
  }); }

// 7 ---------------------------------------------------------------- Plateau
{ const COS = 0.866, SIN = 0.5, iso = (ox, oy, c, x, y, z = 0) => [ox + (x - y) * COS * c, oy + (x + y) * SIN * c - z];
  /** A block standing on the floor: lit top, two darker sides. */
  const block = (X, Y, w, h, o = HI, top = 1) => { const a = w * COS, b = w * SIN, T0 = Y - h; return `<path d="${pts([[X, T0 - b], [X + a, T0], [X + a, Y], [X, Y + b], [X - a, Y], [X - a, T0]])}" style="fill:#000"/>` + path(pts([[X, T0 - b], [X + a, T0], [X, T0 + b], [X - a, T0]]), o * top) + (h > 0.5 ? path(pts([[X - a, T0 + 1.5], [X - 0.8, T0 + b + 1.5], [X - 0.8, Y + b], [X - a, Y]]), o * 0.48) + path(pts([[X + a, T0 + 1.5], [X + 0.8, T0 + b + 1.5], [X + 0.8, Y + b], [X + a, Y]]), o * 0.24) : ""); };
  const flat = (n, X, Y, z, o) => G(`matrix(${COS} ${SIN} ${-COS} ${SIN} ${X.toFixed(1)} ${Y.toFixed(1)})`, I(n, 0, 0, z, HI), o);
  const COLS = 7, CELL = 45, OX = 288, OY = 160, cell = (i) => { const r = Math.floor(i / COLS), c = i % COLS; return [r % 2 ? COLS - 1 - c : c, r]; };
  const plinths = (names, icons, sel) => { const n = names.length, gap = n === 3 ? 170 : 134; return names.map((_, i) => { const k = Math.abs(i - sel), lift = lerp(74, 18, Math.min(1, k)), X = CX + (i - (n - 1) / 2) * gap; return block(X, 330, 46, lift, k < 0.5 ? 1 : 0.62, lerp(0.95, 0.5, Math.min(1, k))) + I(icons[i], X, 332 - lift - lerp(62, 50, Math.min(1, k)), lerp(60, 42, Math.min(1, k)), dim(k)); }).join(""); };
  add({ name: "Plateau", font: "Montserrat", w: 400, order: AZ, from: "Monument Valley by ustwo, and isometric architecture drawings.",
    idea: "A tiny world of blocks and light. All 28 apps lie flat on one floor, and the one you are on stands up. Running apps are three plinths. The stairs on the wake screen are the minutes until your next event.",
    good: "Every app is visible at once, in a place you can remember.", cost: "Icons lying flat are harder to read until they stand up.",
    glance: () => { let o = ""; const n = 6, w = 24; for (let i = n - 1; i >= 0; i--) o += block(446 + i * w * COS, 392 - i * w * SIN, w, 8 + i * 15, HI, i === n - 1 ? 1 : 0.8); const fx = 446 + 5 * w * COS, fy = 392 - 5 * w * SIN - 83; return o + L(fx, fy, fx, fy - 52, HI, 3) + path(pts([[fx + 1, fy - 53], [fx + 30, fy - 43], [fx + 1, fy - 32]])) + C(446, 392 - 8 - 9, 9) +
        G(`matrix(${COS} ${-SIN} 0 1 42 414)`, T(0, 0, D.time, 112, HI, "start", 400, F, 'letter-spacing="-3"')) + T(596, 432, D.ev, 27, HI, "end") + sub(596, 461, "in " + D.evIn, "end") + sub(44, 461, `${D.temp} ${D.sky}`); },
    running: (s) => { const q = near(s.run, 3); return plinths(RUN, RUN.map((a) => ICON[a]), s.run) + T(CX, 424, RUN[q], 40, HI, "middle") + sub(CX, 456, FACT[RUN[q]], "middle"); },
    drawer: (s) => { const n = AZ.length, p = wrapN(s.sel, n), i0 = Math.floor(p) % n, f = p - Math.floor(p), a = cell(i0), b = cell((i0 + 1) % n), x = lerp(a[0], b[0], f), y = lerp(a[1], b[1], f), [X, Y] = iso(OX, OY, CELL, x, y), up1 = 1 - 0.25 * Math.sin(f * Math.PI), me = near(s.sel, n);
      const body = AZ.map((name, i) => { const [u, v] = cell(i), [px, py] = iso(OX, OY, CELL, u, v), d = Math.hypot(u - x, v - y); return flat(ICON[name], px, py, 34, clamp(d * 1.3 - 0.3, 0, 1) * (d < 1.6 ? 0.7 : 0.46)); }).join(""), top = Y - 62 * up1;
      return cut(body, C(X, top, 48) + L(X, top, X, Y, HI, 18)) + block(X, Y, 25, 5, HI, 0.95) + L(X, Y - 8, X, top + 38, HI, 2.5) + I(ICON[AZ[me]], X, top, 66) + T(44, 446, AZ[me], 40, HI); },
    app: (s) => { const a = appOf(s); let o = ""; if (a.p) { const n = 8; for (let i = n - 1; i >= 0; i--) o += block(66 + i * 20 * COS, 438 - i * 20 * SIN, 20, 6 + (i + 1 <= Math.round(a.p * n) ? 12 : 0), i + 1 <= Math.round(a.p * n) ? 1 : 0.5, 0.95); } else o = block(116, 410, 44, 24) + I(a.ic, 116, 326, 58);
      return o + (a.p ? I(a.ic, 82, 336, 64) : "") + T(222, 366, a.big, fit(a.big, 58, 374), HI) + T(222, 402, a.mid, 25) + sub(222, 434, a.sm); },
    menu: (s) => { const q = near(s.menu, 4); return plinths(MENU, MENU.map((m) => m[1]), s.menu) + T(CX, 424, MENU[q][0], 40, HI, "middle") + sub(CX, 456, s.app, "middle"); },
    listen: (s) => { let o = ""; const n = 9; for (let i = 0; i < n; i++) { const h = 6 + 92 * level(i * 2, s.t) * Math.sin(((i + 0.8) / (n + 0.6)) * Math.PI); o += block(CX + (i - 4) * 46, 330, 21, h, HI, 0.95); } return o + para(CX, 412, D.heard, 33, 560, HI, "middle"); },
    answer: () => block(84, 340, 30, 34) + para(150, 322, D.ans, 34, 440) + sub(150, 418, D.heard),
    note: () => block(100, 384, 44, 26) + T(100, 330, D.who[0], 54, HI, "middle", 500) + T(200, 318, D.who, 25, MID) + para(200, 356, D.msg, 30, 396),
  }); }

// 8 ---------------------------------------------------------------- Sunpath
{ const X0 = 40, X1 = 600, HZ = 330, AMP = 92, NOW = 10.7, N = 28, SLOT0 = Math.round((NOW / 24) * N);
  const yAt = (x, amp = AMP) => HZ - 14 - amp * Math.cos((((x - X0) / (X1 - X0)) * 24 - 12) / 24 * TAU), xAt = (h) => X0 + (h / 24) * (X1 - X0);
  const seg = (a, b, o, w) => { const p = []; for (let i = 0; i <= 60; i++) { const x = a + ((b - a) * i) / 60; p.push([x, yAt(x)]); } return strokeP(pts(p, false), o, w); };
  // Where the sun crosses the horizon.
  const rise = X0 + (X1 - X0) * (12 - (Math.acos(-14 / AMP) / TAU) * 24) / 24, set = X0 + X1 - rise;
  const sky = (holes = "") => cut(seg(X0, rise, FAINT, 2.5) + seg(rise, set, 0.62, 2.5) + seg(set, X1, FAINT, 2.5) + L(X0, HZ, X1, HZ, LOW, 2), holes);
  const words = (big, z, small, o = MID) => T(CX, 392, big, fit(big, z, 300, 600), HI, "middle", 600) + (small ? T(CX, 426, small, 23, o, "middle") : "");
  const suns = (icons, sel) => { const n = icons.length, at = icons.map((ic, i) => { const x = CX + (i - (n - 1) / 2) * (n === 3 ? 124 : 96), k = i - sel; return { ic, x, y: yAt(x), z: mix(k, 66, 38), k }; }); return sky(at.map((e) => C(e.x, e.y, e.z * 0.72)).join("")) + at.map((e) => I(e.ic, e.x, e.y, e.z, dim(e.k))).join(""); };
  add({ name: "Sunpath", font: "Geist", w: 500, order: AZ, from: "The Apple Watch Solar face, Pebble's Timeline and Google Glass, where scrolling meant moving through time.",
    idea: "The day drawn as the sun's path over the horizon. Apps sit along it at the hour you use them, so the drawer opens at now with the likeliest app already chosen. In an app, the sun shows how far along you are.",
    good: "The drawer usually opens on the right app. Reads like a landscape, not a menu.", cost: "Needs a week or two to learn your habits, and an app may move as they change.",
    glance: () => { const x = xAt(NOW), y = yAt(x); return sky(C(x, y, 27)) + C(x, y, 17) + T(CX, 398, D.time, 76, HI, "middle", 600, F, 'letter-spacing="-2"') + T(CX, 434, `${D.ev} in ${D.evIn}`, 25, HI, "middle") + sub(CX, 465, `${D.temp} ${D.sky}`, "middle"); },
    running: (s) => { const q = near(s.run, 3); return suns(RUN.map((a) => ICON[a]), s.run) + words(RUN[q], 42, FACT[RUN[q]]); },
    drawer: (s) => { const p = wrapN(s.sel + SLOT0, N), S = X0 + 48 + (p / (N - 1)) * (X1 - X0 - 96), me = near(s.sel, N), at = AZ.map((a, i) => { const slot = (i + SLOT0) % N; let k = slot - p; if (k < -N + 1) k += N; const span = k > 0 ? X1 - 8 - S : S - X0 - 8, count = k > 0 ? N - 1 - p : p, far = Math.abs(k), first = Math.min(74, span), x = S + Math.sign(k) * (far < 1 ? far * first : first + ((far - 1) * (span - first)) / Math.max(1, count - 1)); return { a, k, x, y: yAt(x), z: far < 1 ? lerp(70, 34, far) : 34 }; });
      const hr = Math.floor(wrapN((p / N) * 24 + 0.3, 24)); return sky(at.map((e) => C(e.x, e.y, Math.abs(e.k) < 1.5 ? e.z * 0.68 : 6)).join("")) + at.map((e) => Math.abs(e.k) < 1.5 ? I(ICON[e.a], e.x, e.y, e.z, dim(e.k, 0.7)) : C(e.x, e.y, 3.2, 0.62)).join("") + words(AZ[me], 44, `around ${String(hr).padStart(2, "0")}:00`); },
    app: (s) => { const a = appOf(s), x = lerp(rise, set, a.p || 0.5), y = yAt(x); return sky(C(x, y, a.p ? 26 : 46)) + (a.p ? (x - 26 > rise ? seg(rise, x - 27, HI, 4) : "") + C(x, y, 17) : I(a.ic, x, y, 64)) + (a.p ? I(a.ic, 200, 382, 54) : "") + T(a.p ? 240 : CX, 400, a.big, fit(a.big, 52, a.p ? 226 : 300, 600), HI, a.p ? "start" : "middle", 600) + sub(CX, 440, a.mid + (a.sm ? ", " + a.sm : ""), "middle"); },
    menu: (s) => { const q = near(s.menu, 4); return suns(MENU.map((m) => m[1]), s.menu) + words(MENU[q][0], 42, s.app); },
    listen: (s) => { const p = []; for (let i = 0; i <= 140; i++) { const u = i / 140, x = X0 + u * (X1 - X0), e = Math.sin(u * Math.PI) ** 2; p.push([x, 290 - e * (30 + Math.sin(u * 34 + s.t * 7) * 34 * level(3, s.t) + Math.sin(u * 19 - s.t * 5) * 20 * level(8, s.t))]); } return strokeP(pts(p, false), HI, 3.5) + L(X0, HZ, X1, HZ, LOW, 2) + para(CX, 388, D.heard, 34, 540, HI, "middle", 1.2, 600); },
    answer: () => L(X0, HZ - 26, X1, HZ - 26, LOW, 2) + A(CX, HZ - 26, 30, 180, 360, HI, 3) + path(`M${CX - 20} ${HZ - 29}a20 20 0 0 1 40 0Z`) + para(CX, 350, D.ans, 35, 460, HI, "middle", 1.22, 600) + sub(CX, 440, D.heard, "middle"),
    note: () => L(X0, HZ - 26, X1, HZ - 26, LOW, 2) + path(`M${CX - 14} ${HZ - 29}a14 14 0 0 1 28 0Z`) + T(CX, 346, D.who, 25, MID, "middle") + para(CX, 384, D.msg, 31, 470, HI, "middle", 1.24, 600),
  }); }

// 9 ------------------------------------------------------------- Departures
{ const MONO = "Geist Mono", ADV = 0.6, CAP = 0.36, X0 = 44;
  const cellW = (z) => z * ADV;
  /** One split-flap character: it folds shut on `a` and opens on `b` as f goes 0..1. */
  const flap = (x, y, z, a, b, f, o) => { const c = f < 0.5 ? a : b, k = Math.abs(1 - 2 * f), mid = y - z * CAP; return c === " " || k < 0.06 ? "" : G(`translate(${(x + cellW(z) / 2).toFixed(1)} ${mid.toFixed(1)}) scale(1 ${k.toFixed(3)})`, T(0, z * CAP, c, z, o, "middle", 500, MONO)); };
  const word = (x, y, z, a, b = a, f = 0, o = HI) => { const n = Math.max(a.length, b.length); let out = ""; for (let i = 0; i < n; i++) out += flap(x + i * cellW(z), y, z, a[i] || " ", b[i] || " ", clamp(f * 1.7 - (i / n) * 0.7, 0, 1), o); return z < 30 ? out : cut(out, L(x - 4, y - z * CAP, x + n * cellW(z) + 4, y - z * CAP, HI, Math.max(1.6, z * 0.035))); };
  const roll = (names, sel) => { const n = names.length, i = Math.floor(sel), f = sel - i; return (d) => [names[wrapN(i + d, n)], names[wrapN(i + d + 1, n)], f]; };
  const up1 = (t) => t.toUpperCase();
  const board = (names, icons, sel, facts, big = 50) => { const at = roll(names.map(up1), sel), f = sel - Math.floor(sel), q = near(sel, names.length), rows = names.length > 4 ? [1, 2, 3] : [], z = 26;
    return G(`translate(76 296) scale(1 ${Math.abs(1 - 2 * f).toFixed(3)})`, I(icons[q], 0, 0, 62)) + word(132, 296 + big * CAP, big, ...at(0)) + rows.map((d) => { const i = wrapN(Math.floor(sel) + d + (f > 0.5 ? 1 : 0), names.length); return I(icons[i], 76, 338 + d * 34 - 9, 26, d === 3 ? 0.44 : 0.6) + word(132, 338 + d * 34, z, ...at(d), d === 3 ? 0.44 : 0.6); }).join("") + (facts ? word(132, 372, z, ...roll(facts.map(up1), sel)(0), MID) : ""); };
  add({ name: "Departures", font: MONO, w: 500, order: AZ, from: "Solari split-flap boards, designed by Gino Valle, in stations and airports since the 1950s.",
    idea: "A station board. Things leave in order: your next event, then what follows. Turn the ring and every letter flips to the next app. Hey Even spells your words out letter by letter.",
    good: "Superb legibility, which is why stations used it. Flipping letters need very little data over Bluetooth.", cost: "Capital letters read a little slower in long messages.",
    glance: () => word(X0 - 4, 330, 92, D.time) + word(380, 298, 25, "24° CLEAR", undefined, 0, MID) + word(380, 330, 25, "TUE 22 DEC", undefined, 0, MID) + [["11:00", "DESIGN REVIEW", "18 MIN", HI], ["NOW", "2 MESSAGES", "", 0.55]].map(([a, b, c, o], i) => word(X0, 390 + i * 40, 27, a, undefined, 0, o) + word(164, 390 + i * 40, 27, b, undefined, 0, o) + (c ? word(596 - c.length * cellW(27), 390 + i * 40, 27, c, undefined, 0, o) : "")).join(""),
    running: (s) => board(RUN, RUN.map((a) => ICON[a]), clamp(s.run, 0, 2), RUN.map((a) => FACT[a])) + RUN.map((_, i) => L(134 + i * 34, 404, 156 + i * 34, 404, dim(i - s.run, 0.4), 4)).join(""),
    drawer: (s) => board(AZ, AZ.map((a) => ICON[a]), s.sel, null),
    app: (s) => { const a = appOf(s), b = up1(a.big), z = Math.min(64, 460 / (b.length * ADV)); return I(a.ic, 76, 330, 70) + word(136, 330 + z * CAP, z, b) + word(X0, 408, 27, up1(a.mid)) + (a.sm ? word(596 - a.sm.length * cellW(27), 408, 27, up1(a.sm), undefined, 0, MID) : ""); },
    menu: (s) => board(MENU.map((m) => m[0]), MENU.map((m) => m[1]), clamp(s.menu, 0, 3), MENU.map(() => s.app)) + MENU.map((_, i) => L(134 + i * 34, 404, 156 + i * 34, 404, dim(i - s.menu, 0.4), 4)).join(""),
    listen: (s) => { const z = 42, ls = wrap(up1(D.heard), z, 552, 500, MONO), last = ls.length - 1; return ls.map((l, i) => { const y = 340 + i * 58, keep = i === last ? l.length - 3 : l.length; let o = word(X0, y, z, l.slice(0, keep)); if (i === last) [..."AEI"].forEach((c, j) => { const f = wrapN(s.t * 2.6 + j * 0.31, 1); o += cut(flap(X0 + (keep + j) * cellW(z), y, z, l[keep + j] || " ", String.fromCharCode(65 + ((Math.floor(s.t * 2.6) * 7 + j * 5) % 26)), f * 0.16 * (j + 1), HI), L(X0 + (keep + j) * cellW(z), y - z * CAP, X0 + (keep + j + 1) * cellW(z), y - z * CAP, HI, 1.8)); }); return o; }).join(""); },
    answer: () => wrap(up1(D.ans), 40, 552, 500, MONO).map((l, i) => word(X0, 334 + i * 54, 40, l)).join("") + T(X0, 446, D.heard, 23, MID),
    note: () => word(X0, 300, 27, up1(D.who), undefined, 0, MID) + wrap(up1(D.msg), 34, 552, 500, MONO).map((l, i) => word(X0, 352 + i * 46, 34, l)).join(""),
  }); }

// 10 ----------------------------------------------------------- Supergraphic
{ const outline = (body, w = 2.6) => { const id = uid(); return `<filter id="${id}" filterUnits="userSpaceOnUse" x="-200" y="-100" width="1100" height="700"><feMorphology in="SourceAlpha" operator="erode" radius="${w}" result="e"/><feComposite in="SourceGraphic" in2="e" operator="out"/></filter><g filter="url(#${id})">${body}</g>`; };
  const hollow = (x, y, t, z, o = HI, a = "start", ls = -4) => `<text x="${x}" y="${y}" font-family="${F}" font-weight="700" font-size="${z.toFixed(1)}" text-anchor="${a}" letter-spacing="${ls}" opacity="${o}" style="fill:none;stroke:currentColor;stroke-width:2.8;stroke-linejoin:round">${t}</text>`;
  const parade = (icons, sel, wrapIt) => (wrapIt ? around(icons.length, sel, 3.6) : line(icons.length, sel)).map(({ i, k }) => { const a = Math.abs(k); if (k < -0.98 || k > 3.4) return ""; const z = k <= 0 ? 232 : k < 1 ? lerp(232, 84, k) : lerp(84, 50, (k - 1) / 2), x = k <= 0 ? 168 + k * 330 : k < 1 ? lerp(168, 372, k) : 372 + (k - 1) * 94, y = 372 - z / 2, body = I(icons[i], x, y, z);
      return a < 0.6 ? G("translate(0 0)", outline(body), k < 0 ? 1 + k * 0.9 : 1) : G("translate(0 0)", body, k < 0 ? 0 : k < 1 ? 0.62 : clamp(0.66 - (k - 1) * 0.12, 0, 1) * clamp((3.4 - k) / 0.4, 0, 1)); }).join("");
  const label = (t, more) => T(50, 440, t, 44, HI, "start", 700) + (more ? sub(590, 438, more, "end") : "");
  add({ name: "Supergraphic", font: "Space Grotesk", w: 500, order: AZ, from: "Barbara Stauffacher Solomon's painted walls at Sea Ranch, and the outlined titles of Stranger Things.",
    idea: "Everything important is huge, but only its outline is lit, so you look straight through it. The time spans the whole lens. In the drawer, one giant icon stands in front of a line of small ones waiting their turn.",
    good: "The boldest, and readable from the corner of your eye. Giant shapes, very few lit pixels.", cost: "Big shapes reach into the middle of your view, and you see what comes next but not what you passed.",
    glance: () => { const z = fit(D.time, 300, 566, 700); return hollow(42, 456, D.time, z) + T(44, 246, D.ev, 30, HI, "start", 700) + sub(44, 276, "in " + D.evIn) + sub(596, 246, `${D.temp} ${D.sky}`, "end") + sub(596, 276, D.date, "end"); },
    running: (s) => { const q = near(s.run, 3); return parade(RUN.map((a) => ICON[a]), clamp(s.run, 0, 2), false) + label(RUN[q], FACT[RUN[q]]); },
    drawer: (s) => parade(AZ.map((a) => ICON[a]), s.sel, true) + label(AZ[near(s.sel, AZ.length)]),
    app: (s) => { const a = appOf(s), nav = s.app === "Navigate", z = fit(a.big, 190, 540, 700); return nav ? outline(I(a.ic, 150, 290, 210)) + hollow(262, 366, "200", 166, HI, "start", -4) + T(566, 366, "m", 40, HI, "start", 700) + label(a.mid, a.sm) : hollow(46, 366, a.big, z, HI, "start", -2) + label(a.mid, a.sm); },
    menu: (s) => { const q = near(s.menu, 4); return parade(MENU.map((m) => m[1]), clamp(s.menu, 0, 3), false) + label(MENU[q][0], s.app); },
    listen: (s) => { let o = ""; for (let i = 0; i < 9; i++) { const h = 26 + 150 * level(i * 2, s.t) * Math.sin(((i + 1) / 10) * Math.PI); o += `<rect x="${68 + i * 58}" y="${(262 - h / 2).toFixed(1)}" width="40" height="${h.toFixed(1)}" rx="20" fill="none" stroke="currentColor" stroke-width="2.8"/>`; } return o + para(CX, 410, D.heard, 36, 560, HI, "middle", 1.2, 700); },
    answer: () => hollow(40, 296, "No.", 150) + para(44, 360, "Dry until Thursday, 18° by nine.", 38, 540, HI, "start", 1.2, 700) + sub(44, 450, D.heard),
    note: () => hollow(40, 278, D.who, 130, HI, "start", -2) + para(44, 366, D.msg, 35, 540, HI, "start", 1.22, 700) + sub(44, 450, "Tap to reply"),
  }); }
