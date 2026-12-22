// Ten home interfaces for Faceclaw see-through smart glasses (640x480, monochrome green).
// Built from scratch around ten genuinely distinct spatial architectures.

// Shared local helpers (scoped to this set block)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mod = (v, n) => ((v % n) + n) % n;
const wrapF = (t, size, max, w = W0, f = F) => {
  const out = [""];
  for (const word of String(t).split(" ")) {
    const n = out[out.length - 1] ? out[out.length - 1] + " " + word : word;
    if (width(n, size, f, w) > max && out[out.length - 1]) out.push(word);
    else out[out.length - 1] = n;
  }
  return out;
};
const downF = (x, y, t, size, max, o = HI, a = "start", lh = 1.24, w = W0, f = F) =>
  wrapF(t, size, max, w, f).map((l, i) => T(x, y + i * size * lh, l, size, o, a, w, f)).join("");
const upF = (x, y, t, size, max, o = HI, a = "start", lh = 1.24, w = W0, f = F) => {
  const ls = wrapF(t, size, max, w, f);
  return ls.map((l, i) => T(x, y - (ls.length - 1 - i) * size * lh, l, size, o, a, w, f)).join("");
};
const fitMin = (t, size, max, minSize = 19, w = W0, f = F) => Math.max(minSize, fit(t, size, max, w, f));
const pad2 = (n) => String(n).padStart(2, "0");
const catOf = (appName) => {
  for (let ci = 0; ci < CATS.length; ci++) {
    const idx = CATS[ci][1].indexOf(appName);
    if (idx !== -1) return { ci, name: CATS[ci][0], idx, len: CATS[ci][1].length };
  }
  return { ci: 0, name: CATS[0][0], idx: 0, len: CATS[0][1].length };
};
const ringC = (cx, cy, r, o = HI, w = 2) =>
  `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="${w}" opacity="${o.toFixed(2)}"/>`;
const poly = (pts, o = HI, w = 2.5) =>
  `<polyline points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o.toFixed(2)}"/>`;

// ============================================================================
// 1. OCULUS — Open Peripheral Halo & Radial Ring Dial
// ============================================================================
(() => {
  const CX = 320, CY = 240, R = 196;
  const haloBase = () =>
    A(CX, CY, R, -152, -28, 0.28, 1.5) +
    A(CX, CY, R, 28, 152, 0.28, 1.5);

  add({
    name: "Oculus",
    font: "Space Grotesk",
    w: 500,
    order: AZ,
    idea: "Mirrors the ring on your finger as a wide, open luminous halo around your gaze. At rest the central 360px circle is completely dark so you look through the interface; scrolling turns a 28-tick orbital dial smoothly around the rim.",
    good: "Mapping a 1D ring gesture onto a physical circular dial while keeping the center of vision wide open at rest.",
    cost: "Large curved perimeter feels bolder than a minimal edge strip and leaves less room for long multi-line lists.",

    glance: () => {
      const notes = D.notes ? C(494, 340, 4, HI) + T(508, 347, D.notes, 20, MID, "start", 500) : "";
      return (
        A(CX, CY, R, -162, -130, 0.44, 2) +
        A(CX, CY, R, -50, -18, 0.44, 2) +
        A(CX, CY, R, 18, 52, 0.44, 2) +
        A(CX, CY, R, 128, 162, 0.44, 2) +
        T(CX, 78, D.time, 58, HI, "middle", 700) +
        T(180, 62, D.date, 20, MID, "end", 500) +
        T(460, 62, `${D.temp} ${D.sky}`, 20, MID, "start", 500) +
        T(CX, 412, D.ev, 26, HI, "middle", 500) +
        T(CX, 442, `${D.evAt} · ${D.evIn}`, 20, MID, "middle", 500) +
        notes
      );
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      const spans = [[-144, -36], [-24, 84], [96, 204]];
      let out = "";
      RUN.forEach((name, i) => {
        const active = clamp(1 - Math.abs(i - s.run), 0, 1);
        const [a0, a1] = spans[i];
        out += A(CX, CY, R, a0, a1, 0.44 + (HI - 0.44) * active, 2 + 3.5 * active);
        const midA = (a0 + a1) / 2;
        const [ix, iy] = pt(CX, CY, R - 28, midA);
        out += I(ICON[name], ix, iy, 22 + 8 * active, 0.48 + (HI - 0.48) * active);
      });
      const sz = fitMin(cur, 44, 300, 24, 700);
      out +=
        I(ICON[cur], CX, 180, 44, HI) +
        T(CX, 246, cur, sz, HI, "middle", 700) +
        T(CX, 286, FACT[cur], 24, MID, "middle", 500) +
        T(CX, 326, `${idx + 1} / ${RUN.length}`, 20, MID, "middle", 500);
      return out;
    },

    drawer: (s) => {
      const n = AZ.length;
      const curIdx = near(s.sel, n);
      const stepDeg = 360 / n;
      let out = "";
      // 28 radial ticks around R=196 rotating smoothly so active tick locks at 12 o'clock (-90°)
      for (let i = 0; i < n; i++) {
        const k = ((((i - s.sel + n / 2) % n) + n) % n) - n / 2;
        const deg = -90 + k * stepDeg;
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const rIn = R - (focus > 0.1 ? 10 + 6 * focus : 6);
        const rOut = R + (focus > 0.1 ? 8 * focus : 3);
        const [x0, y0] = pt(CX, CY, rIn, deg);
        const [x1, y1] = pt(CX, CY, rOut, deg);
        out += L(x0, y0, x1, y1, 0.34 + 0.66 * focus, 1.5 + 2.5 * focus);
        if (Math.abs(k) > 0.55 && Math.abs(k) <= 3.3) {
          const [ix, iy] = pt(CX, CY, R - 28, deg);
          const op = clamp(0.72 - Math.abs(k) * 0.14, 0.28, 0.62);
          out += I(ICON[AZ[i]], ix, iy, 22, op);
        }
      }
      out += C(CX, CY - R - 14, 3.5, HI);

      // Active icon poised cleanly at y=122, vertical 3-item glide below (y=194, 250, 306) — zero overlap even mid-scroll!
      const curName = AZ[curIdx];
      const fracOff = Math.abs(s.sel - Math.round(s.sel));
      out += I(ICON[curName], CX, 122, 40, clamp(1 - fracOff * 1.4, 0.35, 1));
      for (const { i, k } of around(n, s.sel, 1.35)) {
        const name = AZ[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const y = 250 + k * 56;
        const sz = fitMin(name, mix(k, 44, 22), mix(k, 316, 240), 19, focus > 0.5 ? 700 : 500);
        const op = focus > 0.01 ? 0.48 + 0.52 * focus : clamp((1.35 - Math.abs(k)) * 1.35, 0, 0.48);
        out += T(CX, y, name, sz, op, "middle", focus > 0.5 ? 700 : 500);
      }
      out += T(CX, 386, `${pad2(curIdx + 1)} / ${n}`, 20, MID, "middle", 500);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const sweep = Math.max(4, a.p * 280);
      const bigSz = fitMin(a.big, 54, 310, 26, 700);
      return (
        A(CX, CY, R, -140, 140, 0.28, 2) +
        (a.p > 0 ? A(CX, CY, R, -140, -140 + sweep, HI, 4) : "") +
        I(a.ic, CX, 152, 46, HI) +
        T(CX, 232, a.big, bigSz, HI, "middle", 700) +
        downF(CX, 276, a.mid, 24, 300, MID, "middle", 1.25, 500) +
        (a.sm ? T(CX, 388, a.sm, 22, MID, "middle", 500) : "")
      );
    },

    menu: (s) => {
      const q = [
        { a0: -130, a1: -50, lx: CX, ly: 118, iy: 80 },
        { a0: -40, a1: 40, lx: 458, ly: 268, iy: 224 },
        { a0: 50, a1: 130, lx: CX, ly: 392, iy: 356 },
        { a0: 140, a1: 220, lx: 182, ly: 268, iy: 224 },
      ];
      let out = T(CX, 248, s.app, fitMin(s.app, 22, 148, 19, 500), MID, "middle", 500);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const op = 0.46 + (HI - 0.46) * focus;
        out +=
          A(CX, CY, R, q[i].a0, q[i].a1, op, 2 + 3.5 * focus) +
          I(ic, q[i].lx, q[i].iy, 26 + 8 * focus, op) +
          T(q[i].lx, q[i].ly, label, 20 + 4 * focus, op, "middle", focus > 0.5 ? 700 : 500);
      });
      return out;
    },

    listen: (s) => {
      let out = "";
      for (let i = 0; i < 32; i++) {
        const deg = -90 + (i * 360) / 32;
        const amp = 6 + 24 * level(i, s.t);
        const [x0, y0] = pt(CX, CY, R - 4, deg);
        const [x1, y1] = pt(CX, CY, R + amp, deg);
        out += L(x0, y0, x1, y1, 0.4 + 0.6 * level(i, s.t), 2.5);
      }
      out +=
        T(CX, 178, "Listening", 20, MID, "middle", 500) +
        downF(CX, 232, D.heard, 28, 300, HI, "middle", 1.3, 500);
      return out;
    },

    answer: () =>
      haloBase() +
      downF(CX, 148, D.heard, 20, 290, MID, "middle", 1.25, 500) +
      L(CX - 36, 198, CX + 36, 198, MID, 1.5) +
      downF(CX, 240, D.ans, 28, 300, HI, "middle", 1.32, 500),

    note: () =>
      A(CX, CY, R, -135, -45, HI, 3.5) +
      A(CX, CY, R, 45, 135, 0.28, 1.5) +
      I("bell", CX, 128, 28, HI) +
      T(CX, 172, D.who, 22, MID, "middle", 700) +
      downF(CX, 224, D.msg, 28, 300, HI, "middle", 1.32, 500),
  });
})();

// ============================================================================
// 2. VISOR — Upper Brow Canopy (Lower 68% Unobstructed)
// ============================================================================
(() => {
  add({
    name: "Visor",
    font: "Geist",
    w: 500,
    order: CAT,
    idea: "Suspends everything along the upper brow of the lens like an architectural visor, leaving the entire middle and lower field of vision open for faces, streets, and your hands.",
    good: "Staying completely out of eye-level sightlines while keeping glance, navigation, and notifications effortlessly readable.",
    cost: "Looking slightly upward for extended drawer browsing can feel tighter than a full-lens canvas.",

    glance: () => {
      // Generous gap between bell+2 and "24° clear"
      const note = D.notes ? I("bell", 446, 46, 19, MID) + T(464, 53, D.notes, 20, MID, "start", 500) : "";
      return (
        T(36, 86, D.time, 62, HI, "start", 600) +
        T(38, 118, D.date, 21, MID, "start", 400) +
        note +
        T(604, 53, `${D.temp} ${D.sky}`, 21, MID, "end", 400) +
        T(604, 88, D.ev, 25, HI, "end", 500) +
        T(604, 118, `${D.evAt} · ${D.evIn}`, 20, MID, "end", 400) +
        L(36, 138, 604, 138, 0.26, 1.5)
      );
    },

    running: (s) => {
      const xs = [118, 320, 522];
      let out = "";
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const op = 0.48 + (HI - 0.48) * focus;
        const drop = focus * 18;
        const cx = xs[i];
        out +=
          L(cx - 72, 22, cx + 72, 22, op, 2 + 3.5 * focus) +
          I(ICON[name], cx, 64 + drop * 0.5, 28 + 10 * focus, op) +
          T(cx, 110 + drop, name, fitMin(name, 22 + 8 * focus, 180, 19, focus > 0.5 ? 600 : 400), op, "middle", focus > 0.5 ? 600 : 400);
        if (focus > 0.25) {
          out += T(cx, 144 + drop, FACT[name], 21, MID * focus, "middle", 400);
        }
      });
      return out;
    },

    drawer: (s) => {
      const n = CAT.length;
      const curIdx = near(s.sel, n);
      const curCat = catOf(CAT[curIdx]);
      const catXs = [78, 198, 314, 428, 548];
      let out = CATS.map(([cname], ci) => {
        const active = ci === curCat.ci;
        const tw = width(cname, 20, "Geist", active ? 600 : 400);
        return (
          T(catXs[ci], 42, cname, 20, active ? HI : 0.46, "middle", active ? 600 : 400) +
          (active ? L(catXs[ci] - tw / 2, 52, catXs[ci] + tw / 2, 52, HI, 2.5) : "")
        );
      }).join("");

      let ribbon = "";
      for (const { i, k } of around(n, s.sel, 2.5)) {
        const name = CAT[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const x = 320 + shift(k, 236, 186);
        const drop = focus * 14;
        const op = focus > 0.01 ? 0.48 + 0.52 * focus : Math.max(0.26, 0.5 - Math.abs(k) * 0.09);
        const sz = fitMin(name, mix(k, 36, 21), mix(k, 250, 152), 19, focus > 0.5 ? 600 : 400);
        ribbon +=
          I(ICON[name], x, 92 + drop * 0.6, 24 + 16 * focus, op) +
          T(x, 142 + drop, name, sz, op, "middle", focus > 0.5 ? 600 : 400);
      }
      out += `<g mask="url(#edge)">${ribbon}</g>`;
      const dotSpan = (curCat.len - 1) * 18;
      for (let d = 0; d < curCat.len; d++) {
        out += C(320 - dotSpan / 2 + d * 18, 184, d === curCat.idx ? 4 : 2.3, d === curCat.idx ? HI : 0.44);
      }
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const px = 36 + 568 * a.p;
      return (
        L(36, 24, 604, 24, 0.4, 2) +
        (a.p > 0 ? L(36, 24, px, 24, HI, 4.5) : "") +
        I(a.ic, 58, 78, 40, HI) +
        T(92, 96, a.big, fitMin(a.big, 52, 260, 24, 600), HI, "start", 600) +
        T(604, 74, a.mid, fitMin(a.mid, 24, 250, 19, 500), HI, "end", 500) +
        (a.sm ? T(604, 108, a.sm, 21, MID, "end", 400) : "")
      );
    },

    menu: (s) => {
      const xs = [94, 244, 396, 546];
      let out = "";
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const op = 0.48 + (HI - 0.48) * focus;
        const drop = focus * 14;
        out +=
          L(xs[i] - 54, 22, xs[i] + 54, 22, op, 2 + 3 * focus) +
          I(ic, xs[i], 64 + drop * 0.6, 26 + 10 * focus, op) +
          T(xs[i], 112 + drop, label, 20 + 4 * focus, op, "middle", focus > 0.5 ? 600 : 400);
      });
      return out;
    },

    listen: (s) => {
      let out = "";
      for (let i = 0; i < 21; i++) {
        const x = 90 + i * 23;
        const len = 10 + 46 * level(i, s.t);
        out += L(x, 18, x, 18 + len, 0.4 + 0.6 * level(i, s.t), 3);
      }
      out += downF(320, 114, D.heard, 28, 540, HI, "middle", 1.28, 500);
      return out;
    },

    answer: () =>
      L(36, 22, 604, 22, MID, 2) +
      T(36, 56, D.heard, fitMin(D.heard, 20, 568, 19, 400), MID, "start", 400) +
      downF(36, 102, D.ans, 30, 568, HI, "start", 1.3, 500),

    note: () =>
      L(36, 22, 220, 22, HI, 3.5) +
      I("bell", 48, 52, 22, HI) +
      T(70, 60, D.who, 22, MID, "start", 600) +
      downF(36, 102, D.msg, 28, 568, HI, "start", 1.3, 500),
  });
})();

// ============================================================================
// 3. BOOKEND — Twin Peripheral Wings (Clear Face-to-Face Center Corridor)
// ============================================================================
(() => {
  const LX = 198, RX = 442;
  const wingGuides = (lo = 0.28) =>
    L(214, 156, 214, 324, lo, 1.5) + L(426, 156, 426, 324, lo, 1.5);

  add({
    name: "Bookend",
    font: "Inter",
    w: 400,
    order: CAT,
    idea: "Built for talking to people face-to-face. A wide central vertical corridor stays completely dark so light never crosses someone's eyes, while information balances cleanly on twin left and right margins.",
    good: "Social wearability and dual-column hierarchy — categories on the left wing, apps on the right wing.",
    cost: "Narrower horizontal wings require tighter line wrapping for longer answers and messages.",

    glance: () => {
      const evLines = wrapF(D.ev, 24, 174, 400);
      const afterEv = 242 + evLines.length * 29;
      return (
        L(214, 196, 214, 296, 0.42, 1.5) +
        L(426, 196, 426, 296, 0.42, 1.5) +
        T(LX, 240, D.time, 56, HI, "end", 300) +
        T(LX, 276, D.date, 21, MID, "end", 400) +
        T(LX, 306, `${D.temp} ${D.sky}`, 21, MID, "end", 400) +
        T(RX, 210, D.evAt, 21, MID, "start", 400) +
        downF(RX, 242, D.ev, 24, 174, HI, "start", 1.22, 400) +
        T(RX, afterEv + 4, `in ${D.evIn}`, 21, MID, "start", 400) +
        (D.notes ? I("bell", RX + 10, afterEv + 38, 19, MID) + T(RX + 28, afterEv + 45, `${D.notes} notes`, 20, MID, "start", 400) : "")
      );
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      let out = wingGuides(0.28);
      const sy = 186 + s.run * 54;
      out += L(214, sy - 16, 214, sy + 16, HI, 3.5);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const y = 194 + i * 54;
        out += T(LX, y, name, 22 + 5 * focus, 0.48 + (HI - 0.48) * focus, "end", 400);
      });
      out +=
        I(ICON[cur], RX + 18, 192, 36, HI) +
        downF(RX, 244, FACT[cur], 26, 174, HI, "start", 1.25, 400) +
        T(RX, 316, `${idx + 1} of ${RUN.length}`, 20, MID, "start", 400);
      return out;
    },

    drawer: (s) => {
      const n = CAT.length;
      const curIdx = near(s.sel, n);
      const curCat = catOf(CAT[curIdx]);
      let out = L(210, 128, 210, 352, 0.28, 1.5);
      CATS.forEach(([cname], ci) => {
        const active = ci === curCat.ci;
        const y = 152 + ci * 46;
        out += T(194, y, cname, active ? 25 : 21, active ? HI : 0.48, "end", 400);
        if (active) out += L(210, y - 20, 210, y + 6, HI, 3.5);
      });

      // Right wing x=398..618 (220px wide so even Teleprompter/Notifications never crowd)
      out += L(396, 110, 396, 370, 0.28, 1.5);
      out += L(396, 222, 396, 258, HI, 3.5);
      for (const { i, k } of around(n, s.sel, 3.1)) {
        const name = CAT[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const y = 248 + shift(k, 52, 42);
        const op = focus > 0.01 ? 0.48 + 0.52 * focus : Math.max(0.24, 0.5 - Math.abs(k) * 0.08);
        const sz = fitMin(name, mix(k, 26, 20), focus > 0.3 ? 168 : 196, 19, 400);
        if (focus > 0.3) {
          out += I(ICON[name], 422, y - 8, 26, op);
          out += T(444, y, name, sz, op, "start", 400);
        } else {
          out += T(414, y, name, sz, op, "start", 400);
        }
      }
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      return (
        wingGuides(0.28) +
        I(a.ic, LX - 20, 186, 40, HI) +
        T(LX, 252, a.big, fitMin(a.big, 46, 168, 20, 300), HI, "end", 300) +
        (a.sm ? T(LX, 294, a.sm, 22, MID, "end", 400) : "") +
        downF(RX, 218, a.mid, 25, 176, HI, "start", 1.26, 400) +
        L(RX, 306, RX + 152, 306, 0.4, 2) +
        (a.p > 0 ? L(RX, 306, RX + 152 * a.p, 306, HI, 4) : "")
      );
    },

    menu: (s) => {
      const sy = 166 + s.menu * 48;
      let out =
        wingGuides(0.28) +
        I(ICON[s.app] || "eye", LX - 18, 214, 34, MID) +
        T(LX, 264, s.app, fitMin(s.app, 24, 174, 19, 400), MID, "end", 400) +
        L(426, sy - 14, 426, sy + 14, HI, 3.5);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const y = 174 + i * 48;
        const op = 0.48 + (HI - 0.48) * focus;
        out += I(ic, RX + 14, y - 8, 22 + 4 * focus, op) + T(RX + 36, y, label, 21 + 4 * focus, op, "start", 400);
      });
      return out;
    },

    listen: (s) => {
      let out = T(LX, 190, "Listening", 21, MID, "end", 400);
      for (let i = 0; i < 6; i++) {
        const y = 216 + i * 18;
        const len = 18 + 110 * level(i, s.t);
        out += L(LX - len, y, LX, y, 0.42 + 0.58 * level(i, s.t), 3);
      }
      out +=
        L(402, 168, 402, 316, MID, 2) +
        downF(418, 206, D.heard, 26, 196, HI, "start", 1.28, 400);
      return out;
    },

    answer: () =>
      L(214, 168, 214, 312, 0.4, 1.5) +
      downF(LX, 206, D.heard, 20, 174, MID, "end", 1.26, 400) +
      L(402, 168, 402, 312, HI, 2.5) +
      downF(418, 204, D.ans, 25, 196, HI, "start", 1.3, 400),

    note: () =>
      L(214, 184, 214, 296, 0.4, 1.5) +
      I("bell", LX - 14, 210, 26, HI) +
      T(LX, 256, D.who, 26, HI, "end", 400) +
      T(LX, 286, "Now", 20, MID, "end", 400) +
      L(402, 172, 402, 312, HI, 2.5) +
      downF(418, 204, D.msg, 25, 196, HI, "start", 1.3, 400),
  });
})();

// ============================================================================
// 4. PLUMB — Single Left Vertical Spine (Swiss Railway Timetable)
// ============================================================================
(() => {
  const SX = 196;
  const spine = (y0 = 44, y1 = 436, o = 0.3) => L(SX, y0, SX, y1, o, 1.5);

  add({
    name: "Plumb",
    font: "Roboto",
    w: 400,
    order: CAT,
    idea: "Anchors the entire interface to a single razor-clean vertical plumb line like a Swiss timetable. Time, icons, and categories align to the left of the spine; titles, events, and speech read cleanly to its right.",
    good: "Instant scannability, effortless vertical scrolling, and calm Swiss precision on every screen.",
    cost: "Strongly asymmetric — the left third carries a permanent vertical axis even in quiet views.",

    glance: () =>
      L(SX, 48, SX, 114, 0.44, 2) +
      L(SX, 352, SX, 434, MID, 2) +
      T(SX - 20, 82, D.temp, 34, HI, "end", 300) +
      T(SX - 20, 108, D.sky, 20, MID, "end", 400) +
      T(SX + 22, 78, D.date, 22, MID, "start", 400) +
      (D.notes ? T(SX + 22, 108, `${D.notes} notifications`, 20, 0.58, "start", 400) : "") +
      T(SX - 20, 412, D.time, 58, HI, "end", 300) +
      T(SX + 22, 376, `${D.evAt} · in ${D.evIn}`, 20, MID, "start", 400) +
      T(SX + 22, 412, D.ev, 30, HI, "start", 400),

    running: (s) => {
      const sy = 148 + s.run * 96;
      let out = spine(96, 388, 0.32) + L(SX, sy - 28, SX, sy + 28, HI, 4.5);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const y = 148 + i * 96;
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          I(ICON[name], SX - 42, y, 28 + 10 * focus, op) +
          T(SX + 24, y + 2, name, 26 + 10 * focus, op, "start", focus > 0.5 ? 400 : 300) +
          T(SX + 24, y + 32, FACT[name], 21, 0.38 + (MID - 0.38) * focus, "start", 400);
      });
      return out;
    },

    drawer: (s) => {
      const n = CAT.length;
      const curIdx = near(s.sel, n);
      const curCat = catOf(CAT[curIdx]);
      let out =
        spine(48, 432, 0.3) +
        L(SX, 212, SX, 268, HI, 4.5) +
        T(SX - 22, 238, curCat.name, 26, HI, "end", 400) +
        T(SX - 22, 268, `${curCat.idx + 1} / ${curCat.len}`, 20, MID, "end", 400) +
        T(SX - 22, 424, `${pad2(curIdx + 1)} / ${n}`, 19, MID, "end", 400);

      for (const { i, k } of around(n, s.sel, 3.2)) {
        const name = CAT[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const y = 252 + shift(k, 64, 46);
        const op = focus > 0.01 ? 0.5 + 0.5 * focus : Math.max(0.26, 0.52 - Math.abs(k) * 0.08);
        const sz = fitMin(name, mix(k, 40, 22), 340, 19, focus > 0.5 ? 400 : 300);
        if (focus > 0.25) {
          out += I(ICON[name], SX + 40, y - 12, 32 * (0.7 + 0.3 * focus), op);
          out += T(SX + 70, y, name, sz, op, "start", 400);
        } else {
          out += T(SX + 26, y, name, sz, op, "start", 300);
        }
      }
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const yTop = 88, yBot = 392;
      const yFill = yBot - (yBot - yTop) * a.p;
      return (
        L(SX, yTop, SX, yBot, 0.4, 2) +
        (a.p > 0 ? L(SX, yFill, SX, yBot, HI, 4.5) : "") +
        I(a.ic, SX - 52, 224, 46, HI) +
        (a.sm ? T(SX - 22, 284, a.sm, 22, MID, "end", 400) : "") +
        T(SX + 26, 238, a.big, fitMin(a.big, 60, 384, 28, 300), HI, "start", 300) +
        downF(SX + 26, 284, a.mid, 26, 384, MID, "start", 1.25, 400)
      );
    },

    menu: (s) => {
      const sy = 152 + s.menu * 58;
      let out =
        spine(112, 368, 0.32) +
        L(SX, sy - 20, SX, sy + 20, HI, 4.5) +
        T(SX - 22, 248, s.app, fitMin(s.app, 24, 156, 19, 400), MID, "end", 400);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const y = 160 + i * 58;
        const op = 0.48 + (HI - 0.48) * focus;
        out +=
          I(ic, SX + 40, y - 8, 24 + 6 * focus, op) +
          T(SX + 70, y, label, 23 + 7 * focus, op, "start", 400);
      });
      return out;
    },

    listen: (s) => {
      const pts = [];
      for (let i = 0; i <= 32; i++) {
        const frac = i / 32;
        const env = Math.sin(frac * Math.PI);
        const dx = Math.sin(frac * Math.PI * 5 + s.t * 9) * 24 * env * (0.45 + 0.55 * level(i, s.t));
        pts.push([SX + dx, 80 + frac * 320]);
      }
      return (
        poly(pts, HI, 3) +
        T(SX - 34, 246, "Listening", 21, MID, "end", 400) +
        downF(SX + 38, 212, D.heard, 30, 370, HI, "start", 1.3, 400)
      );
    },

    answer: () =>
      L(SX, 132, SX, 348, HI, 3) +
      I("sparkles", SX - 40, 166, 28, MID) +
      T(SX - 22, 212, "Answer", 20, MID, "end", 400) +
      downF(SX + 26, 158, D.heard, 20, 384, MID, "start", 1.26, 400) +
      downF(SX + 26, 224, D.ans, 30, 384, HI, "start", 1.32, 400),

    note: () =>
      L(SX, 148, SX, 332, HI, 3.5) +
      I("bell", SX - 38, 190, 28, HI) +
      T(SX - 22, 238, D.who, 26, HI, "end", 400) +
      downF(SX + 26, 206, D.msg, 28, 384, HI, "start", 1.32, 400),
  });
})();

// ============================================================================
// 5. SMILE — Sweeping Lower Attitude Arc (Windshield Bridge)
// ============================================================================
(() => {
  const CX = 320, CY = 920, R = 575;
  const arcPt = (deg, dr = 0) => pt(CX, CY, R + dr, -90 + deg);
  const smileArc = (a0 = -28, a1 = 28, o = 0.42, w = 2) => A(CX, CY, R, -90 + a0, -90 + a1, o, w);

  add({
    name: "Smile",
    font: "Montserrat",
    w: 300,
    order: AZ,
    idea: "A low-slung sweeping arc bridges the bottom third of the lens like an automotive windshield HUD, keeping the upper two-thirds pure sky. Apps glide along the curve and rise into focus at the crest.",
    good: "Keeping eye-level vision effortless while giving 1D scrolling a graceful physical horizon to ride along.",
    cost: "Curved geometry feels more expressive and kinetic than strict editorial grids.",

    glance: () => {
      // Shoulders cleanly ABOVE the arc (dr = +30), event + notes cleanly BELOW apex
      const [lx, ly] = arcPt(-22, 32);
      const [rx, ry] = arcPt(22, 32);
      return (
        smileArc(-27, 27, 0.42, 2) +
        smileArc(-5, 5, HI, 3.5) +
        T(CX, 320, D.time, 62, HI, "middle", 300) +
        T(CX, 392, `${D.ev} · ${D.evAt}`, 22, HI, "middle", 400) +
        T(CX, 424, `in ${D.evIn}${D.notes ? ` · ${D.notes} notes` : ""}`, 20, MID, "middle", 300) +
        T(lx - 26, ly, D.date, 20, MID, "start", 400) +
        T(rx + 26, ry, `${D.temp} ${D.sky}`, 20, MID, "end", 400)
      );
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      let out = smileArc(-27, 27, 0.42, 2);
      let stations = "";
      RUN.forEach((name, i) => {
        const k = i - s.run;
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const deg = k * 21;
        const [x, y] = arcPt(deg, 28 + 30 * focus);
        const op = 0.48 + (HI - 0.48) * focus;
        stations +=
          I(ICON[name], x, y - 48, 24 + 16 * focus, op) +
          T(x, y + 6, name, fitMin(name, 22 + 16 * focus, 240, 19, focus > 0.5 ? 400 : 300), op, "middle", focus > 0.5 ? 400 : 300);
      });
      const factOp = MID * clamp(1 - Math.abs(s.run - idx) * 1.5, 0.25, 1);
      out += `<g mask="url(#edge)">${stations}</g>` + T(CX, 404, FACT[cur], 25, factOp, "middle", 400) + smileArc(-6, 6, HI, 4);
      return out;
    },

    drawer: (s) => {
      const n = AZ.length;
      const curIdx = near(s.sel, n);
      let out = smileArc(-27, 27, 0.42, 2) + smileArc(-3.5, 3.5, HI, 4);

      // Ticks on the arc + neighbor icons tucked gracefully BELOW the arc so active title above has 100% clear sky!
      let items = "";
      for (const { i, k } of around(n, s.sel, 3.5)) {
        const deg = k * 8.5;
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const [tx0, ty0] = arcPt(deg, -6);
        const [tx1, ty1] = arcPt(deg, 6 + 6 * focus);
        items += L(tx0, ty0, tx1, ty1, 0.34 + 0.66 * focus, 1.5 + 2 * focus);
        if (Math.abs(k) > 0.45) {
          const [ix, iy] = arcPt(deg, -30);
          const op = clamp(0.68 - Math.abs(k) * 0.13, 0.28, 0.58);
          items += I(ICON[AZ[i]], ix, iy, 24, op);
        }
      }
      out += `<g mask="url(#edge)">${items}</g>`;

      const curName = AZ[curIdx];
      const prevName = AZ[mod(curIdx - 1, n)];
      const nextName = AZ[mod(curIdx + 1, n)];
      const fracOff = Math.abs(s.sel - Math.round(s.sel));
      out +=
        I(ICON[curName], CX, 232, 46, clamp(1 - fracOff * 1.4, 0.4, 1)) +
        T(CX, 308, curName, fitMin(curName, 44, 460, 24, 400), HI, "middle", 400) +
        T(40, 446, prevName, fitMin(prevName, 20, 185, 19, 300), MID, "start", 300) +
        T(CX, 446, `${pad2(curIdx + 1)} / ${n}`, 20, MID, "middle", 400) +
        T(600, 446, nextName, fitMin(nextName, 20, 185, 19, 300), MID, "end", 300);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const a0 = -26, a1 = 26;
      const aFill = a0 + (a1 - a0) * a.p;
      return (
        smileArc(a0, a1, 0.4, 2) +
        (a.p > 0 ? smileArc(a0, aFill, HI, 4.5) : "") +
        I(a.ic, CX, 224, 44, HI) +
        T(CX, 302, a.big, fitMin(a.big, 56, 460, 26, 300), HI, "middle", 300) +
        T(CX, 396, a.mid, fitMin(a.mid, 25, 480, 19, 400), HI, "middle", 400) +
        (a.sm ? T(CX, 430, a.sm, 21, MID, "middle", 300) : "")
      );
    },

    menu: (s) => {
      const degs = [-21, -7, 7, 21];
      let out = smileArc(-27, 27, 0.42, 2);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const op = 0.48 + (HI - 0.48) * focus;
        const [ix, iy] = arcPt(degs[i], 38 + 20 * focus);
        const [lx, ly] = arcPt(degs[i], -36 - 8 * focus);
        out +=
          I(ic, ix, iy, 24 + 12 * focus, op) +
          T(lx, ly + 8, label, 19 + 5 * focus, op, "middle", focus > 0.5 ? 400 : 300);
      });
      const selDeg = -21 + s.menu * 14;
      out += smileArc(selDeg - 4.5, selDeg + 4.5, HI, 4);
      return out;
    },

    listen: (s) => {
      // Smooth curved harmonic wave along the smile arc
      const p1 = [], p2 = [];
      for (let i = 0; i <= 36; i++) {
        const frac = i / 36;
        const deg = -26 + frac * 52;
        const env = Math.sin(frac * Math.PI);
        const a1 = Math.sin(frac * Math.PI * 4 + s.t * 8) * 28 * env * (0.5 + 0.5 * level(i, s.t));
        const a2 = Math.sin(frac * Math.PI * 6 - s.t * 6) * 14 * env;
        p1.push(arcPt(deg, a1));
        p2.push(arcPt(deg, a2));
      }
      return (
        poly(p2, LOW, 1.5) +
        poly(p1, HI, 3) +
        T(CX, 212, "Listening", 20, MID, "middle", 400) +
        downF(CX, 260, D.heard, 28, 520, HI, "middle", 1.28, 400)
      );
    },

    answer: () =>
      smileArc(-26, 26, MID, 2) +
      upF(CX, 304, D.ans, 28, 520, HI, "middle", 1.3, 400) +
      T(CX, 404, D.heard, fitMin(D.heard, 20, 520, 19, 300), MID, "middle", 300),

    note: () =>
      smileArc(-20, 20, HI, 3) +
      I("bell", CX, 204, 28, HI) +
      upF(CX, 308, D.msg, 27, 520, HI, "middle", 1.3, 400) +
      T(CX, 404, D.who, 22, MID, "middle", 400),
  });
})();

// ============================================================================
// 6. MATRIX — Dot-Matrix Instrument & 28-Dot Spatial Map (Doto + Geist Mono)
// ============================================================================
(() => {
  const MONO = "Geist Mono";
  add({
    name: "Matrix",
    font: "Doto",
    w: 900,
    order: AZ,
    idea: "Honors the physical LED pixel grid with bold dot-matrix display numerals, crisp monospace labels, and a live 28-dot spatial map in the drawer so you can feel your exact place across all 28 apps.",
    good: "High-contrast outdoor legibility and instant spatial orientation across a large app collection.",
    cost: "Distinctive instrument character suits technical wearers more than soft minimalist tastes.",

    glance: () => {
      // Clean gap between 2 dots (x=486, 498) and "2 NOTES" (right-aligned at 604, starts ~518)
      const notes = D.notes
        ? C(488, 41, 3.8, HI) + C(500, 41, 3.8, HI) + T(604, 48, `${D.notes} NOTES`, 19, MID, "end", 500, MONO)
        : "";
      return (
        T(36, 48, D.date.toUpperCase(), 20, MID, "start", 500, MONO) +
        T(316, 48, `${D.temp} ${D.sky.toUpperCase()}`, 20, MID, "middle", 500, MONO) +
        notes +
        T(36, 436, D.time, 84, HI, "start", 900, "Doto") +
        T(604, 368, D.evAt, 34, HI, "end", 900, "Doto") +
        T(604, 404, D.ev, 24, HI, "end", 500, MONO) +
        T(604, 434, `IN ${D.evIn.toUpperCase()}`, 20, MID, "end", 500, MONO)
      );
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      let out = "";
      for (let i = 0; i < RUN.length; i++) {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const x0 = 36 + i * 196;
        out += L(x0, 40, x0 + 176, 40, 0.42 + (HI - 0.42) * focus, 2 + 4 * focus);
      }
      out +=
        T(36, 86, `ACTIVE 0${idx + 1}/0${RUN.length}`, 20, MID, "start", 500, MONO) +
        I(ICON[cur], 574, 232, 48, HI) +
        T(36, 254, cur, fitMin(cur, 64, 486, 28, 900, "Doto"), HI, "start", 900, "Doto") +
        T(36, 306, FACT[cur], 26, MID, "start", 500, MONO);
      const xs = [36, 320, 604];
      const anchors = ["start", "middle", "end"];
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        out += T(xs[i], 430, name.toUpperCase(), 20, 0.48 + (HI - 0.48) * focus, anchors[i], 500, MONO);
      });
      return out;
    },

    drawer: (s) => {
      const n = AZ.length;
      const curIdx = near(s.sel, n);
      const curName = AZ[curIdx];
      const prevName = AZ[mod(curIdx - 1, n)];
      const nextName = AZ[mod(curIdx + 1, n)];
      let out = "";
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / 14);
        const col = i % 14;
        const cx = 44 + col * 42.5;
        const cy = 62 + row * 38;
        const k = ((((i - s.sel + n / 2) % n) + n) % n) - n / 2;
        const focus = clamp(1 - Math.abs(k), 0, 1);
        out += C(cx, cy, 3.2 + 4.3 * focus, 0.42 + (HI - 0.42) * focus);
        if (focus > 0.2) out += ringC(cx, cy, 13, focus * 0.85, 1.8);
      }
      out +=
        I(ICON[curName], 62, 248, 48, HI) +
        T(106, 270, curName, fitMin(curName, 58, 498, 24, 900, "Doto"), HI, "start", 900, "Doto") +
        T(36, 326, `APP ${pad2(curIdx + 1)} / ${n}`, 21, MID, "start", 500, MONO) +
        L(36, 384, 604, 384, 0.3, 1.5) +
        T(36, 424, `‹ ${prevName}`, fitMin(`‹ ${prevName}`, 21, 265, 19, 500, MONO), MID, "start", 500, MONO) +
        T(604, 424, `${nextName} ›`, fitMin(`${nextName} ›`, 21, 265, 19, 500, MONO), MID, "end", 500, MONO);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      let out = "";
      const dots = 24;
      for (let i = 0; i < dots; i++) {
        const lit = a.p > 0 && i / (dots - 1) <= a.p;
        out += C(44 + i * 24, 48, lit ? 4.5 : 2.8, lit ? HI : 0.42);
      }
      out +=
        I(a.ic, 576, 316, 48, HI) +
        T(36, 344, a.big, fitMin(a.big, 76, 476, 26, 900, "Doto"), HI, "start", 900, "Doto") +
        T(36, 408, a.mid, fitMin(a.mid, 25, 430, 19, 500, MONO), MID, "start", 500, MONO) +
        (a.sm ? T(604, 408, a.sm.toUpperCase(), 24, HI, "end", 500, MONO) : "");
      return out;
    },

    menu: (s) => {
      let out = T(36, 60, s.app.toUpperCase(), 21, MID, "start", 500, MONO);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const y = 152 + i * 76;
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          C(48, y - 10, 3.5 + 4 * focus, op) +
          I(ic, 94, y - 10, 26 + 8 * focus, op) +
          (focus > 0.5
            ? T(136, y + 4, label, 42, HI, "start", 900, "Doto")
            : T(136, y - 2, label.toUpperCase(), 24, op, "start", 500, MONO));
      });
      return out;
    },

    listen: (s) => {
      let out = "";
      for (let col = 0; col < 15; col++) {
        const lv = level(col, s.t);
        const litRows = Math.max(1, Math.round(lv * 6));
        const cx = 68 + col * 36;
        for (let r = 0; r < 6; r++) {
          const cy = 196 - r * 18;
          if (r < litRows) out += C(cx, cy, 4.5, r === litRows - 1 ? HI : MID);
          else out += C(cx, cy, 2.2, 0.26);
        }
      }
      out +=
        T(36, 268, "LISTENING", 20, MID, "start", 500, MONO) +
        downF(36, 314, D.heard, 28, 568, HI, "start", 1.3, 500, MONO);
      return out;
    },

    answer: () =>
      T(36, 78, "ANSWER", 34, MID, "start", 900, "Doto") +
      downF(36, 134, D.heard, 20, 568, MID, "start", 1.28, 500, MONO) +
      L(36, 184, 604, 184, 0.42, 1.5) +
      downF(36, 236, D.ans, 29, 568, HI, "start", 1.34, 500, MONO),

    note: () =>
      I("bell", 580, 92, 34, HI) +
      T(36, 108, D.who.toUpperCase(), 48, HI, "start", 900, "Doto") +
      L(36, 144, 604, 144, 0.42, 1.5) +
      downF(36, 202, D.msg, 28, 568, HI, "start", 1.35, 500, MONO),
  });
})();

// ============================================================================
// 7. CONSTELLATION — Five-Cluster Sky Map of All 28 Apps
// ============================================================================
(() => {
  const STARS = [
    // Daily (6)
    [52, 166], [84, 118], [126, 94], [144, 148], [108, 188], [66, 214],
    // Voice (5)
    [194, 116], [228, 76], [274, 88], [262, 138], [216, 162],
    // Work (6)
    [328, 92], [372, 68], [418, 96], [404, 146], [356, 162], [322, 136],
    // Play (5)
    [474, 104], [522, 82], [572, 108], [558, 160], [500, 164],
    // System (6)
    [206, 214], [258, 228], [312, 212], [368, 226], [424, 210], [472, 224],
  ];
  const CAT_CENTERS = [
    [98, 68], [234, 50], [372, 46], [524, 56], [336, 256],
  ];
  const CAT_RANGES = [[0, 6], [6, 11], [11, 17], [17, 22], [22, 28]];

  add({
    name: "Constellation",
    font: "Space Grotesk",
    w: 500,
    order: CAT,
    idea: "Treats the see-through lens like a quiet night sky. All 28 apps live permanently as five star constellations so scrolling becomes a memorable journey across spatial clusters rather than a blind list.",
    good: "Spatial memory for all 28 apps at once while lighting remarkably few pixels.",
    cost: "Learning which cluster holds which app takes a few days of muscle memory.",

    glance: () => {
      let out =
        T(320, 74, D.time, 56, HI, "middle", 700) +
        T(186, 66, D.date, 20, MID, "end", 500) +
        T(454, 66, `${D.temp} ${D.sky}`, 20, MID, "start", 500);
      const rx = [48, 80, 112], ry = [428, 412, 426];
      out += L(rx[0], ry[0], rx[1], ry[1], 0.34, 1.5) + L(rx[1], ry[1], rx[2], ry[2], 0.34, 1.5);
      for (let i = 0; i < 3; i++) out += C(rx[i], ry[i], i === 0 ? 4.5 : 3.2, i === 0 ? HI : MID);
      out +=
        C(216, 418, 5, HI) +
        ringC(216, 418, 11, MID, 1.5) +
        T(240, 414, D.ev, 24, HI, "start", 500) +
        T(240, 442, `${D.evAt} · ${D.evIn}`, 20, MID, "start", 500);
      if (D.notes) {
        out += C(576, 418, 4, HI) + C(594, 418, 4, MID) + T(560, 425, D.notes, 20, MID, "end", 500);
      }
      return out;
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      const nodes = [[142, 168], [320, 118], [498, 168]];
      let out =
        L(nodes[0][0], nodes[0][1], nodes[1][0], nodes[1][1], 0.42, 1.5) +
        L(nodes[1][0], nodes[1][1], nodes[2][0], nodes[2][1], 0.42, 1.5);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const [x, y] = nodes[i];
        const op = 0.52 + (HI - 0.52) * focus;
        out +=
          ringC(x, y, 28 + 14 * focus, op * 0.85, 1.5 + 1.5 * focus) +
          (focus > 0.5 ? ringC(x, y, 50, 0.34 * focus, 1.2) : "") +
          I(ICON[name], x, y, 24 + 14 * focus, op);
        // Only label inactive orbital nodes cleanly so active name isn't duplicated above its main title
        if (focus < 0.45) {
          out += T(x, y + 58, name, 20, 0.52 * clamp((0.45 - focus) / 0.45, 0, 1), "middle", 500);
        }
      });
      out +=
        T(320, 344, cur, fitMin(cur, 46, 460, 26, 700), HI, "middle", 700) +
        T(320, 386, FACT[cur], 25, MID, "middle", 500) +
        T(320, 426, `${idx + 1} / ${RUN.length}`, 20, MID, "middle", 500);
      return out;
    },

    drawer: (s) => {
      const n = CAT.length;
      const curIdx = near(s.sel, n);
      const curName = CAT[curIdx];
      const curCat = catOf(curName);
      const prevName = CAT[mod(curIdx - 1, n)];
      const nextName = CAT[mod(curIdx + 1, n)];
      let out = "";

      CAT_RANGES.forEach(([a, b], ci) => {
        const active = ci === curCat.ci;
        for (let i = a; i < b - 1; i++) {
          out += L(STARS[i][0], STARS[i][1], STARS[i + 1][0], STARS[i + 1][1], active ? 0.56 : 0.28, active ? 2 : 1.3);
        }
        const [cx, cy] = CAT_CENTERS[ci];
        out += T(cx, cy, CATS[ci][0], 19, active ? HI : 0.48, "middle", active ? 700 : 500);
      });

      for (let i = 0; i < n; i++) {
        const k = ((((i - s.sel + n / 2) % n) + n) % n) - n / 2;
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const inCat = catOf(CAT[i]).ci === curCat.ci;
        const [sx, sy] = STARS[i];
        out += C(sx, sy, 3 + 4.5 * focus, (inCat ? 0.62 : 0.44) + (HI - 0.62) * focus);
        if (focus > 0.25) out += ringC(sx, sy, 15, focus * 0.9, 2);
      }

      const f0 = mod(Math.floor(s.sel), n);
      const f1 = mod(f0 + 1, n);
      const frac = s.sel - Math.floor(s.sel);
      const px = STARS[f0][0] + (STARS[f1][0] - STARS[f0][0]) * frac;
      const py = STARS[f0][1] + (STARS[f1][1] - STARS[f0][1]) * frac;
      out += C(px, py, 5.5, HI);

      out +=
        I(ICON[curName], 320, 318, 42, HI) +
        T(320, 384, curName, fitMin(curName, 44, 480, 24, 700), HI, "middle", 700) +
        T(36, 434, prevName, fitMin(prevName, 20, 196, 19, 500), 0.52, "start", 500) +
        T(320, 434, `${curCat.name} · ${curCat.idx + 1}/${curCat.len}`, 20, MID, "middle", 500) +
        T(604, 434, nextName, fitMin(nextName, 20, 196, 19, 500), 0.52, "end", 500);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      let out = "";
      for (let i = 0; i < 11; i++) {
        const frac = i / 10;
        const x = 90 + frac * 460;
        const y = 78 - Math.sin(frac * Math.PI) * 26;
        const lit = a.p > 0 && frac <= a.p + 0.01;
        out += C(x, y, lit ? 4.2 : 2.8, lit ? HI : 0.44);
        if (i < 10) {
          const nx = 90 + (i + 1) * 46;
          const ny = 78 - Math.sin(((i + 1) / 10) * Math.PI) * 26;
          out += L(x, y, nx, ny, lit ? MID : 0.28, 1.5);
        }
      }
      out +=
        I(a.ic, 320, 196, 46, HI) +
        T(320, 280, a.big, fitMin(a.big, 56, 520, 28, 700), HI, "middle", 700) +
        T(320, 328, a.mid, fitMin(a.mid, 26, 520, 20, 500), MID, "middle", 500) +
        (a.sm ? T(320, 376, a.sm, 22, MID, "middle", 500) : "");
      return out;
    },

    menu: (s) => {
      const pts = [[124, 210], [254, 158], [386, 158], [516, 210]];
      let out = "";
      for (let i = 0; i < 3; i++) out += L(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 0.42, 1.5);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const [x, y] = pts[i];
        const op = 0.52 + (HI - 0.52) * focus;
        out +=
          ringC(x, y, 26 + 12 * focus, op * 0.85, 1.5 + 1.5 * focus) +
          I(ic, x, y, 22 + 12 * focus, op) +
          T(x, y + 60, label, 20 + 4 * focus, op, "middle", focus > 0.5 ? 700 : 500);
      });
      out += T(320, 392, s.app, 21, MID, "middle", 500);
      return out;
    },

    listen: (s) => {
      const pts = [];
      let out = "";
      for (let i = 0; i < 17; i++) {
        const frac = i / 16;
        const x = 64 + frac * 512;
        const env = Math.sin(frac * Math.PI);
        const wave = Math.sin(frac * Math.PI * 3 + s.t * 7) * 34 * env * (0.55 + 0.45 * level(i, s.t));
        const y = 176 - wave;
        pts.push([x, y]);
        out += C(x, y, 3 + 3.5 * env * level(i, s.t), 0.46 + 0.54 * level(i, s.t));
      }
      return (
        poly(pts, 0.44, 1.6) +
        out +
        T(320, 262, "Listening", 20, MID, "middle", 500) +
        downF(320, 312, D.heard, 30, 520, HI, "middle", 1.3, 500)
      );
    },

    answer: () =>
      C(320, 96, 6, HI) +
      ringC(320, 96, 16, MID, 1.5) +
      downF(320, 152, D.heard, 20, 520, MID, "middle", 1.28, 500) +
      downF(320, 226, D.ans, 30, 520, HI, "middle", 1.32, 500),

    note: () =>
      ringC(320, 102, 26, HI, 2) +
      I("bell", 320, 102, 26, HI) +
      T(320, 164, D.who, 24, MID, "middle", 700) +
      downF(320, 220, D.msg, 28, 520, HI, "middle", 1.32, 500),
  });
})();

// ============================================================================
// 8. VERNIER — Right-Edge Precision Caliper & Vertical Day Scale
// ============================================================================
(() => {
  const RX = 594, MONO = "Geist Mono";
  const ruler = (ticks = 25, y0 = 48, y1 = 432) => {
    let out = L(RX, y0, RX, y1, 0.42, 1.5);
    for (let i = 0; i < ticks; i++) {
      const y = y0 + (i / (ticks - 1)) * (y1 - y0);
      const major = i % 5 === 0;
      out += L(RX - (major ? 14 : 7), y, RX, y, major ? MID : 0.36, major ? 2 : 1.2);
    }
    return out;
  };

  add({
    name: "Vernier",
    font: "Geist",
    w: 500,
    order: AZ,
    idea: "Places a calibrated vertical measuring scale along the right edge like a camera viewfinder exposure meter. At glance it acts as a live 30-minute timeline; in the drawer a caliper needle tracks all 28 apps while the left 60% stays open.",
    good: "Instrument-grade precision and a completely open left/center field of view.",
    cost: "Right-aligned reading feels less conventional for long paragraphs of text.",

    glance: () => {
      let out = L(RX, 54, RX, 426, 0.42, 1.5);
      for (let m = 0; m <= 30; m++) {
        const y = 60 + m * 12;
        const major = m % 5 === 0;
        out += L(RX - (major ? 14 : 6), y, RX, y, major ? MID : 0.28, major ? 2 : 1.2);
      }
      out +=
        L(RX - 24, 144, RX + 8, 144, HI, 3.5) +
        T(RX - 36, 98, `${D.date} · ${D.temp}`, 20, MID, "end", 500, MONO) +
        T(RX - 36, 156, D.time, 58, HI, "end", 600) +
        L(RX, 144, RX, 360, MID, 2.5) +
        C(RX, 360, 5.5, HI) +
        L(RX - 22, 360, RX, 360, HI, 2.5) +
        T(RX - 34, 356, D.ev, 26, HI, "end", 500) +
        T(RX - 34, 386, `${D.evAt} · ${D.evIn}`, 20, MID, "end", 500, MONO) +
        (D.notes ? T(RX - 34, 418, `${D.notes} notes`, 19, MID, "end", 500, MONO) : "");
      return out;
    },

    running: (s) => {
      let out = ruler(19, 88, 392);
      const py = 128 + s.run * 112;
      out += L(RX - 24, py, RX + 8, py, HI, 4);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const y = 128 + i * 112;
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          I(ICON[name], RX - 46, y - 4, 26 + 10 * focus, op) +
          T(RX - 76, y + 4, name, 24 + 12 * focus, op, "end", focus > 0.5 ? 600 : 400) +
          T(RX - 76, y + 36, FACT[name], 21, 0.4 + (MID - 0.4) * focus, "end", 400);
      });
      return out;
    },

    drawer: (s) => {
      const n = AZ.length;
      const curIdx = near(s.sel, n);
      let out = L(RX, 48, RX, 432, 0.42, 1.5);
      for (let i = 0; i < n; i++) {
        const y = 48 + (i / (n - 1)) * 384;
        const active = i === curIdx;
        out += L(RX - (active ? 22 : 8), y, RX + (active ? 6 : 0), y, active ? HI : 0.36, active ? 3.5 : 1.2);
      }
      const tickY = 48 + (mod(s.sel, n) / (n - 1)) * 384;
      out += C(RX, tickY, 4.5, HI);
      // Subtle stepped leader linking center active slot to live caliper tick
      out += poly([[RX - 22, 236], [RX - 14, 236], [RX - 14, tickY], [RX, tickY]], 0.36, 1.4);

      // Show ±2 neighbors cleanly (y=142..352) leaving 76px breathing room above 01 / 28!
      for (const { i, k } of around(n, s.sel, 2.45)) {
        const name = AZ[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const y = 248 + shift(k, 58, 44);
        const op = focus > 0.01 ? 0.5 + 0.5 * focus : Math.max(0.28, 0.52 - Math.abs(k) * 0.09);
        const sz = fitMin(name, mix(k, 42, 22), 400, 19, focus > 0.5 ? 600 : 400);
        if (focus > 0.3) {
          out +=
            I(ICON[name], RX - 50, y - 12, 34, op) +
            T(RX - 84, y, name, sz, op, "end", 600);
        } else {
          out += T(RX - 44, y, name, sz, op, "end", 400);
        }
      }
      out += T(RX - 36, 430, `${pad2(curIdx + 1)} / ${n}`, 20, MID, "end", 500, MONO);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const yBot = 420, yTop = 60;
      const yFill = yBot - (yBot - yTop) * a.p;
      return (
        ruler(21, yTop, yBot) +
        (a.p > 0 ? L(RX, yFill, RX, yBot, HI, 4.5) + L(RX - 22, yFill, RX + 6, yFill, HI, 3) : "") +
        I(a.ic, RX - 56, 174, 46, HI) +
        T(RX - 34, 256, a.big, fitMin(a.big, 60, 480, 28, 600), HI, "end", 600) +
        downF(RX - 34, 304, a.mid, 26, 460, MID, "end", 1.25, 400) +
        (a.sm ? T(RX - 34, 386, a.sm, 22, MID, "end", 500, MONO) : "")
      );
    },

    menu: (s) => {
      let out = ruler(13, 108, 372);
      const py = 114 + s.menu * 84;
      out += L(RX - 24, py, RX + 8, py, HI, 4);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const y = 114 + i * 84;
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          I(ic, RX - 46, y - 4, 24 + 8 * focus, op) +
          T(RX - 76, y + 4, label, 22 + 8 * focus, op, "end", focus > 0.5 ? 600 : 400);
      });
      out += T(RX - 34, 428, s.app, 20, MID, "end", 500, MONO);
      return out;
    },

    listen: (s) => {
      let out = L(RX, 56, RX, 424, 0.42, 1.5);
      for (let i = 0; i < 19; i++) {
        const y = 64 + i * 19.5;
        const lv = level(i, s.t);
        out += L(RX - (8 + 42 * lv), y, RX, y, 0.42 + 0.58 * lv, 3);
      }
      out +=
        T(RX - 72, 188, "LISTENING", 20, MID, "end", 500, MONO) +
        downF(RX - 72, 236, D.heard, 30, 460, HI, "end", 1.3, 500);
      return out;
    },

    answer: () =>
      L(RX, 128, RX, 352, HI, 3.5) +
      downF(RX - 34, 158, D.heard, 20, 480, MID, "end", 1.28, 500, MONO) +
      downF(RX - 34, 226, D.ans, 29, 480, HI, "end", 1.32, 500),

    note: () =>
      L(RX, 140, RX, 340, HI, 3.5) +
      I("bell", RX - 44, 168, 26, HI) +
      T(RX - 74, 177, D.who, 24, MID, "end", 600) +
      downF(RX - 34, 228, D.msg, 28, 480, HI, "end", 1.32, 500),
  });
})();

// ============================================================================
// 9. BROADSHEET — Monumental Editorial Typography & Diagonal Poise
// ============================================================================
(() => {
  add({
    name: "Broadsheet",
    font: "Inter",
    w: 300,
    order: AZ,
    idea: "Pure Swiss print typography suspended in air — zero gadgets, rings, or gauges. Dramatic scale contrast balances monumental ultra-light numerals at bottom-left against a crisp agenda folio at top-right.",
    good: "Timeless calm, gallery-grade hierarchy, and effortless legibility outdoors.",
    cost: "Shows only immediate neighbor context in the drawer rather than a full overview map.",

    glance: () =>
      T(600, 54, `${D.date} · ${D.temp}`, 21, MID, "end", 400) +
      L(440, 70, 600, 70, 0.42, 1.5) +
      T(600, 104, `${D.evAt}  ${D.ev}`, 24, HI, "end", 400) +
      T(600, 134, `in ${D.evIn}${D.notes ? ` · ${D.notes} notes` : ""}`, 20, MID, "end", 400) +
      T(34, 434, D.time, 118, HI, "start", 300, "Inter", 'letter-spacing="-3"'),

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      let out = T(600, 54, `0${idx + 1} / 0${RUN.length}`, 21, MID, "end", 400);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        out += T(600, 96 + i * 34, (focus > 0.5 ? "— " : "") + name, 21, 0.48 + (HI - 0.48) * focus, "end", 400);
      });
      out +=
        I(ICON[cur], 58, 66, 36, HI) +
        T(40, 362, cur, fitMin(cur, 76, 540, 32, 300), HI, "start", 300) +
        L(40, 384, 240, 384, MID, 1.5) +
        T(40, 426, FACT[cur], 28, MID, "start", 400);
      return out;
    },

    drawer: (s) => {
      const n = AZ.length;
      const curIdx = near(s.sel, n);
      const curName = AZ[curIdx];
      let out =
        I(ICON[curName], 58, 64, 38, HI) +
        T(600, 56, `${pad2(curIdx + 1)} / ${n}`, 22, MID, "end", 400);

      for (const { i, k } of around(n, s.sel, 1.35)) {
        const name = AZ[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const y = 326 + k * 72;
        const sz = fitMin(name, mix(k, 68, 25), 552, 19, focus > 0.5 ? 300 : 400);
        const op = focus > 0.01 ? 0.5 + 0.5 * focus : clamp((1.35 - Math.abs(k)) * 1.4, 0, 0.5);
        out += T(40, y, name, sz, op, "start", focus > 0.5 ? 300 : 400);
      }
      // Progress thread with visible active lead even on 01 / 28
      const frac = (mod(s.sel, n) + 1) / n;
      out += L(40, 452, 600, 452, 0.3, 1.5) + L(40, 452, 40 + 560 * frac, 452, HI, 3);
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      return (
        I(a.ic, 58, 66, 38, HI) +
        T(600, 56, s.app, 22, MID, "end", 400) +
        (a.sm ? T(600, 88, a.sm, 22, HI, "end", 400) : "") +
        T(40, 356, a.big, fitMin(a.big, 88, 560, 30, 300), HI, "start", 300) +
        L(40, 382, 600, 382, 0.38, 1.5) +
        (a.p > 0 ? L(40, 382, 40 + 560 * a.p, 382, HI, 3.5) : "") +
        T(40, 428, a.mid, fitMin(a.mid, 28, 560, 20, 400), MID, "start", 400)
      );
    },

    menu: (s) => {
      let out = T(40, 58, s.app, 22, MID, "start", 400);
      MENU.forEach(([label], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const y = 186 + i * 74;
        const sz = 26 + 22 * focus;
        const op = 0.5 + (HI - 0.5) * focus;
        out += T(40, y, (focus > 0.5 ? "— " : "") + label, sz, op, "start", focus > 0.5 ? 300 : 400);
      });
      return out;
    },

    listen: (s) => {
      const w1 = 120 + 420 * level(0, s.t);
      const w2 = 80 + 280 * level(3, s.t);
      return (
        T(600, 56, "Listening", 21, MID, "end", 400) +
        upF(40, 344, D.heard, 38, 550, HI, "start", 1.24, 300) +
        L(40, 386, 40 + w1, 386, HI, 3) +
        L(40, 402, 40 + w2, 402, MID, 2)
      );
    },

    answer: () => {
      const ls = wrapF(D.ans, 36, 560, 300, "Inter");
      const ruleY = 424 - (ls.length - 1) * 36 * 1.28 - 54;
      return (
        downF(40, 66, D.heard, 21, 560, MID, "start", 1.28, 400) +
        L(40, ruleY, 200, ruleY, MID, 1.5) +
        upF(40, 424, D.ans, 36, 560, HI, "start", 1.28, 300)
      );
    },

    note: () => {
      const ls = wrapF(D.msg, 34, 560, 300, "Inter");
      const ruleY = 424 - (ls.length - 1) * 34 * 1.28 - 52;
      return (
        T(600, 56, D.who, 24, MID, "end", 400) +
        L(40, ruleY, 200, ruleY, HI, 2) +
        upF(40, 424, D.msg, 34, 560, HI, "start", 1.28, 300)
      );
    },
  });
})();

// ============================================================================
// 10. FILAMENT — One Continuous Living Horizontal Wire
// ============================================================================
(() => {
  const WY = 356, X0 = 36, X1 = 604, SPAN = X1 - X0;

  add({
    name: "Filament",
    font: "Geist",
    w: 400,
    order: CAT,
    idea: "Unifies the whole OS into one luminous horizontal wire across the lower lens. At glance it is a live daylight timeline; in running apps it splits into three segments; in the drawer it becomes a 1D scrub tape; while listening it plucks into a vibrating voice string.",
    good: "Effortless visual continuity across all eight states while keeping the upper 60% of vision completely open.",
    cost: "Horizontal app ribbons show fewer neighbors at once than a full-height vertical list.",

    glance: () => {
      const xNow = X0 + SPAN * 0.35;
      const xEv = X0 + SPAN * 0.52;
      return (
        L(X0, WY, xNow, WY, MID, 2.5) +
        L(xNow, WY, X1, WY, 0.42, 1.5) +
        C(xNow, WY, 6, HI) +
        C(xEv, WY, 3, LOW) +
        ringC(xEv, WY, 7, HI, 2) +
        T(X0, 326, D.time, 56, HI, "start", 600) +
        T(X0, 404, `${D.date} · ${D.temp} ${D.sky}`, 21, MID, "start", 400) +
        T(xEv, 324, D.ev, 26, HI, "start", 500) +
        T(xEv, 404, `${D.evAt} · ${D.evIn}`, 20, MID, "start", 400) +
        (D.notes ? I("bell", 574, 396, 19, MID) + T(590, 404, D.notes, 20, MID, "start", 500) : "")
      );
    },

    running: (s) => {
      const idx = clamp(Math.round(s.run), 0, RUN.length - 1);
      const cur = RUN[idx];
      const segW = 174, gap = 23;
      let out =
        I(ICON[cur], 320, 206, 46, HI) +
        T(320, 276, cur, fitMin(cur, 44, 480, 24, 600), HI, "middle", 600) +
        T(320, 316, FACT[cur], 24, MID, "middle", 400);
      RUN.forEach((name, i) => {
        const focus = clamp(1 - Math.abs(i - s.run), 0, 1);
        const sx0 = X0 + i * (segW + gap);
        const cx = sx0 + segW / 2;
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          L(sx0, WY, sx0 + segW, WY, op, 2 + 3.5 * focus) +
          T(cx, 404, name, 22, op, "middle", focus > 0.5 ? 600 : 400);
      });
      return out;
    },

    drawer: (s) => {
      const n = CAT.length;
      const curIdx = near(s.sel, n);
      const curCat = catOf(CAT[curIdx]);
      let tape = "";
      for (const { i, k } of around(n, s.sel, 2.5)) {
        const name = CAT[i];
        const focus = clamp(1 - Math.abs(k), 0, 1);
        const x = 320 + shift(k, 238, 188);
        const op = focus > 0.01 ? 0.48 + 0.52 * focus : Math.max(0.26, 0.5 - Math.abs(k) * 0.09);
        const sz = fitMin(name, mix(k, 40, 21), mix(k, 280, 152), 19, focus > 0.5 ? 600 : 400);
        tape +=
          I(ICON[name], x, 232 - focus * 14, 26 + 22 * focus, op) +
          T(x, 306 + (1 - focus) * -4, name, sz, op, "middle", focus > 0.5 ? 600 : 400);
      }
      const beadX = X0 + (mod(s.sel, n) / (n - 1)) * SPAN;
      const catBounds = [0, 6, 11, 17, 22, 27];
      let out =
        `<g mask="url(#edge)">${tape}</g>` +
        L(X0, WY, X1, WY, 0.42, 2) +
        L(X0, WY, beadX, WY, MID, 2.5);
      // Subtle proportional category ticks right on the wire
      for (let b = 1; b < catBounds.length - 1; b++) {
        const tx = X0 + (catBounds[b] / (n - 1)) * SPAN;
        out += L(tx, WY - 5, tx, WY + 5, 0.44, 1.5);
      }
      out += C(beadX, WY, 6, HI);
      const catXs = [86, 200, 316, 430, 548];
      CATS.forEach(([cname], ci) => {
        const active = ci === curCat.ci;
        out += T(catXs[ci], 404, cname, 20, active ? HI : 0.48, "middle", active ? 600 : 400);
      });
      return out;
    },

    app: (s) => {
      const a = appOf(s);
      const px = X0 + SPAN * a.p;
      return (
        L(X0, WY, X1, WY, 0.42, 2) +
        (a.p > 0 ? L(X0, WY, px, WY, HI, 4) + C(px, WY, 5.5, HI) : "") +
        I(a.ic, 62, 294, 46, HI) +
        T(106, 316, a.big, fitMin(a.big, 58, 496, 28, 600), HI, "start", 600) +
        T(X0, 406, a.mid, fitMin(a.mid, 26, 440, 20, 400), MID, "start", 400) +
        (a.sm ? T(X1, 406, a.sm, 24, HI, "end", 500) : "")
      );
    },

    menu: (s) => {
      const xs = [108, 250, 390, 532];
      let out = L(X0, WY, X1, WY, 0.42, 2);
      MENU.forEach(([label, ic], i) => {
        const focus = clamp(1 - Math.abs(i - s.menu), 0, 1);
        const op = 0.5 + (HI - 0.5) * focus;
        out +=
          C(xs[i], WY, 3.5 + 4 * focus, op) +
          I(ic, xs[i], 294 - focus * 14, 26 + 14 * focus, op) +
          T(xs[i], 406, label, 20 + 5 * focus, op, "middle", focus > 0.5 ? 600 : 400);
      });
      return out;
    },

    listen: (s) => {
      const p1 = [], p2 = [];
      for (let i = 0; i <= 32; i++) {
        const frac = i / 32;
        const x = X0 + frac * SPAN;
        const env = Math.sin(frac * Math.PI);
        const dy1 = Math.sin(frac * Math.PI * 3 + s.t * 8) * 34 * env * (0.4 + 0.6 * level(i, s.t));
        const dy2 = Math.sin(frac * Math.PI * 5 - s.t * 6) * 18 * env * level(i + 4, s.t);
        p1.push([x, WY + dy1]);
        p2.push([x, WY + dy2]);
      }
      return (
        poly(p2, 0.4, 1.5) +
        poly(p1, HI, 3) +
        upF(320, 290, D.heard, 30, 540, HI, "middle", 1.3, 500) +
        T(320, 412, "Listening", 20, MID, "middle", 400)
      );
    },

    answer: () =>
      L(X0, WY, X1, WY, HI, 2.5) +
      upF(320, 314, D.ans, 30, 560, HI, "middle", 1.32, 500) +
      T(320, 406, D.heard, fitMin(D.heard, 20, 560, 19, 400), MID, "middle", 400),

    note: () =>
      L(X0, WY, X1, WY, HI, 3) +
      upF(320, 314, D.msg, 28, 560, HI, "middle", 1.32, 500) +
      I("bell", 274, 398, 22, HI) +
      T(296, 406, D.who, 23, MID, "start", 500),
  });
})();
