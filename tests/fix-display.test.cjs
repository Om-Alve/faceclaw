const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("../tools/simulator/runtime.cjs");

let sim;
async function fresh(style) {
  sim ??= await boot();
  sim.set("display.interface", style);
  sim.shell.sleep();
  sim.shell.wake("sidebar");
  await sim.clock.tickAsync(300);
  return sim;
}

for (const style of ["stereo", "classic"]) {
  test(style + " notifications require an unlocked display", async () => {
    const { controller, shell, fixtures } = await fresh(style);
    const store = shell.getBackgroundTasks();
    const task = store.createTask({ task: "Check", status: "running", source: "hermes-interaction", background: true });
    store.markCompleted(task.id, "Done");
    const preview = controller.previewTarget;
    const phase = controller.phase;
    const card = { id: "result", title: "Check", lines: ["Done"], taskId: task.id };
    const app = { key: "alert", createLayer: () => ({}) };
    fixtures.post({ key: "mail", title: "Mail", text: "Hello" });
    try {
      for (const mode of ["preview", "connected", "offline"]) {
        controller.previewTarget = mode === "preview" ? preview : null;
        controller.phase = mode === "connected" ? "connected" : "disconnected";
        for (const locked of [true, false]) {
          controller.glassesLocked = locked;
          const allowed = !locked && mode !== "offline";
          for (const post of [() => controller.popUpAndroidNotification("mail"),
            () => shell.showHermesResult(card), () => shell.postAppNotification(app)]) {
            shell.sleep();
            post();
            assert.equal(shell.isScreenOn(), allowed, mode + " locked=" + locked);
            assert.equal(shell.hasOverlay(), allowed);
            assert.equal(store.get(task.id).unread, true);
            shell.sleep();
            shell.wake("sidebar");
            post();
            assert.equal(shell.hasOverlay(), allowed);
          }
        }
      }
    } finally {
      controller.previewTarget = preview;
      controller.phase = phase;
      controller.glassesLocked = false;
      store.markRead(task.id);
      fixtures.remove("mail");
    }
  });
}

for (const style of ["stereo", "classic"]) {
  test(style + " the idle deadline waits only for the last timed popup", async () => {
    const { controller, shell, clock, fixtures } = await fresh(style);
    await controller.launchApp("calendar");
    shell.noteUserActivity();
    await clock.tickAsync(shell.config.getScreenTimeoutMs() - 1500);
    fixtures.post({ key: "first" });
    fixtures.post({ key: "second" });
    await clock.tickAsync(2000);
    shell.applyScreenTimeout();
    assert.ok(shell.hasOverlay());
    await clock.tickAsync(27000);
    shell.applyScreenTimeout();
    assert.ok(shell.hasOverlay());
    await clock.tickAsync(2000);
    shell.applyScreenTimeout();
    assert.equal(shell.isScreenOn(), false);
    fixtures.remove("first");
    fixtures.remove("second");
  });
}

for (const flag of ["isVoiceCapturing", "keepsScreenOn"]) {
  test(flag + " holds the lens on only while the window is visible", async () => {
    for (const style of ["classic", "stereo"]) {
      const { controller, shell, clock } = await fresh(style);
      await controller.launchApp("calendar");
      const window = shell.foregroundWindow();
      const original = window[flag];
      window[flag] = () => true;
      try {
        const idle = shell.config.getScreenTimeoutMs() + 1000;
        await clock.tickAsync(idle);
        shell.applyScreenTimeout();
        assert.equal(shell.isScreenOn(), true);
        shell.yieldFocusToSidebar();
        await clock.tickAsync(idle);
        shell.applyScreenTimeout();
        assert.equal(shell.isScreenOn(), style === "classic");
        assert.equal(window[flag](), true);
      } finally {
        window[flag] = original;
      }
    }
  });
}

test("Stereo mirror taps open the glance task and still select wheel icons", async () => {
  const { controller, shell, clock } = await fresh("stereo");
  const store = shell.getBackgroundTasks();
  const task = store.createTask({ task: "Weather", status: "running", source: "hermes-interaction", background: true });
  store.markCompleted(task.id, "Sunny");
  assert.equal(shell.taskLine().taskId, task.id);
  await controller.handleMirrorTouch("tap", 0.5, 0.5);
  assert.equal(shell.stack.layers.at(-1).constructor.name, "ActivityLayer");
  assert.equal(store.get(task.id).unread, false);
  await fresh("stereo");
  await controller.injectSyntheticRingInput("scroll-down", "ring");
  await clock.tickAsync(700);
  assert.equal(shell.stereoHome().view, "running");
  const target = shell.windowAtSidebarPoint(320, 240);
  assert.ok(target);
  await controller.handleMirrorTouch("tap", 0.5, 0.5);
  assert.equal(shell.getFocus(), "window");
  assert.equal(shell.foregroundWindow().windowId, target.windowId);
});
