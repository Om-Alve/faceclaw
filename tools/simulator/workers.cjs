// NativeScript Worker boundary. Keep each bundle's global and module state
// separate but share the deterministic timers and native preview target.
module.exports = function workers(app, bundle, load) {
  const bundled = new Set(["blocks", "freecell", "minesweeper", "pinball", "flappy", "navigate"]);
  return class Worker {
    constructor(file) {
      const name = file.slice(2).split("-app.worker")[0];
      const send = (data) => queueMicrotask(() => this.onmessage?.({ data }));
      if (bundled.has(name)) {
        const scope = { isAndroid: true, postMessage: send, close: () => this.terminate() };
        this.ready = bundle({ entryPoints: [`app/apps/${name}/${name}-app.worker.ts`] }).then((result) => {
          new Function("global", "require", result.outputFiles[0].text)(scope, load);
          this.receive = (data) => scope.onmessage({ data });
        });
        app.work.push(this.ready);
      } else {
        const windows = new Map();
        this.receive = (m) => {
          if (m.type === "open-window") windows.set(m.windowId, m);
          if (m.type === "input" && m.event.type === "double-click")
            send({ type: "yield-focus", windowId: m.windowId });
          if (!["render", "open-window", "resize-window"].includes(m.type)) return;
          const win = windows.get(m.windowId);
          const display = app.controller.previewTarget;
          const surface = display?.surfaces.get(win?.surfaceId);
          if (!surface) return;
          const { width, height } = surface;
          const image = new app.GrayImage(width, height, 0);
          const font = app.getDefaultSmallFont();
          const label = win.title + " · Worker unavailable";
          image.drawText(
            font,
            Math.round((width - font.measureText(label)) / 2),
            Math.round((height - font.lineHeight) / 2),
            label,
            255,
          );
          void display.submitSurfaceFrame(win.surfaceId, image.to8bppBuffer(), { x: 0, y: 0, width, height });
        };
        send({ type: "worker-ready" });
      }
    }
    postMessage(m) {
      queueMicrotask(() => this.receive?.(m));
    }
    terminate() {
      this.receive = null;
      this.onmessage = null;
    }
  };
};
