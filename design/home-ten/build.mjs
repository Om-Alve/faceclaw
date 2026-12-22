// Builds a self-contained page: fonts, the app's own icons, a photo and the design sets.
// TEMPLATE=kit/gallery.html builds the standalone website instead of the single-design page.
// Usage: node build.mjs <out.html> <set> [<set> ...]   where <set> is sets/<set>.js
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), [out, ...sets] = process.argv.slice(2);
const fonts = path.join(here, "fonts"), photo = path.join(here, "kit/photo.jpg");
const TITLE = { claude: "Claude", astra: "Astra", gemini: "Gemini Neon", inspired: "Inspired" };
const b64 = (f) => fs.readFileSync(f).toString("base64");
const FACES = { geist4: ["Geist", 400], geist5: ["Geist", 500], geist6: ["Geist", 600], gmono5: ["Geist Mono", 500], sg5: ["Space Grotesk", 500], sg7: ["Space Grotesk", 700], doto9: ["Doto", 900],
  mont3: ["Montserrat", 300], mont4: ["Montserrat", 400], inter3: ["Inter", 300], inter4: ["Inter", 400], rob3: ["Roboto", 300], rob4: ["Roboto", 400] };
const css = Object.entries(FACES).map(([f, [n, w]]) => `@font-face{font-family:"${n}";font-weight:${w};src:url(data:font/woff2;base64,${b64(path.join(fonts, f + ".woff2"))})}`).join("\n");
const src = fs.readFileSync(path.join(here, "../../app/graphics/icons.ts"), "utf8"); const icons = {};
for (const m of src.matchAll(/^\s{2}"?([a-z0-9-]+)"?:\s*\n?\s*'(<svg[^']+<\/svg>)'/gm)) icons[m[1]] = m[2];
icons.left = '<svg viewBox="0 0 24 24" fill="none"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v6"/></svg>';
icons.x = '<svg viewBox="0 0 24 24" fill="none"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const js = fs.readFileSync(path.join(here, "kit/lib.js"), "utf8") + "\nconst SETS = [];\n" + sets.map((n) => `{ const DESIGNS = [], add = (d) => DESIGNS.push(d);\n${fs.readFileSync(path.join(here, "sets", n + ".js"), "utf8")}\nSETS.push({ name: ${JSON.stringify(TITLE[n] || n)}, designs: DESIGNS }); }`).join("\n");
const symbols = Object.keys(icons).map((n) => icons[n].replace(/<svg([^>]*)>/, (_, a) => `<symbol id="i-${n}"${a} ${/fill="none"/.test(a) ? 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"'}>`).replace("</svg>", "</symbol>").replace(/#fff(fff)?\b/gi, "currentColor")).join("");
const html = fs.readFileSync(path.join(here, process.env.TEMPLATE || "kit/page.html"), "utf8").replace("/*FONTS*/", () => css).replace("<!--SYMBOLS-->", () => symbols).replace("/*PHOTO*/", () => `data:image/jpeg;base64,${b64(photo)}`).replace("/*DESIGNS*/", () => js);
fs.writeFileSync(path.resolve(out), html); console.log(out, html.length, "bytes");
