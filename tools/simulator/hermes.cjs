// Hermes as the simulator has it: the app's own client (app/native/hermes.ts)
// with its connection replaced. `requests` holds what the app sent, oldest
// first; whoever drives the simulator answers.
const path = require("node:path");

module.exports = async function hermes(bundle) {
  const requests = [];
  const openSseRequest = (url, body, headers, listener) => {
    const event = (value) => listener.onLine(`data: ${typeof value === "string" ? value : JSON.stringify(value)}`);
    const request = {
      body: JSON.parse(body),
      session: headers["X-Hermes-Session-Id"],
      cancelled: false,
      text: (content) => event({ choices: [{ index: 0, delta: { content } }] }),
      tool: (tool, status = "running") => event({ tool, status, label: tool, toolCallId: tool }),
      done() {
        event("[DONE]");
        listener.onComplete();
      },
      fail: (message) => listener.onFailure(message),
    };
    requests.push(request);
    return { cancel: () => (request.cancelled = true) };
  };
  const result = await bundle({
    stdin: { contents: `export * from "./hermes"`, resolveDir: path.resolve("app/native") },
    external: ["./sse"],
  });
  const mod = { exports: {} };
  new Function("module", "require", result.outputFiles[0].text)(mod, () => ({ openSseRequest }));
  return { requests, native: { ...mod.exports } };
};
