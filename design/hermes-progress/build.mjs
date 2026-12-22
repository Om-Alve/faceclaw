// Builds page.html: the five ways, each drawn on the lens at the glance's real layout.
import { readFileSync, writeFileSync } from "node:fs";
import { ways, shared } from "./ways.mjs";
const font = readFileSync(new URL("../home-ten/fonts/mont4.woff2", import.meta.url)).toString("base64");
const lens = ([caption, svg]) => `<figure><svg viewBox="0 0 640 430" role="img" aria-label="${caption}">${svg}</svg><figcaption>${caption}</figcaption></figure>`;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Mont;src:url(data:font/woff2;base64,${font})}
section{margin:0 0 40px}h2{font-size:20px;line-height:1.3;margin:0 0 4px;font-weight:600}p{margin:0 0 14px;line-height:1.5;max-width:64ch}
.good{color:var(--muted-foreground);font-size:14px;margin:12px 0 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:14px}
figure{margin:0}svg{display:block;width:100%;background:#000;border-radius:var(--radius)}figcaption{font-size:13px;color:var(--muted-foreground);margin-top:6px}
svg text{font-family:Mont,sans-serif;fill:#28ff5a}svg{color:#28ff5a}
@media (prefers-reduced-motion:no-preference){.rip{animation:rip 3s ease-in-out infinite;transform-box:fill-box;transform-origin:center}@keyframes rip{50%{transform:scale(1.09) rotate(24deg)}}}
</style>
<section><h2>The same in all five</h2><p>${shared.text}</p><div class="grid">${shared.lenses.map(lens).join("")}</div></section>
${ways.map((w, i) => `<section><h2>${i + 1}. ${w.name}</h2><p>${w.text}</p><div class="grid">${w.lenses.map(lens).join("")}</div><p class="good"><b>Best at:</b> ${w.good}<br><b>Weak at:</b> ${w.weak}</p></section>`).join("\n")}`;
writeFileSync(new URL("page.html", import.meta.url), html);
console.log(html.length);
