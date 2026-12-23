// Builds page.html, the five ways as working lenses, and examples.html, ten composed cards. `node build.mjs --sheet` builds sheet.html, every state side by side.
import { readFileSync, writeFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8"), b64 = (f) => readFileSync(new URL(f, import.meta.url)).toString("base64");
const sheet = process.argv.includes("--sheet");
const style = `@font-face{font-family:Mont;src:url(data:font/woff2;base64,${b64("font.woff2")})}
:root{--view:url(data:image/jpeg;base64,${b64("../home-ten/kit/photo.jpg")})}
.lens{position:relative;background:#000;border-radius:var(--radius);overflow:hidden;aspect-ratio:4/3;outline-offset:3px;cursor:pointer}.lens:focus-visible{outline:2px solid var(--ring)}
.lens canvas{display:block;width:100%;height:100%}.world .lens{background:var(--view) center/cover}.world .lens canvas{mix-blend-mode:screen}`;
const page = `<!doctype html><meta charset="utf-8"><style>${style}
section{margin:0 0 52px}.top{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin:0 0 28px;font-size:14px;color:var(--muted-foreground)}
h2{font-size:20px;line-height:1.3;margin:0 0 4px;font-weight:600}h2 span{font-weight:400;font-size:14px;color:var(--muted-foreground);margin-left:8px}
p{margin:0 0 14px;line-height:1.5;max-width:66ch}.bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.keys{margin:10px 0 0;align-items:center}.keys em{font-style:normal;font-size:13px;color:var(--muted-foreground);margin-left:4px}
button{font:inherit;font-size:14px;min-height:36px;padding:0 14px;border-radius:var(--radius);border:1px solid var(--border);background:transparent;color:var(--foreground);cursor:pointer}button:hover{background:var(--secondary)}button:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
button[aria-pressed=true]{background:var(--foreground);color:var(--background);border-color:var(--foreground)}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:14px;line-height:1.45;margin:14px 0 0}dt{font-weight:600}dd{margin:0;color:var(--muted-foreground)}
</style><div class="top"><span>Click a lens to use arrow keys, Enter and Escape. The data is made up.</span><button id="world" aria-pressed="false">Over a real view</button></div><main></main>
<script>${read("lens.js")}\n${read("options.js")}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const shows = [];
OPTIONS.forEach((o, n) => {
  let scene = 0, state = o.scenes[0].start;
  const canvas = el("canvas", { width: 1280, height: 960 }), show = player(canvas); canvas.setAttribute("role", "img");
  const paint = (from = 0) => show(o.scenes[scene].view(state), from);
  const send = (e) => { state = o.scenes[scene].input(state, e); paint(typeof e === "number" ? e * 16 : 0); };
  const tabs = o.scenes.map((s, i) => el("button", { textContent: s.name, onclick: () => { scene = i; state = s.start; tabs.forEach((b, j) => b.setAttribute("aria-pressed", j === i)); paint(12); } }));
  tabs.forEach((b, i) => b.setAttribute("aria-pressed", i === 0));
  const lens = el("div", { className: "lens", tabIndex: 0, onclick: () => lens.focus({ preventScroll: true }) }, canvas);
  lens.addEventListener("keydown", (ev) => { const e = { ArrowDown: 1, ArrowUp: -1, Enter: "tap", " ": "tap", Escape: "back" }[ev.key]; if (e !== undefined) { ev.preventDefault(); send(e); } });
  const key = (label, e) => el("button", { textContent: label, onclick: () => send(e) });
  const dl = el("dl"); for (const [a, b] of [["Components", o.parts], ["Best at", o.good], ["Weak at", o.weak]]) dl.append(el("dt", { textContent: a }), el("dd", { textContent: b }));
  document.querySelector("main").append(el("section", {}, el("h2", {}, (n + 1) + ". " + o.name, el("span", { textContent: o.best })), el("p", { textContent: o.text }), el("div", { className: "bar" }, ...tabs), lens,
    el("div", { className: "bar keys" }, key("Scroll up", -1), key("Scroll down", 1), ...(o.noTap ? [] : [key("Tap", "tap"), key("Back", "back")]), el("em", { textContent: o.try })), dl));
  shows.push(paint);
});
document.getElementById("world").onclick = (ev) => ev.currentTarget.setAttribute("aria-pressed", document.body.classList.toggle("world"));
document.fonts.load("40px Mont", "₹→A").then(() => shows.forEach((f) => f()));
</script>`;
const examples = `<!doctype html><meta charset="utf-8"><style>${style}
.top{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin:0 0 20px;font-size:14px;color:var(--muted-foreground)}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,310px),1fr));gap:32px 16px}h2{font-size:15px;line-height:1.35;margin:0 0 8px;font-weight:600}
p{margin:8px 0 0;font-size:13px;color:var(--muted-foreground)}.bar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
button{font:inherit;font-size:13px;min-height:34px;padding:0 11px;border-radius:var(--radius);border:1px solid var(--border);background:transparent;color:var(--foreground);cursor:pointer}button:hover{background:var(--secondary)}button:focus-visible{outline:2px solid var(--ring);outline-offset:2px}button[aria-pressed=true]{background:var(--foreground);color:var(--background)}
</style><div class="top"><span>Tap a card for what you can do about it.</span><button id="world" aria-pressed="false">Over a real view</button></div><main></main>
<script>${read("lens.js")}\n${read("options.js")}\n${read("examples.js")}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const shows = EXAMPLES.map((x, n) => {
  let state = x.start; const canvas = el("canvas", { width: 1280, height: 960 }), show = player(canvas); canvas.setAttribute("role", "img");
  const send = (e) => { state = x.input(state, e); show(x.view(state), typeof e === "number" ? e * 16 : 0); };
  const lens = el("div", { className: "lens", tabIndex: 0, onclick: () => { lens.focus({ preventScroll: true }); send("tap"); } }, canvas);
  lens.addEventListener("keydown", (ev) => { const e = { ArrowDown: 1, ArrowUp: -1, Enter: "tap", " ": "tap", Escape: "back" }[ev.key]; if (e !== undefined) { ev.preventDefault(); send(e); } });
  const key = (label, e) => el("button", { textContent: label, onclick: () => send(e) });
  document.querySelector("main").append(el("section", {}, el("h2", { textContent: (n + 1) + ". \u201c" + x.ask + "\u201d" }), lens, el("div", { className: "bar" }, key("Up", -1), key("Down", 1), key("Tap", "tap"), key("Back", "back")), el("p", { textContent: "Parts: " + x.uses[0].toLowerCase() + x.uses.slice(1) })));
  return () => show(x.view(state));
});
document.getElementById("world").onclick = (ev) => ev.currentTarget.setAttribute("aria-pressed", document.body.classList.toggle("world"));
document.fonts.load("40px Mont", "₹→A").then(() => shows.forEach((f) => f()));
</script>`;
// Every state each scene reaches, and any text that runs off the lens or into other text.
const all = `<!doctype html><meta charset="utf-8"><style>${style} body{background:#444;font:13px sans-serif;color:#fff;margin:8px}main{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}</style><body><main></main><pre></pre>
<script>${read("lens.js")}\n${read("options.js")}\n${read("examples.js")}
OPTIONS.push({ name: "Examples", scenes: EXAMPLES });
document.fonts.load("40px Mont", "₹→A").then(() => { const bad = [];
  const only = new URLSearchParams(location.search).get("n");
  OPTIONS.forEach((o, n) => o.scenes.forEach((s) => { const seen = new Map([[JSON.stringify(s.start), s.start]]), todo = [s.start];
    while (todo.length) { const q = todo.shift(); for (const e of [1, -1, "tap", "back"]) { const r = s.input(q, e), id = JSON.stringify(r); if (!seen.has(id)) { seen.set(id, r); todo.push(r); } } }
    for (const q of seen.values()) { const parts = s.view(q), name = o.name + " / " + s.name + " " + JSON.stringify(q), rects = [], keys = new Set();
      for (const p of parts) { if (keys.has(p.k)) bad.push(name + ": key twice " + p.k); keys.add(p.k); if (p.type !== "text") continue; const w = wide(p.s, p.n.z), x = p.a === "left" ? p.n.x : p.a === "right" ? p.n.x - w : p.n.x - w / 2, r = { s: p.s, x, r: x + w, t: p.n.y - p.n.z * .72, b: p.n.y + p.n.z * .08 };
        if (r.x < 24 || r.r > 612 || r.t < 40 || r.b > 446) bad.push(name + ": off " + p.s); for (const z of rects) if (r.x < z.r + 8 && z.x < r.r + 8 && r.t < z.b && z.t < r.b) bad.push(name + ": hits " + p.s + " / " + z.s); rects.push(r); }
      if (only !== null && +only !== n) continue;
      const c = document.createElement("canvas"); c.width = 640; c.height = 480; const g = c.getContext("2d"); parts.forEach((p) => draw(g, p, p.n)); const d = document.createElement("div"); d.className = "lens"; d.append(c); document.querySelector("main").append(d); } }));
  document.querySelector("pre").textContent = bad.length ? bad.join("\\n") : "All fit."; });
</script>`;
writeFileSync(new URL("page.html", import.meta.url), page); writeFileSync(new URL("examples.html", import.meta.url), examples); if (sheet) writeFileSync(new URL("sheet.html", import.meta.url), all);
console.log(page.length);
