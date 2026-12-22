const { boot } = require("./runtime.cjs");
const gestures = {
  tap: "click",
  "double-tap": "double-click",
  hold: "long-press-start",
  release: "long-press-release",
  "tap-then-hold": "short-then-long-press",
};
const inputs = [
  ...Object.keys(gestures),
  "scroll-up",
  "scroll-down",
  "swipe-up",
  "swipe-down",
  "swipe-left",
  "swipe-right",
  "tilt",
  "lower",
  "wakeword",
  "sleep",
];
async function session() {
  const { app, controller, shell, clock, fixtures, set, cursor: readCursor } = await boot();
  const display = controller.previewTarget;
  function state() {
    const foreground = shell.foregroundWindow()?.windowId ?? null;
    const cursor = readCursor();
    const item = cursor?.selectedItem;
    const voice = shell.activeVoiceLayer;
    return {
      time: new Date().toISOString(),
      screenOn: shell.isScreenOn(),
      focus: shell.getFocus(),
      foreground,
      windows: shell.getWindows().map(({ windowId, appId, title }) => ({ windowId, appId, title })),
      contextMenu: !!shell.foregroundWindow()?.contextMenuOpen?.(),
      overlays: shell.stack.layers.slice(1).map((l) => l.constructor.name),
      selection: {
        window: shell.selectedIndex,
        index: cursor?.cursorIndex ?? cursor?.selectedIndex ?? null,
        label: typeof item?.label === "string" ? item.label : null,
      },
      // Stereo's view while the shell has focus: "glance" or "running".
      home: shell.isScreenOn() ? shell.stereoHome()?.view ?? null : null,
      glanceVisible: controller.glance.isVisible(),
      notifications: fixtures.keys(),
      batteries: { ...shell.getBatteryLevels(), phone: fixtures.phone.battery },
      voice: voice ? { phase: voice.phase, text: voice.finalizedText } : null,
    };
  }
  async function step(action) {
    if (typeof action === "string") action = { input: action };
    const { input, wait = 0, post, remove, transcript, level, settings, batteries, time, launch } = action;
    for (const key of Object.keys(action))
      if (
        ![
          "input",
          "wait",
          "post",
          "remove",
          "transcript",
          "level",
          "settings",
          "batteries",
          "time",
          "launch",
          "capture",
          "assert",
        ].includes(key)
      )
        throw Error("Unknown step key " + key);
    if (time) {
      const date = new Date(time.length === 5 ? new Date().toISOString().slice(0, 11) + time + "Z" : time);
      if (!Number.isFinite(+date)) throw Error("Invalid time");
      clock.setSystemTime(date);
    }
    if (settings) for (const [key, value] of Object.entries(settings)) set(key, value);
    if (batteries) {
      const { phone, ...rest } = batteries;
      if (phone !== undefined) fixtures.phone.battery = phone;
      shell.setBatteryLevels(rest);
    }
    if (settings || time || batteries) {
      shell.foregroundWindow()?.requestRender();
      controller.requestShellRender();
      if (controller.glance.isVisible()) controller.glance.requestRender();
    }
    if (post) fixtures.post(post);
    if (remove) fixtures.remove(remove);
    if (launch) await controller.launchApp(launch);
    if (input) {
      if (!inputs.includes(input)) throw Error("Unknown input " + input);
      if (input === "sleep") {
        controller.glance.dismiss();
        shell.sleep();
      } else if (input === "tilt" || input === "lower") {
        const up = input === "tilt";
        await controller.handleInputEvent({
          kind: up ? "display-wake" : "sys-event",
          eventType: up ? app.OsEventTypeList.HEAD_UP_EVENT : app.OsEventTypeList.HEAD_DOWN_EVENT,
          eventSource: 0,
          containerName: "",
          systemExitReasonCode: 0,
          frameId: 0,
        });
      } else
        await controller.injectSyntheticRingInput(
          gestures[input] ?? input,
          input.startsWith("swipe") ? "watch" : "ring",
        );
    }
    if (level !== undefined) fixtures.level(level);
    if (transcript !== undefined) fixtures.transcript(transcript);
    if (!Number.isFinite(wait) || wait < 0) throw Error("Invalid wait");
    // Flush asynchronous launches before advancing game timers.
    await clock.tickAsync(0);
    await Promise.all(app.work.splice(0));
    await clock.tickAsync(wait);
    return state();
  }
  return { step, state, png: () => display.png() };
}
module.exports = { session, inputs };
