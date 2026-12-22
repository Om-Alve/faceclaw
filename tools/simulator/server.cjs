const http = require("node:http");
const fs = require("node:fs");
// The app clock is virtual. The HTTP driver alone reads host monotonic time.
const hostMillis = () => Number(process.hrtime.bigint() / 1000000n);
const { session } = require("./session.cjs");
const host = "127.0.0.1",
  port = Number(process.env.PORT || 4173);
const origin = "http://" + host + ":" + port;
async function serve() {
  const sim = await session();
  const page = fs.readFileSync(__dirname + "/index.html");
  let last = hostMillis(),
    queue = Promise.resolve();
  http
    .createServer(async (req, res) => {
      try {
        if (req.headers.host !== host + ":" + port) throw Error("Invalid host");
        if (req.url === "/" && req.method === "GET")
          return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
        if (
          req.url !== "/step" ||
          req.method !== "POST" ||
          req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json"
        )
          throw Error("Invalid request");
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8192) throw Error("Request too large");
        }
        const action = JSON.parse(body);
        if (
          Object.keys(action).some(
            (key) => !["input", "transcript", "batteries", "post", "remove", "time"].includes(key),
          )
        )
          throw Error("Unknown control");
        async function render() {
          const now = hostMillis();
          const maxCatchUpMs = 60000;
          const wait = Math.min(maxCatchUpMs, now - last);
          last = now;
          await sim.step({ wait });
          const state = await sim.step(action);
          const png = sim.png().toString("base64");
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ state, png }));
        }
        const work = queue.then(render);
        queue = work.catch(() => {});
        await work;
      } catch (e) {
        console.error(e);
        res.writeHead(400).end(e.message);
      }
    })
    .listen(port, host, () => console.log(origin));
}
serve().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
