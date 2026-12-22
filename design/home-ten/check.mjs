// Renders contact sheets of one set to PNG: one row pair (8 screens) per design, two designs per sheet.
// Usage: node check.mjs <set> <outDir> [photo|stress]   ("photo": over a real scene; "stress": other selections, long names, mid-scroll)
import fs from "node:fs"; import path from "node:path"; import { execFileSync, spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), [set, dir, mode = ""] = process.argv.slice(2), out = path.resolve(dir); fs.mkdirSync(out, { recursive: true });
const STRESS = `[["running", { run: 2 }], ["running", { run: 1 }], ["drawer", { sel: d.order.indexOf("Minesweeper") }], ["drawer", { sel: d.order.indexOf("Notifications") + 28 }], ["drawer", { sel: 10.5 }], ["app", { app: "Terminal" }], ["app", { app: "Teleprompter" }], ["menu", { menu: 3 }]]`;
const page = path.join(out, set + ".html"); execFileSync("node", [path.join(here, "build.mjs"), page, set], { stdio: "inherit" });
const sheet = path.join(out, set + "-sheet.html");
fs.writeFileSync(sheet, fs.readFileSync(page, "utf8").replace("start();\n</script>", `(async () => { await start(); const n = +location.hash.slice(1), D = SETS[0].designs.slice(n, n + 2), defs = document.querySelector("svg").outerHTML;
document.body.innerHTML = defs + '<div class="${mode === "photo" ? "photo" : ""}" style="display:grid;grid-template-columns:repeat(4,480px);gap:6px;background:#444">' + D.flatMap((d) => ${mode === "stress" ? STRESS : "SCREENS.map(([k]) => [k, {}])"}.map(([k, o]) => '<div class="lens" style="border-radius:0">' + svg(draw(d, k, { ...fresh(), ...o })) + "</div>")).join("") + "</div>"; })().catch((e) => { document.body.innerHTML = '<pre style="color:red;font-size:30px;white-space:pre-wrap">' + e.stack + "</pre>"; });\n</script>`));
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
for (let n = 0; n < 10; n += 2) { const png = path.join(out, `${set}-${n + 1}-${n + 2}.png`);
  spawnSync(chrome, ["--headless=new", `--user-data-dir=${path.join(out, ".chrome")}`, "--hide-scrollbars", "--window-size=1938,1456", "--virtual-time-budget=4000", `--screenshot=${png}`, `file://${sheet}#${n}`], { timeout: 40000 }); console.log(png, fs.existsSync(png)); }
