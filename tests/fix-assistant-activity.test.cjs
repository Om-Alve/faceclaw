const test = require("node:test");
const assert = require("node:assert/strict");
const { loader } = require("./helpers/load-typescript.cjs");

function page() {
  let tick;
  const listeners = new Set();
  const tasks = [{ id: "one", task: "Find flights", summary: "Flights", status: "completed", hermesSessionId: "sid" }];
  const store = {
    markAllRead() {}, list: () => tasks, get: id => tasks.find(t => t.id === id),
    runningCount: () => tasks.filter(t => t.status === "running").length,
    onChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  const shell = {
    getBackgroundTasks: () => store, isAssistantAvailable: () => true,
    getAssistantConversations: () => ({ current: () => ({}), title: () => "Chat", onChanged: () => () => {} }),
    followUpBackgroundTask: () => false, sendToAssistant: () => assert.fail("wrong conversation"),
    resolvePendingDelegation: () => false, retryBackgroundTask: () => false,
  };
  class Observable {
    notifyPropertyChange() {}
    set(key, value) { this[key] = value; }
  }
  const load = loader({ setInterval(fn) { tick = fn; return 1; }, clearInterval() { tick = undefined; } }, {
    "@nativescript/core": { Observable }, "../ui/shell/shell": { shell },
    "../assistant/models": { assistantModelLabel: () => "Hermes" },
    "../ui/dashboard-settings": { assistantBackendSetting: { get: () => "direct" } },
  });
  const { AssistantActivityViewModel } = load("app/phone-ui/assistant-activity-view-model.ts");
  return { vm: new AssistantActivityViewModel(), shell, tasks, listeners, load, tick: () => tick() };
}

test("failed follow-up keeps the draft, clearing the task never redirects it", () => {
  const { vm, tasks } = page();
  vm.taskRows[0].onContinueTap();
  vm.draft = "Book the second";
  vm.onSendTap();
  assert.equal(vm.draft, "Book the second");
  assert.ok(vm.statusText);
  tasks.pop();
  vm.refresh();
  assert.equal(vm.targetBannerVisibility, "collapse");
  vm.onSendTap();
  assert.equal(vm.draft, "Book the second");
  assert.match(vm.statusText, /unavailable|removed/i);
});

test("failed phone task actions give feedback", () => {
  for (const action of ["onConfirmTap", "onBackgroundTap", "onRetryTap"]) {
    const { vm } = page();
    vm.taskRows[0][action]();
    assert.ok(vm.statusText);
  }
});

test("loaded reattaches after suspend without duplicating subscriptions", () => {
  const { vm, listeners, load } = page();
  const events = load("app/phone-ui/assistant-activity-page.ts");
  const args = { object: { bindingContext: vm } };
  events.unloaded(args);
  assert.equal(listeners.size, 0);
  events.loaded(args);
  events.loaded(args);
  assert.equal(listeners.size, 1);
});

test("elapsed time ticks preserve both lists and their rows", () => {
  const { vm, tasks, tick } = page();
  Object.assign(tasks[0], { status: "running", startedAtMs: Date.now() });
  vm.refresh();
  const rows = vm.taskRows, row = rows[0], transcript = vm.transcriptRows;
  tasks[0].startedAtMs -= 5000;
  tick();
  assert.equal(vm.taskRows, rows);
  assert.equal(vm.taskRows[0], row);
  assert.equal(vm.transcriptRows, transcript);
  assert.match(row.meta, /5s/);
});
