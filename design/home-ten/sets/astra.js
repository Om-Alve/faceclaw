{
  const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
  const mid = (x, y, v, z, o = 1, max = 560, w = W0, f = F) =>
    T(x, y, v, fit(v, z, max, w, f), o, "middle", w, f);
  const mono = (x, y, v, z = 22, o = MID, a = "start") =>
    T(x, y, v, z, o, a, 500, "Geist Mono");
  const alpha = Object.keys(ICON).sort((a, b) => a.localeCompare(b));
  const pad = (i) => String(i + 1).padStart(2, "0");
  const pulse = (x, y, t, n = 9, g = 9, h = 20) =>
    many(n, (i) => {
      let a = h * level(i, t),
        u = x + (i - (n - 1) / 2) * g;
      return L(u, y - a, u, y + a, 1, 4);
    });
  const clock = D.time.split(":");
  function make(name, font, w, order, idea, good, cost, glance, pick, read) {
    function choose(list, v, kind) {
      let n = list.length,
        i = near(v, n),
        label = list[i],
        icon = (j) => (kind === "Menu" ? MENU[j][1] : ICON[list[j]]);
      let each = (r, fn) =>
        (kind === "Apps"
          ? around(n, v, r)
          : line(n, v).filter((e) => Math.abs(e.k) <= r)
        )
          .map(({ i, k }) => fn(k, list[i], icon(i), i))
          .join("");
      return pick({
        n,
        i,
        v,
        kind,
        list,
        label,
        icon,
        each,
        ic: icon(i),
        sub:
          kind === "Running"
            ? FACT[label]
            : kind === "Apps"
              ? CATS.find((c) => c[1].includes(label))[0]
              : "Menu",
      });
    }
    add({
      name,
      font,
      w,
      order,
      idea,
      good,
      cost,
      glance,
      running: (s) => choose(RUN, s.run, "Running"),
      drawer: (s) => choose(order, s.sel, "Apps"),
      menu: (s) =>
        choose(
          MENU.map((m) => m[0]),
          s.menu,
          "Menu",
        ),
      app: (s) => {
        let a = appOf(s);
        return read(a.ic, a.big, a.mid, a.sm, null, a.p);
      },
      listen: (s) => read("mic", D.heard, "Listening", "", s.t),
      answer: () => read("message-circle", D.ans, "Even", ""),
      note: () => read("bell", D.msg, D.who, D.time),
    });
  }
  const bow = (y, p) =>
    A(320, y + 590, 590, 247, 293, 0.48, 2) +
    C(...pt(320, y + 590, 590, 247 + 46 * p), 6);
  make(
    "Daybreak",
    "Inter",
    400,
    CAT,
    "The next hour rises over a low horizon. Turn the ring to lift each app to the crest, with a small sun marking your place.",
    "Leaves the upper field free even while choosing.",
    "Similar icons have to reach the crest to reveal their names.",
    () =>
      mid(320, 358, D.time, 65) +
      bow(379, 42 / 60) +
      mid(320, 435, D.ev + "   ·   " + D.evIn, 26, 0.85),
    ({ each, label, sub, i, n }) =>
      mid(320, 219, label, 56) +
      mid(320, 263, sub, 26, 0.8) +
      each(3.45, (k, l, ic) =>
        I(
          ic,
          ...pt(320, 875, 558, 270 + k * 7.9),
          mix(k, 59, 33),
          fall(k, 0.73, 0.12),
        ),
      ) +
      bow(364, i / (n - 1)),
    (ic, b, m, s, t, p) =>
      (t != null ? pulse(320, 156, t) : I(ic, 320, 156, 51)) +
      up(320, 307, b, b.length > 16 ? 35 : 56, 540, 1, "middle") +
      mid(320, 355, m + (s ? "   ·   " + s : ""), 26, 0.83) +
      (p ? bow(384, p) : ""),
  );
  const index = (x, y, v) => T(x, y, v, 86, 1, "start", 700);
  make(
    "Initial",
    "Space Grotesk",
    500,
    alpha,
    "Use the first letter as a giant thumb index. Names sharing that letter stay put as the pointer moves down the page.",
    "Finding a known name and reading its neighbours.",
    "The layout changes abruptly at a new letter.",
    () =>
      index(54, 117, clock[0]) +
      T(159, 117, ":" + clock[1], 86, 0.7) +
      T(582, 80, D.date, 25, 0.83, "end") +
      T(582, 117, D.temp + " " + D.sky, 25, 1, "end"),
    ({ list, i, label, kind }) => {
      let a = label[0],
        group = list.filter((l) => kind !== "Apps" || l[0] === a),
        j = group.indexOf(label);
      return (
        index(57, 225, kind === "Apps" ? a : pad(i)) +
        mono(62, 273, kind) +
        (kind === "Apps" ? mono(62, 313, pad(i) + " / 28", 20, 0.84) : "") +
        group
          .map((l, k) => {
            let y = 245 + (k - (group.length - 1) / 2) * 62;
            return (
              T(
                225,
                y,
                l,
                fit(l, k === j ? 47 : 30, 374, k === j ? 700 : 500),
                k === j ? 1 : 0.57,
                "start",
                k === j ? 700 : 500,
              ) + (k === j ? C(200, y - 13, 6) : "")
            );
          })
          .join("") +
        (kind === "Running" ? T(225, 381, FACT[label], 25, 0.85) : "")
      );
    },
    (ic, b, m, s, t) =>
      (t != null ? pulse(111, 210, t) : I(ic, 111, 209, 79)) +
      T(198, 164, m, fit(m, 26, 402), 0.8) +
      down(195, 230, b, b.length > 15 ? 35 : 49, 408, 1, "start", 1.18, 700) +
      mono(199, 383, s),
  );
  const stop = (x, y, on) => (on ? A(x, y, 10, 0, 360, 1, 5) : C(x, y, 4, 0.8));
  make(
    "Local",
    "Geist",
    500,
    CAT,
    "Read the day as a route from now to the next event. Follow a continuous line through apps, with an interchange at each new category.",
    "Seeing where you are in a group and what comes next.",
    "The route takes more vertical space than a single title.",
    () =>
      L(110, 382, 530, 382, 0.65, 3) +
      stop(110, 382, true) +
      stop(530, 382, false) +
      T(96, 353, D.time, 51) +
      T(540, 353, D.evAt, 30, 0.8, "end") +
      T(540, 427, D.ev, 27, 1, "end") +
      T(98, 427, D.date, 23, 0.76),
    ({ each, kind, sub, n, v }) =>
      L(
        102,
        kind === "Apps" ? 43 : Math.max(43, 236 + shift(-v, 81, 52)),
        102,
        kind === "Apps" ? 429 : Math.min(429, 236 + shift(n - 1 - v, 81, 52)),
        0.62,
        3,
      ) +
      each(3.05, (k, l, ic, j) => {
        let y = 236 + shift(k, 81, 52),
          o = fall(k, 0.73, 0.1),
          r = mix(k, 10, 4),
          on = CATS.some((c) => c[1][0] === l);
        return (
          (on || Math.abs(k) < 0.55
            ? A(102, y, r, 0, 360, o, 4)
            : C(102, y, 4, o)) +
          I(ic, 151, y, mix(k, 37, 24), o) +
          T(186, y + mix(k, 14, 9), l, fit(l, mix(k, 44, 26), 410), o)
        );
      }) +
      T(586, 452, sub, 25, 0.9, "end"),
    (ic, b, m, s, t, p) =>
      L(98, 142, 98, 338, 0.55, 3) +
      stop(98, 142, true) +
      stop(98, 338, false) +
      T(139, 151, m, 26, 0.85) +
      down(136, 228, b, b.length > 15 ? 33 : 50, 457) +
      (t != null ? pulse(177, 338, t) : I(ic, 154, 338, 35)) +
      T(193, 348, s, 26),
  );
  const halves = (l, r) =>
    mid(146, 108, l, 57, 1, 240) + mid(494, 108, r, 57, 1, 240);
  make(
    "Stereo",
    "Montserrat",
    400,
    AZ,
    "Two clusters sit wide apart like a pair of earrings. One carries the symbol and the other tells you what it means. Scroll through the symbols while the title stays at eye level.",
    "Keeping a clear sightline between two anchors.",
    "Requires a longer eye movement to connect symbol and text.",
    () =>
      halves(D.time, D.temp) +
      mid(146, 148, D.date, 23, 0.8) +
      mid(494, 148, D.sky, 23, 0.8),
    ({ each, label, sub }) =>
      each(2.35, (k, l, ic) =>
        I(
          ic,
          127 + Math.abs(k) * 24,
          240 + shift(k, 101, 64),
          mix(k, 89, 37),
          fall(k, 0.65, 0.16),
        ),
      ) +
      mid(441, 249, label, 48, 1, 342) +
      mid(441, 299, sub, 24, 0.82),
    (ic, b, m, s, t) =>
      (t != null ? pulse(123, 236, t, 11, 10, 40) : I(ic, 123, 236, 97)) +
      mid(123, 329, s, 26) +
      up(423, 253, b, b.length > 15 ? 32 : 49, 373, 1, "middle") +
      mid(423, 307, m, 25, 0.8, 380),
  );
  const dotTitle = (y, v, size) => mid(320, y, v, size, 1, 570, 900, "Doto");
  make(
    "Marquee",
    "Geist",
    500,
    alpha,
    "A dot clock unfolds into four rows of seven apps. Each click advances one cell in reading order. The name lights up above the whole map.",
    "Learning permanent positions and gauging distance at a glance.",
    "Twenty-eight icons demand attention in a busy scene.",
    () =>
      dotTitle(111, D.time, 88) +
      mid(320, 164, D.date + "    ·    " + D.temp, 25, 0.84),
    ({ n, i, label, icon, sub }) =>
      dotTitle(n === 28 ? 105 : 189, label, 62) +
      many(n, (j) => {
        let x = 320 + ((j % 7) - (Math.min(n, 7) - 1) / 2) * 76,
          y = n === 28 ? 174 + Math.floor(j / 7) * 70 : 257;
        return (
          I(icon(j), x, y, j === i ? 50 : 32, j === i ? 1 : 0.68) +
          (i === j ? many(3, (k) => C(x - 9 + k * 9, y + 32, 2.7)) : "")
        );
      }) +
      mid(320, n === 28 ? 450 : 351, sub, 25, 0.84),
    (ic, b, m, s, t) =>
      (t != null
        ? many(13, (j) =>
            many(Math.ceil(level(j, t) * 5), (k) =>
              C(260 + j * 10, 143 - k * 10, 3),
            ),
          )
        : I(ic, 320, 115, 46)) +
      (b.length > 15
        ? down(320, 215, b, 36, 535, 1, "middle")
        : dotTitle(253, b, 75)) +
      mid(320, 342, m + (s ? "  ·  " + s : ""), 26, 0.85),
  );
  const prose = (x, y, v, z, o = 1) => T(x, y, v, fit(v, z, 539), o);
  make(
    "In Passing",
    "Inter",
    400,
    CAT,
    "The glasses speak in short sentences. Turn the ring to change just the object of the sentence, then tap to do what it says.",
    "Reading an intent without decoding icons.",
    "No preview of distant choices.",
    () =>
      mid(320, 368, "It’s " + D.time + ".", 48) +
      mid(320, 418, D.ev + " in " + D.evIn + ".", 29, 0.85),
    ({ label, kind, sub, n, i, ic }) =>
      prose(
        62,
        171,
        kind === "Apps" ? "Open" : kind === "Running" ? "Return to" : "Choose",
        34,
        0.73,
      ) +
      prose(58, 258, label + ".", 77) +
      I(ic, 78, 320, 31) +
      prose(
        108,
        329,
        kind === "Running"
          ? sub
          : kind === "Menu"
            ? pad(i) + " / " + pad(n - 1)
            : sub + "   ·   " + pad(i) + " / " + pad(n - 1),
        25,
        0.8,
      ),
    (ic, b, m, s, t) =>
      prose(60, 145, m + (s ? "  ·  " + s : ""), 29, 0.8) +
      down(57, 224, b, b.length > 15 ? 43 : 70, 539) +
      (t != null ? pulse(101, 388, t) : I(ic, 80, 388, 43)),
  );
  const stepX = (k) => Math.max(-2, Math.min(2, k)) * 62;
  make(
    "Incline",
    "Space Grotesk",
    700,
    AZ,
    "Time climbs from hour to minute. Apps follow the same diagonal with the current step expanding to show its name.",
    "Reading scroll direction from position alone.",
    "The smaller steps depend on icon recognition.",
    () =>
      T(150, 428, clock[0], 77) +
      T(265, 376, clock[1], 77) +
      T(386, 329, D.temp, 36, 0.84) +
      T(386, 369, D.date, 23, 0.76),
    ({ each, sub }) =>
      each(2.7, (k, l, ic, j) => {
        let x = 222 + stepX(k),
          y = 237 - shift(k, 94, 62),
          o = fall(k, 0.72, 0.14);
        return (
          mono(x - 39, y + 8, pad(j), 21, o, "end") +
          I(ic, x, y, mix(k, 50, 32), o) +
          (k > -0.5 && k <= 0.5
            ? T(x + 42, y + 15, l, fit(l, 47, 305)) +
              T(x + 43, y + 51, sub, 22, 0.78, "start", 500)
            : "")
        );
      }),
    (ic, b, m, s, t) =>
      (t != null ? pulse(98, 348, t) : I(ic, 103, 348, 57)) +
      up(162, 288, b, b.length > 15 ? 34 : 55, 443) +
      T(164, 343, m, 25, 0.8, "start", 500) +
      mono(165, 383, s),
  );
  const hand = (x, y, r, a, len, o = 1, w = 3) =>
    L(...pt(x, y, r, a), ...pt(x, y, r + len, a), o, w);
  const scale = (x, y, r, start, end, n) =>
    many(n + 1, (j) =>
      hand(
        x,
        y,
        r,
        start + ((end - start) * j) / n,
        j % 5 ? 5 : 13,
        j % 5 ? 0.59 : 1,
        2,
      ),
    );
  make(
    "Calibre",
    "Geist",
    400,
    alpha,
    "A hand on a small open dial points to the time. In the launcher a longer hand points straight at the selected app, like a watch crown turning a minute hand.",
    "Precise positional feedback with large readable labels.",
    "The hand has to jump back at the alphabet wrap.",
    () =>
      scale(211, 96, 42, -180, 180, 60) +
      hand(211, 96, 0, 231, 26, 1, 5) +
      hand(211, 96, 0, 162, 38) +
      C(211, 96, 4) +
      T(295, 104, D.time, 53) +
      T(298, 140, D.date, 23, 0.8),
    ({ n, v, i, each, sub, label }) => {
      let a =
          -54 +
          (108 * Math.max(0, Math.min(n - 1, v - Math.round(v) + i))) / (n - 1),
        x = 81,
        y = 240;
      return (
        scale(x, y, 153, -54, 54, 30) +
        hand(x, y, 0, a, 141, 1, 4) +
        C(x, y, 7) +
        I(ICON[label] || MENU[i][1], ...pt(x, y, 203, a), 42) +
        T(321, 246, label, fit(label, 42, 295), 1, "start", 500) +
        T(323, 291, sub, 24, 0.8) +
        mono(322, 186, pad(i) + " / " + n)
      );
    },
    (ic, b, m, s, t, p) =>
      scale(109, 240, 54, -150, 150, 30) +
      (t != null ? pulse(111, 240, t, 7) : I(ic, 109, 240, 48)) +
      (p ? A(109, 240, 77, -150, -150 + 300 * p, 1, 4) : "") +
      up(217, 251, b, b.length > 15 ? 34 : 50, 392) +
      T(218, 304, m, 24, 0.84) +
      mono(219, 347, s),
  );
  const swell = (x, y, n, g, h, t, p = 0.5) =>
    many(n, (j) => {
      let u = j - (n - 1) / 2,
        d = j - p * (n - 1),
        a = t == null ? 3 + h * Math.exp((-d * d) / 24) : level(j, t) * h;
      return L(x + u * g, y - a, x + u * g, y + a, fall(d / 8, 0.74, 0.14), 3);
    });
  make(
    "Amplitude",
    "Geist",
    600,
    AZ,
    "A pulse divides hours from minutes. The app strip magnifies one symbol above a pulse that tracks your position and listening turns it into a voice meter.",
    "Fast scrubbing with a fixed centre of focus.",
    "The wave and icons take more light than plain type.",
    () =>
      T(231, 406, clock[0], 72, 1, "end") +
      swell(320, 380, 19, 7, 30) +
      T(409, 406, clock[1], 72) +
      mid(320, 450, D.date, 22, 0.78),
    ({ each, label, sub, i, n }) =>
      mid(320, 151, label, 53) +
      each(3.8, (k, l, ic) =>
        I(
          ic,
          320 + shift(k, 104, 68),
          235,
          mix(k, 73, 34),
          fall(k, 0.73, 0.11),
        ),
      ) +
      swell(320, 314, 29, 7, 14, null, i / (n - 1)) +
      mid(320, 376, sub, 26, 0.8),
    (ic, b, m, s, t, p) =>
      mid(320, 121, m, 26, 0.8) +
      up(320, 253, b, b.length > 15 ? 39 : 64, 551, 1, "middle") +
      swell(320, 329, 33, 8, 27, t, p || 0.5) +
      (s ? mid(320, 407, s, 25) : ""),
  );
  const credits = (x, y, a, b) =>
    T(x - 13, y, a, 23, 0.74, "end") + T(x + 13, y, b, 25);
  make(
    "Byline",
    "Roboto",
    300,
    CAT,
    "Each line pairs a role with a name, like film credits. Scroll to bring a name to the bright line and see its category or live activity alongside.",
    "Comparing all three live activities without switching.",
    "Two columns leave less room for very large names.",
    () =>
      T(281, 84, "Now", 23, 0.78, "end") +
      T(307, 84, D.time, 51, 1, "start", 400) +
      credits(294, 121, D.evAt, D.ev) +
      credits(294, 162, "Outside", D.temp + " " + D.sky),
    ({ each, kind }) =>
      each(3.6, (k, l, ic, j) => {
        let y = 250 + shift(k, 74, 48),
          o = fall(k, 0.69, 0.09),
          a =
            kind === "Running"
              ? FACT[l]
              : kind === "Apps"
                ? CATS.find((c) => c[1].includes(l))[0]
                : pad(j);
        return (
          (kind === "Apps" &&
          Math.abs(k) > 0.5 &&
          CATS.find((c) => c[0] === a)[1][0] !== l
            ? mono(220, y, pad(j), 20, o, "end")
            : T(220, y, a, fit(a, 24, 187), Math.max(o, 0.69), "end")) +
          T(260, y, l, fit(l, mix(k, 51, 28), 350, 400), o, "start", 400) +
          (k > -0.5 && k <= 0.5 ? C(240, y - 9, 5) : "")
        );
      }),
    (ic, b, m, s, t) =>
      T(220, 202, m, fit(m, 24, 193), 0.8, "end") +
      down(259, 202, b, b.length > 15 ? 34 : 48, 350, 1, "start", 1.17, 400) +
      (t != null ? pulse(178, 258, t) : I(ic, 201, 258, 37)) +
      T(220, 321, s, 25, 0.8, "end"),
  );
}
