// Dim steps chosen to survive daylight.
const LOW = 0.42, FAINT = 0.32;
const fall = (k, near = 0.56, step = 0.07) => { const a = Math.abs(k); return a < 1 ? 1 - (1 - near) * a : Math.max(0.36, near - step * (a - 1)); };

// 1 ------------------------------------------------------------------ Horizon
{ const y0 = 376, x0 = 44, x1 = 596;
  const base = (a, b, o = LOW) => L(x0, y0, x1, y0, o, 2) + (b > a ? L(a, y0, b, y0, HI, 4) : "");
  add({ name: "Horizon", font: "Geist", w: 500, order: AZ,
    idea: "One thin line near the bottom of your view, and everything stands on it. At a glance it is your day; in the drawer it is where you are in the list; in an app it is progress; when you speak it is your voice.",
    good: "Calm, and the same object in every screen.", cost: "The drawer shows seven apps at a time.",
    glance: () => { const x = (h) => x0 + ((h - 8) / 12) * (x1 - x0), n = x(10.7);
      return base(x0, n) + C(n, y0, 7) + [11, 14, 17.5].map((h) => L(x(h), y0 - 7, x(h), y0 + 7, h === 11 ? HI : MID, 3)).join("") +
        T(x0 - 3, y0 - 24, D.time, 68, HI, "start", 500, F, 'letter-spacing="-2"') + T(x1, y0 - 54, D.ev, 25, HI, "end") + T(x1, y0 - 24, "in " + D.evIn, 22, MID, "end") +
        T(x0, y0 + 38, D.date, 20, MID) + T(x1, y0 + 38, `${D.temp} ${D.sky}`, 20, MID, "end"); },
    running: (s) => { const xs = [130, 320, 510], sel = s.run, r = Math.round(sel), cx = 130 + 190 * sel;
      return base(cx - 44, cx + 44) + RUN.map((a, i) => I(ICON[a], xs[i], y0 - 22 - mix(i - sel, 64, 38) / 2, mix(i - sel, 64, 38), fall(i - sel))).join("") +
        T(xs[r], y0 + 38, RUN[r], 27, HI, "middle") + T(xs[r], y0 + 66, FACT[RUN[r]], 20, MID, "middle"); },
    drawer: (s) => { const n = AZ.length, seg = (x1 - x0) / n, p = (((s.sel % n) + n) % n) * seg + x0;
      return base(p, Math.min(x1, p + seg)) + around(n, s.sel, 3.6).map(({ i, k }) => I(ICON[AZ[i]], 320 + shift(k, 92, 74), y0 - 24 - mix(k, 72, 36) / 2, mix(k, 72, 36), fall(k) * (Math.abs(k) > 3 ? 4 - Math.abs(k) : 1))).join("") +
        T(320, y0 + 46, AZ[near(s.sel, n)], 34, HI, "middle"); },
    app: (s) => { const a = appOf(s); return base(x0, x0 + (x1 - x0) * a.p) + I(a.ic, x0 + 36, y0 - 60, 72) + T(x0 + 92, y0 - 32, a.big, fit(a.big, 60, 460), HI, "start", 500, F, 'letter-spacing="-1"') + T(x0, y0 + 40, a.mid, 24) + T(x1, y0 + 40, a.sm, 22, MID, "end"); },
    menu: (s) => { const cx = 113 + 138 * s.menu; return base(cx - 56, cx + 56) + MENU.map(([m], i) => T(113 + 138 * i, y0 - 22, m, 25, fall(i - s.menu, 0.55), "middle")).join("") + T(320, y0 + 40, s.app, 20, MID, "middle"); },
    listen: (s) => { let w = ""; for (let i = 0; i < 47; i++) { const x = 90 + i * 10, e = Math.exp(-(((i - 23) / 11) ** 2)) * 30 * level(i, s.t); w += L(x, y0 - e, x, y0 + e, HI, 3); } return L(x0, y0, 80, y0, LOW) + L(560, y0, x1, y0, LOW) + w + up(320, y0 - 52, D.heard, 34, 540, HI, "middle"); },
    answer: () => base(0, 0) + up(x0, y0 - 24, D.ans, 34, 545) + T(x0, y0 + 38, D.heard, 20, MID),
    note: () => base(x0, x0 + 60) + up(x0, y0 - 24, D.msg, 30, 545) + T(x0, y0 + 38, D.who, 22, MID) + T(x1, y0 + 38, "Tap to reply", 20, MID, "end"),
  }); }

// 2 --------------------------------------------------------------------- Halo
{ const cx = 320, cy = 318, r = 82;
  add({ name: "Halo", font: "Space Grotesk", w: 500, order: CAT,
    idea: "A single small ring. It counts down to your next event, splits into your running apps, then into five groups for the drawer, and breathes when you talk. Apps circle around it.",
    good: "Compact, symmetrical, and the most distinctive of the ten.", cost: "Apps live in groups, so you learn where each one sits.",
    glance: () => A(cx, cy, r, 0, 360, FAINT, 3) + A(cx, cy, r, -90, -90 + 360 * 0.7, HI, 5) + T(cx, cy + 14, D.time, 42, HI, "middle", 500, F, 'letter-spacing="-1"') +
        T(cx + r + 28, cy - 4, D.ev, 24) + T(cx + r + 28, cy + 24, "in " + D.evIn, 21, MID) + T(cx - r - 28, cy - 4, `${D.temp} ${D.sky}`, 24, HI, "end") + T(cx - r - 28, cy + 24, D.date, 21, MID, "end") +
        [0, 1].map((i) => C(cx - 9 + i * 18, cy + r + 24, 4.5)).join(""),
    running: (s) => { const q = Math.round(s.run), cy = 292; return [0, 1, 2].map((i) => A(cx, cy, r, -150 + i * 120 + 6, -150 + i * 120 + 114, i === q ? HI : FAINT, i === q ? 6 : 3)).join("") + RUN.map((a, i) => { const off = i - s.run; return I(ICON[a], cx + off * 168, cy, mix(off, 74, 38), fall(off)); }).join("") +
        T(cx, cy + r + 44, RUN[q], 30, HI, "middle") + T(cx, cy + r + 72, FACT[RUN[q]], 21, MID, "middle"); },
    drawer: (s) => { const sel = near(s.sel, CAT.length); let n = 0, out = "", g = 0; CATS.forEach(([, apps], c) => { if (sel >= n && sel < n + apps.length) g = c; n += apps.length; });
      const start = CATS.slice(0, g).reduce((a, c) => a + c[1].length, 0), apps = CATS[g][1]; const Y = 250;
      CATS.forEach((_, c) => { out += A(cx, Y, 74, -90 + c * 72 - 31, -90 + c * 72 + 31, c === g ? HI : FAINT, c === g ? 6 : 3); });
      apps.forEach((a, i) => { const on = start + i === sel, [x, y] = pt(cx, Y, 138, -90 + (i * 360) / apps.length); out += I(ICON[a], x, y, on ? 60 : 36, on ? HI : 0.5); });
      return out + T(cx, Y + 9, CATS[g][0], 27, HI, "middle") + T(cx, 446, CAT[sel], 34, HI, "middle"); },
    app: (s) => { const a = appOf(s), x = 130, y = 372; return A(x, y, 66, 0, 360, FAINT, 3) + (a.p ? A(x, y, 66, -90, -90 + 360 * a.p, HI, 5) : "") + I(a.ic, x, y, 66) + T(224, y - 2, a.big, fit(a.big, 54, 370), HI, "start", 500) + T(224, y + 34, a.mid, 24) + T(224, y + 62, a.sm, 20, MID); },
    menu: (s) => { const q = Math.round(s.menu), cy = 292; return MENU.map((m, i) => A(cx, cy, r, -135 + i * 90 + 7, -135 + i * 90 + 83, i === q ? HI : FAINT, i === q ? 6 : 3)).join("") + I(MENU[q][1], cx, cy, 56) + T(cx, cy + r + 44, MENU[q][0], 30, HI, "middle") + T(cx, cy + r + 72, s.app, 20, MID, "middle"); },
    listen: (s) => { let o = ""; for (let i = 0; i < 40; i++) { const e = 34 + 22 * level(i, s.t), [x0, y0] = pt(cx, 268, 32, i * 9), [x1, y1] = pt(cx, 268, e, i * 9); o += L(x0, y0, x1, y1, HI, 3); } return o + down(cx, 376, D.heard, 34, 520, HI, "middle"); },
    answer: () => A(cx, 268, 26, 0, 360, HI, 4) + down(cx, 346, D.ans, 34, 380, HI, "middle") + T(cx, 440, D.heard, 20, MID, "middle"),
    note: () => A(100, 372, 44, 0, 360, HI, 4) + T(100, 385, D.who[0], 38, HI, "middle") + T(170, 350, D.who, 24, MID) + down(170, 386, D.msg, 29, 430),
  }); }

// 3 ---------------------------------------------------------------------- Arc
{ const cx = 320, R = 620, top = 326, cy = top + R; const at = (deg, d = 0) => pt(cx, cy, R + d, -90 + deg);
  const arc = (o = LOW) => A(cx, cy, R, -90 - 27, -90 + 27, o, 2);
  const under = (big, size, sub) => T(cx, 412, big, fit(big, size, 480), HI, "middle") + (sub ? T(cx, 446, sub, 22, MID, "middle", 400) : "");
  add({ name: "Arc", font: "Montserrat", w: 300, order: AZ,
    idea: "The top edge of a huge dial you never see all of. The next hour slides along it towards you. Turn the ring and the dial turns: running apps, all apps, menu choices. Whatever is at the top is chosen.",
    good: "Matches the ring exactly: you turn, it turns.", cost: "The drawer shows seven apps at a time.",
    glance: () => { let o = arc(); for (let m = -20; m <= 30; m += 5) { const d = m * 0.86, [x0, y0] = at(d, m % 10 ? -8 : -13), [x1, y1] = at(d, 0); if (Math.abs(d) < 26) o += L(x0, y0, x1, y1, MID, 2); } const [ex, ey] = at(18 * 0.86, 0), [nx, ny] = at(0, 0);
      return o + C(ex, ey, 9) + T(ex, ey - 24, D.ev, 24, HI, "middle", 400) + `<path d="M${nx - 9} ${ny - 20}h18l-9 14z" fill="currentColor"/>` + T(cx, 414, D.time, 74, HI, "middle", 300, F, 'letter-spacing="-2"') + T(cx, 450, `${D.date} · ${D.temp} ${D.sky}`, 21, MID, "middle", 400); },
    running: (s) => { const q = Math.round(s.run); return arc() + RUN.map((a, i) => { const [x, y] = at((i - s.run) * 11.5, 24 + mix(i - s.run, 72, 40) / 2); return I(ICON[a], x, y, mix(i - s.run, 72, 40), fall(i - s.run)); }).join("") + under(RUN[q], 42, FACT[RUN[q]]); },
    drawer: (s) => arc() + around(AZ.length, s.sel, 3.5).map(({ i, k }) => { const z = mix(k, 78, 38), [x, y] = at(shift(k, 9, 7.1), 22 + z / 2); return I(ICON[AZ[i]], x, y, z, fall(k)); }).join("") + under(AZ[near(s.sel, AZ.length)], 44, ""),
    app: (s) => { const a = appOf(s); return arc() + (a.p ? A(cx, cy, R, -117, -117 + 54 * a.p, HI, 5) : "") + I(a.ic, cx, 268, 84) + under(a.big, Math.min(60, fit(a.big, 60, 340)), a.mid + (a.sm ? " · " + a.sm : "")); },
    menu: (s) => arc() + MENU.map(([, ic], i) => { const z = mix(i - s.menu, 60, 36), [x, y] = at((i - s.menu) * 8, 24 + z / 2); return I(ic, x, y, z, fall(i - s.menu)); }).join("") + under(MENU[Math.round(s.menu)][0], 42, s.app),
    listen: (s) => { let o = ""; for (let i = -28; i <= 28; i++) { const e = Math.exp(-((i / 13) ** 2)) * 46 * level(i + 30, s.t) + 2, [x0, y0] = at(i * 0.92, 0), [x1, y1] = at(i * 0.92, e); o += L(x0, y0, x1, y1, HI, 3); } return o + down(cx, 396, D.heard, 32, 500, HI, "middle", 1.24, 400); },
    answer: () => arc() + down(cx, 384, D.ans, 32, 360, HI, "middle", 1.24, 400) + T(cx, 456, D.heard, 19, MID, "middle", 400),
    note: () => arc() + C(cx, top, 9) + T(cx, top - 24, D.who, 26, HI, "middle", 400) + down(cx, 386, D.msg, 25, 360, HI, "middle", 1.24, 400),
  }); }

// 4 -------------------------------------------------------------------- Words
{ const x = 48; const rich = (parts, size, y) => { let cxx = x, ln = 0; const out = []; for (const [t, o] of parts) for (const w of t.split(" ")) { const wd = width(w + " ", size, F, W0); if (cxx + wd > 600) { cxx = x; ln++; } out.push([cxx, ln, w, o]); cxx += wd; } return out.map(([X, l, w, o]) => T(X, y - (ln - l) * size * 1.2, w, size, o)).join(""); };
  const list = (names, sel, facts, big, small, wrapIt, y0 = 330, reach = 2.4) => (wrapIt ? around(names.length, sel, reach) : line(names.length, sel)).map(({ i, k }) => { const z = mix(k, big, small), y = y0 + shift(k, big * 1.02, small * 1.42); return T(x, y, names[i], z, fall(k, 0.5, 0.09)) + (facts && Math.abs(k) < 0.5 ? T(x + width(names[i], z, F, W0) + 18, y, facts[i], 23, MID) : ""); }).join("");
  add({ name: "Words", font: "Geist", w: 600, order: AZ,
    idea: "No icons, no shapes, only type. The glance is a sentence you can read in one breath. Brightness does the work that boxes used to do. Apps are a list of names you turn through.",
    good: "Fastest to read, and the cheapest to send over Bluetooth.", cost: "No pictures: you find apps by name.",
    glance: () => rich([[D.time + ".", HI], [D.ev, HI], ["in 18 minutes.", HI], ["24° and clear,", 0.5], ["two messages.", 0.5]], 42, 432),
    running: (s) => list(RUN, s.run, RUN.map((a) => FACT[a]), 56, 36, false),
    drawer: (s) => list(AZ, s.sel, null, 62, 36, true),
    app: (s) => s.app === "Navigate" ? rich([["Left in 200 m", HI], ["onto Park Street.", HI], ["Eight minutes.", 0.5]], 46, 432) : rich([[appOf(s).big + ".", HI], [appOf(s).mid + ".", 0.5]], 46, 432),
    menu: (s) => list(MENU.map((m) => m[0]), s.menu, null, 50, 34, false, 294),
    listen: (s) => up(x, 420, D.heard, 46, 540, HI, "start", 1.16) + ((s.t * 1.6) % 1 < 0.6 ? `<rect x="${x}" y="446" width="36" height="7" fill="currentColor"/>` : ""),
    answer: () => rich([["No.", HI], ["Dry until Thursday,", HI], ["18° by nine.", 0.5]], 46, 432),
    note: () => T(x, 316, D.who, 32, 0.45) + up(x, 432, D.msg, 38, 540, HI, "start", 1.18),
  }); }

// 5 --------------------------------------------------------------------- Dots
{ const x0 = 56, big = (t, x, y, z, o = HI, a = "start") => T(x, y, t, z, o, a, 900, "Doto");
  const LEFT = ["00010000", "00110000", "01111111", "11111111", "01111111", "00110001", "00010001", "00000001"];
  const glyph = (rows, x, y, p) => rows.map((r, j) => [...r].map((c, i) => (c === "1" ? C(x + i * p, y + j * p, p * 0.36) : "")).join("")).join("");
  add({ name: "Dots", font: "Geist Mono", w: 500, order: CAT,
    idea: "Everything is made of points of light. The next hour is a row of sixty dots. The drawer is a small map of dots, one for each app, and the ones near you open into icons.",
    good: "Very little light, strong character, sharp at any size.", cost: "You rely on the name more than on the picture.",
    glance: () => { let o = ""; for (let m = 0; m < 60; m++) o += C(x0 + 6 + (m % 30) * 11, 400 + ((m / 30) | 0) * 13, m === 18 ? 6 : 3, m < 18 ? HI : m === 18 ? HI : FAINT); return big(D.time, x0 - 6, 372, 104) + o + T(600, 344, D.temp, 24, HI, "end") + T(600, 372, D.date, 19, MID, "end") + T(600, 406, D.ev, 20, HI, "end") + T(600, 432, D.evIn, 19, MID, "end"); },
    running: (s) => { const q = Math.round(s.run); return RUN.map((a, i) => i === q ? I(ICON[a], x0 + 32 + i * 74, 318, 58) : C(x0 + 32 + i * 74, 318, 7, 0.5)).join("") + big(RUN[q], x0 - 4, 408, 64) + T(x0, 442, FACT[RUN[q]], 21, MID); },
    drawer: (s) => { const sel = near(s.sel, CAT.length); let o = "", n = 0; CATS.forEach(([c, apps], r) => { const on = sel >= n && sel < n + apps.length, y = 168 + r * 44; apps.forEach((a, i) => { const x = 210 + i * 66, me = n + i === sel; o += me ? I(ICON[a], x, y, 48) : on ? I(ICON[a], x, y, 28, 0.55) : C(x, y, 5, 0.4); }); o += T(x0, y + 7, c, 20, on ? HI : LOW); n += apps.length; }); return o + big(CAT[sel], x0 - 4, 442, 64); },
    app: (s) => { const a = appOf(s), nav = s.app === "Navigate", z = nav ? 100 : fit(a.big, 72, 420, 900, "Doto"); return (nav ? glyph(LEFT, x0 + 6, 316, 12) : I(a.ic, x0 + 40, 358, 80)) + big(nav ? "200m" : a.big, x0 + 120, 388, z) + T(x0, 442, a.mid, 22) + T(600, 442, a.sm, 21, MID, "end"); },
    menu: (s) => { const q = Math.round(s.menu); return MENU.map((m, i) => C(x0 + 8 + i * 26, 334, i === q ? 8 : 5, i === q ? HI : 0.4)).join("") + big(MENU[q][0], x0 - 4, 408, 64) + T(x0, 442, s.app, 20, MID); },
    listen: (s) => { let o = ""; for (let i = 0; i < 38; i++) { const h = Math.round(5 * Math.exp(-(((i - 19) / 12) ** 2)) * level(i, s.t)); for (let j = -2; j <= 2; j++) o += C(x0 + 8 + i * 14, 300 + j * 13, 4, Math.abs(j) <= h / 2 ? HI : 0.24); } return o + down(x0, 386, D.heard, 29, 540); },
    answer: () => big("No", x0 - 4, 352, 84) + down(x0, 396, "Dry until Thursday, 18° by nine.", 27, 540),
    note: () => big(D.who, x0 - 4, 356, 72) + down(x0, 396, D.msg, 25, 545),
  }); }

// 6 -------------------------------------------------------------------- Depth
{ const cx = 320; const rec = (k) => { const q = Math.pow(0.74, Math.max(k, -0.6)); return { z: q, y: 168 + 246 * q, o: k < 0 ? Math.max(0, 1 + k * 1.7) : Math.max(0.36, Math.pow(0.7, k)) * (k > 3 ? Math.max(0, 4 - k) : 1) }; };
  const row = (n, k, big, ic) => { const { z, y, o } = rec(k), w = width(n, big, F, W0), iz = 58, tot = ic ? w + iz + 16 : w; return `<g transform="translate(${cx} ${y.toFixed(1)}) scale(${z.toFixed(3)})" opacity="${o.toFixed(2)}">` + (ic ? I(ic, -tot / 2 + iz / 2, -big * 0.35, iz) : "") + T(ic ? -tot / 2 + iz + 16 : 0, 0, n, big, HI, ic ? "start" : "middle") + "</g>"; };
  add({ name: "Depth", font: "Roboto", w: 300, order: AZ,
    idea: "Uses the one thing glasses have and phones do not: real distance. The current thing is near and bright, what comes next recedes behind it. Turning the ring walks forward through your apps.",
    good: "Feels like it belongs in the world. The glasses can already place text at different depths.", cost: "Far rows are small. Needs checking on real glasses.",
    glance: () => T(cx, 284, `${D.temp} ${D.sky}`, 22, LOW, "middle", 400) + T(cx, 326, `${D.ev} in ${D.evIn}`, 31, MID, "middle") + T(cx, 420, D.time, 100, HI, "middle", 300, F, 'letter-spacing="-2"') + T(cx, 456, D.date, 21, MID, "middle", 400),
    running: (s) => line(3, s.run).map(({ i, k }) => [i, k < -0.02 ? k + 3 * (k < -0.98 ? 1 : 0) : k]).sort((a, b) => b[1] - a[1]).map(([i, k]) => row(RUN[i], k, 54, ICON[RUN[i]])).join("") + T(cx, 454, FACT[RUN[Math.round(s.run)]], 23, MID, "middle", 400),
    drawer: (s) => { const n = AZ.length; return AZ.map((a, i) => ({ a, k: (((i - s.sel + 0.6) % n) + n) % n - 0.6 })).filter((e) => e.k < 4).sort((p, q) => q.k - p.k).map((e) => row(e.a, e.k, 58, ICON[e.a])).join(""); },
    app: (s) => { const a = appOf(s); return T(cx, 318, a.mid, 30, MID, "middle") + (() => { const z = fit(a.big, 80, 400), w = width(a.big, z, F, 300), l = cx - (w + 106) / 2; return I(a.ic, l + 43, 386, 86) + T(l + 106, 412, a.big, z, HI, "start", 300); })() + T(cx, 454, a.sm, 21, MID, "middle", 400); },
    menu: (s) => line(4, s.menu).map(({ i, k }) => [i, k < -0.98 ? k + 4 : k]).sort((a, b) => b[1] - a[1]).map(([i, k]) => row(MENU[i][0], k, 54)).join(""),
    listen: (s) => { let o = ""; for (let i = -14; i <= 14; i++) { const e = 3 + 22 * Math.exp(-((i / 7) ** 2)) * level(i + 20, s.t); o += L(cx + i * 11, 290 - e, cx + i * 11, 290 + e, 1 - Math.abs(i) / 20, 3); } return o + down(cx, 376, D.heard, 40, 540, HI, "middle", 1.18); },
    answer: () => T(cx, 330, D.heard, 24, MID, "middle", 400) + up(cx, 436, D.ans, 40, 420, HI, "middle", 1.2),
    note: () => T(cx, 346, D.who, 28, MID, "middle", 400) + up(cx, 446, D.msg, 36, 480, HI, "middle", 1.2),
  }); }

// 7 ----------------------------------------------------------------- One Line
{ const y = 440, x0 = 40, x1 = 600; const flow = (names, sel, reach, icons) => { const z = 29, sm = 22, g = 26, r = Math.round(sel), n = names.length; const it = (reach ? around(n, sel, reach) : line(n, sel)).sort((a, b) => a.k - b.k); const wOf = (i, k) => { const c = Math.max(0, 1 - Math.abs(k)); return width(names[i], mix(k, z, sm), F, W0) + (icons ? 38 * c : 0); };
    const c0 = it.reduce((a, b) => (Math.abs(a.k) < Math.abs(b.k) ? a : b)), pos = new Map(); const idx = it.indexOf(c0); let L0 = 320 - wOf(c0.i, c0.k) / 2 + c0.k * 60; pos.set(c0, L0); let xx = L0; for (let j = idx - 1; j >= 0; j--) { xx -= wOf(it[j].i, it[j].k) + g; pos.set(it[j], xx); } xx = L0 + wOf(c0.i, c0.k) + g; for (let j = idx + 1; j < it.length; j++) { pos.set(it[j], xx); xx += wOf(it[j].i, it[j].k) + g; }
    return `<g mask="url(#edge)">` + it.map((e) => { const c = Math.max(0, 1 - Math.abs(e.k)), X = pos.get(e); return (icons && c > 0.6 ? I(icons[e.i], X + 15, y - 10, 30, (c - 0.6) / 0.4) : "") + T(X + (icons ? 38 * c : 0), y, names[e.i], mix(e.k, z, sm), fall(e.k)); }).join("") + "</g>"; };
  const still = (names, sel, icons, facts) => { let X = x0; return names.map((n, i) => { const k = i - sel, c = Math.max(0, 1 - Math.abs(k)), z = mix(k, 31, 24), o = fall(k), w = width(n, z, F, W0), at = X;
    if (!icons) { X += w + 34; return T(at, y, n, z, o); }
    const open = Math.max(0, c * 2 - 1), fw = width(facts[i], 23, F, W0); X += 30 + 34 + open * (w + 14 + fw + 14); return I(icons[i], at + 15, y - 10, 32, o) + T(at + 42, y, n, z, open) + T(at + 42 + w + 14, y, facts[i], 23, MID * open); }).join(""); };
  add({ name: "One Line", font: "Geist", w: 500, order: AZ,
    idea: "The whole system fits in one line of text at the bottom edge. It never grows into a panel. Switching, opening, menus and voice all happen inside that line.",
    good: "Covers the least of your view.", cost: "The least visual, and long answers need two lines.",
    glance: () => T(x0, y, D.time, 33, HI, "start", 600) + I("calendar", 170, y - 10, 26) + T(192, y, `${D.ev} ${D.evIn}`, 24) + T(516, y, D.temp, 24, MID, "end") + I("bell", 562, y - 9, 25) + T(x1, y, D.notes, 24, HI, "end"),
    running: (s) => still(RUN, s.run, RUN.map((a) => ICON[a]), RUN.map((a) => FACT[a])),
    drawer: (s) => flow(AZ, s.sel, 4, AZ.map((a) => ICON[a])),
    app: (s) => { const a = appOf(s); return I(a.ic, x0 + 17, y - 11, 36) + T(x0 + 48, y, a.big, 33, HI, "start", 600) + T(x0 + 48 + width(a.big, 33, F, 600) + 22, y, a.mid, 24) + T(x1, y, a.sm, 24, MID, "end"); },
    menu: (s) => still(MENU.map((m) => m[0]), s.menu),
    listen: (s) => { let o = ""; for (let i = 0; i < 6; i++) { const e = 3 + 11 * level(i, s.t); o += L(x0 + 3 + i * 7, y - 9 - e, x0 + 3 + i * 7, y - 9 + e, HI, 4); } return o + T(x0 + 60, y, D.heard, 29); },
    answer: () => T(x0, y, D.ans, fit(D.ans, 31, 560)),
    note: () => T(x0, y - 38, D.who, 24, MID) + T(x0, y, D.msg, fit(D.msg, 29, 560)),
  }); }

// 8 ---------------------------------------------------------------- Honeycomb
{ const disc = (n, x, y, r, on, o = 0.5) => (on ? C(x, y, r) + I(n, x, y, r * 1.08, 1, "#000") : I(n, x, y, r * 1.02, o));
  const cells = CAT.map((a, i) => { const rows = [7, 7, 7, 7], r = (i / 7) | 0, c = r % 2 ? 6 - (i % 7) : i % 7; return [104 + c * 66 + (r % 2 ? 33 : 0), 150 + r * 60]; });
  add({ name: "Honeycomb", font: "Inter", w: 400, order: CAT,
    idea: "All your apps at once, packed like a honeycomb. The chosen one fills with light and its neighbours make room. The path snakes, so turning the ring always moves to the app next door.",
    good: "The only one where you see every app at the same time.", cost: "The brightest drawer, and it covers the middle of your view while open.",
    glance: () => { const y = 372; return T(44, y + 24, D.time, 70, HI, "start", 300, F, 'letter-spacing="-2"') + T(48, y + 58, D.date, 20, MID) + disc("calendar", 312, y, 30, true) + T(356, y - 2, D.ev, 23) + T(356, y + 24, D.evIn, 20, MID) + disc("cloud-sun", 312 + 30, y + 60, 24, false, 0.8) + T(374, y + 67, D.temp, 21, MID) + disc("bell", 460, y + 60, 24, false, 0.8) + T(484, y + 67, D.notes, 21, MID); },
    running: (s) => { const q = Math.round(s.run); return RUN.map((a, i) => { const off = i - s.run, x = 320 + shift(off, 104, 80); return i === q ? disc(ICON[a], x, 340, mix(off, 48, 30), true) : disc(ICON[a], x, 340, 34, false, fall(off)); }).join("") + T(320, 424, RUN[q], 30, HI, "middle") + T(320, 452, FACT[RUN[q]], 21, MID, "middle"); },
    drawer: (s) => { const sel = near(s.sel, CAT.length), [sx, sy] = cells[sel]; return CAT.map((a, i) => { let [x, y] = cells[i]; if (i === sel) return ""; const dx = x - sx, dy = y - sy, d = Math.hypot(dx, dy), push = Math.max(0, 1 - d / 190) * 15; return disc(ICON[a], x + (dx / d) * push, y + (dy / d) * push, d < 90 ? 31 : 27, false, d < 90 ? 0.8 : 0.5); }).join("") + disc(ICON[CAT[sel]], sx, sy, 40, true) + T(320, 436, CAT[sel], 34, HI, "middle"); },
    app: (s) => { const a = appOf(s); return disc(a.ic, 98, 384, 52, true) + T(172, 382, a.big, fit(a.big, 56, 420), HI, "start", 300) + T(172, 416, a.mid, 24) + T(172, 444, a.sm, 20, MID); },
    menu: (s) => { const q = Math.round(s.menu); return MENU.map(([, ic], i) => disc(ic, 194 + i * 84, 350, i === q ? 40 : 30, i === q)).join("") + T(320, 428, MENU[q][0], 30, HI, "middle"); },
    listen: (s) => C(320, 286, 20 + 12 * level(3, s.t)) + down(320, 378, D.heard, 34, 520, HI, "middle"),
    answer: () => C(70, 352, 13) + down(104, 363, D.ans, 34, 420) + T(104, 440, D.heard, 20, MID),
    note: () => C(92, 372, 42) + T(92, 385, D.who[0], 38, HI, "middle", 400, F, 'style="fill:#000"') + T(158, 348, D.who, 24, MID) + down(158, 384, D.msg, 29, 440),
  }); }

// 9 ------------------------------------------------------------------ Shelves
{ const lx = 48, ix = 210; const table = (rows, sel, y0 = 312, h = 46) => rows.map(([ic, a, b], i) => { const o = sel === undefined ? HI : fall(i - sel, 0.55, 0); return I(ic, lx + 15, y0 + i * h - 9, 30, o) + T(lx + 52, y0 + i * h, a, 26, o) + T(592, y0 + i * h, b, 23, sel === undefined ? MID : Math.max(0.4, o * MID), "end"); }).join("");
  add({ name: "Shelves", font: "Inter", w: 400, order: CAT,
    idea: "The informative one. The glance is a short table of what is live right now, including your running apps. The drawer is five shelves: turn to a shelf, tap, turn to the app.",
    good: "Any app in about eight moves at most. The most information at a glance.", cost: "Also the most text, so it is the least quiet.",
    glance: () => T(lx - 2, 292, D.time, 60, HI, "start", 300, F, 'letter-spacing="-2"') + T(592, 266, D.date, 21, MID, "end") + T(592, 292, `${D.temp} ${D.sky}`, 21, MID, "end") + table([["calendar", D.ev, D.evIn], ["map", FACT.Navigate, "8 min"], ["bell", "Priya, Bank", "2 new"]], undefined, 348, 44),
    running: (s) => table(RUN.map((a) => [ICON[a], a, FACT[a]]), s.run, 348, 44),
    drawer: (s) => { const sel = near(s.sel, CAT.length); let n = 0, o = "", nm = ""; CATS.forEach(([c, apps], r) => { const on = sel >= n && sel < n + apps.length, y = 176 + r * 58; o += T(lx, y + 9, c, 25, on ? HI : LOW); apps.forEach((a, i) => { const me = n + i === sel; if (me) nm = a; o += I(ICON[a], ix + i * 70, y, me ? 50 : 32, me ? HI : on ? 0.66 : 0.4); }); n += apps.length; }); return o + T(lx, 122, nm, 40, HI, "start", 300); },
    app: (s) => { const a = appOf(s); return I(a.ic, lx + 40, 372, 80) + T(lx + 104, 372, a.big, fit(a.big, 54, 420), HI, "start", 300) + T(lx + 104, 406, a.mid, 24) + T(592, 406, a.sm, 23, MID, "end") + L(lx, 436, 592, 436, FAINT, 3) + (a.p ? L(lx, 436, lx + 544 * a.p, 436, HI, 4) : ""); },
    menu: (s) => MENU.map(([m, ic], i) => { const o = fall(i - s.menu, 0.55, 0); return I(ic, lx + 15, 299 + i * 46, 30, o) + T(lx + 52, 308 + i * 46, m, 26, o); }).join(""),
    listen: (s) => { let o = ""; for (let i = 0; i < 5; i++) { const e = 4 + 14 * level(i, s.t); o += L(lx + 4 + i * 9, 330 - e, lx + 4 + i * 9, 330 + e, HI, 5); } return o + T(lx + 64, 339, "Listening", 23, MID) + down(lx, 396, D.heard, 34, 540); },
    answer: () => T(lx, 336, D.heard, 21, MID) + down(lx, 378, "No umbrella needed.", 36, 540) + table([["cloud-sun", "Dry until Thursday", "18° by nine"]], undefined, 430),
    note: () => I("message-circle", lx + 17, 340, 34) + T(lx + 52, 349, D.who, 25) + T(592, 349, "now", 21, MID, "end") + down(lx, 394, D.msg, 30, 460),
  }); }

// 10 -------------------------------------------------------------------- Rail
{ const rx = 584, tx = 540; const rail = (names, icons, sel, facts, o) => { const wr = names.length > 6; return (wr ? around(names.length, sel, 3.6) : line(names.length, sel)).map(({ i, k }) => { const z = mix(k, 60, 32), y = 240 + shift(k, 62, 47); return I(icons[i], rx, y, z, fall(k) * (Math.abs(k) > 3 ? 4 - Math.abs(k) : 1)); }).join("") + T(tx, facts ? 236 : 251, names[near(sel, names.length)], 34, HI, "end") + (facts ? T(tx, 266, facts[near(sel, names.length)], 22, MID, "end") : ""); };
  const bar = (a, b) => L(604, 44, 604, 436, FAINT, 3) + L(604, a, 604, b, HI, 5);
  add({ name: "Rail", font: "Geist", w: 500, order: AZ,
    idea: "Everything hangs from the right edge, so the middle of your view is never touched. Icons run down the side, and the chosen one slides its name out towards you.",
    good: "The drawer can stay open while you walk or talk to someone.", cost: "You look to one side, and it is not centred.",
    glance: () => bar(150, 262) + T(584, 196, D.time, 62, HI, "end", 500, F, 'letter-spacing="-2"') + T(584, 230, D.ev, 25, HI, "end") + T(584, 260, "in " + D.evIn, 22, MID, "end") + T(584, 304, `${D.temp} ${D.sky}`, 21, MID, "end") + T(584, 332, D.date, 21, MID, "end"),
    running: (s) => rail(RUN, RUN.map((a) => ICON[a]), s.run, RUN.map((a) => FACT[a])),
    drawer: (s) => rail(AZ, AZ.map((a) => ICON[a]), s.sel),
    app: (s) => { const a = appOf(s); return bar(436 - 392 * a.p, 436) + I(a.ic, 546, 180, 74) + T(584, 270, a.big, fit(a.big, 56, 360), HI, "end") + T(584, 306, a.mid, 24, HI, "end") + T(584, 336, a.sm, 21, MID, "end"); },
    menu: (s) => rail(MENU.map((m) => m[0]), MENU.map((m) => m[1]), s.menu),
    listen: (s) => { let o = ""; for (let i = 0; i < 40; i++) { const e = 3 + 30 * Math.exp(-(((i - 19.5) / 10) ** 2)) * level(i, s.t); o += L(604 - e, 44 + i * 10, 604, 44 + i * 10, HI, 3); } return o + down(552, 216, D.heard, 34, 330, HI, "end"); },
    answer: () => bar(180, 300) + down(584, 206, D.ans, 32, 330, HI, "end") + T(584, 332, D.heard, 19, MID, "end"),
    note: () => bar(170, 300) + T(584, 192, D.who, 24, MID, "end") + down(584, 228, D.msg, 29, 340, HI, "end"),
  }); }
