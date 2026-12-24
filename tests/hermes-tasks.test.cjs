// Hermes's tasks on the glasses, end to end in the simulator with a scripted
// Hermes: progress, the hand-off to the background, approvals and results.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loader } = require("./helpers/load-typescript.cjs");
const { boot } = require("../tools/simulator/runtime.cjs");

const HERMES = { "assistant.model": "hermes", "assistant.hermesUrl": "http://hermes.test/v1", "assistant.hermesKey": "key" };
const HAND_OFF_MS = 6000;

const approval = (id, extra = {}) => ({
  kind: "card", id, title: `Send ${id}`, lines: ["Hello"], draftId: `draft-${id}`,
  actions: [{ id: "send", label: "Send" }, { id: "cancel", label: "Cancel" }], ...extra,
});
const drawn = (spec) => "```faceclaw-ui\n" + JSON.stringify(spec) + "\n```";

let sim;
async function fresh() {
  sim ??= await boot(HERMES);
  const { shell, clock, controller, hermes, fixtures } = sim;
  const wait = async (ms) => { await clock.tickAsync(0); await clock.tickAsync(ms); };
  const input = async (gesture, ms = 700) => { await controller.injectSyntheticRingInput(gesture, "ring"); await wait(ms); };
  // Back to a lit glance with no tasks and nothing open.
  for (const request of hermes) if (!request.cancelled && !request.ended) { request.done(); request.ended = true; }
  await wait(100);
  shell.stack.clearToBase();
  const store = shell.getBackgroundTasks();
  for (const task of store.list()) { store.cancelTask(task.id); if (task.surface) store.retireApproval(task.surface); store.markRead(task.id); }
  shell.sleep();
  shell.wake("sidebar");
  await wait(300);
  const ask = async (text) => { shell.sendToAssistant(text); await wait(300); return hermes.at(-1); };
  const finish = async (request, text) => { request.text(text); request.done(); request.ended = true; await wait(900); };
  const top = () => shell.stack.layers.at(-1).constructor.name;
  // A draft's ring starts on Not yet; Send is the one after it.
  const send = async () => { await input("scroll-down"); await input("click"); };
  return { shell, store, wait, input, send, ask, finish, top, fixtures, hermes, atHome: () => shell.stack.isAtBase() && shell.isScreenOn() };
}

test("Hermes's step lines become progress and never reach the reply", () => {
  const { HermesStepFilter, hermesToolStep } = loader({})("app/assistant/hermes-steps.ts");
  // However the stream is cut up.
  for (const size of [1, 3, 7, 1000]) {
    const steps = [];
    const filter = new HermesStepFilter((step) => steps.push(step));
    const stream = "STEP: Looking up your address.\nSent it.\nStep by step it went.\nstep: Checking the chat…\nDone";
    let reply = "";
    for (let at = 0; at < stream.length; at += size) reply += filter.push(stream.slice(at, at + size));
    reply += filter.flush();
    assert.deepEqual(steps, ["Looking up your address", "Checking the chat"]);
    assert.equal(reply, "Sent it.\nStep by step it went.\nDone");
  }
  assert.equal(hermesToolStep("web_search"), "Searching the web");
  assert.equal(hermesToolStep("mcp_something_odd"), "Working on it");
});

test("the status line shows what matters most and counts the rest", () => {
  const { taskLine } = loader({})("app/assistant/task-line.ts");
  const now = 10 * 60_000;
  const task = (id, status, extra = {}) => ({ id, task: id, summary: id, status, unread: true, createdAtMs: 0, updatedAtMs: 0, ...extra });
  const working = task("Find flights", "running", { startedAtMs: now - 3 * 60_000, liveStep: "Comparing prices..." });
  const answer = task("Address", "completed", { resultText: "**Address sent.** It went to your chat." });
  const failed = task("Book table", "failed");
  const waiting = task("w", "completed", { surface: { kind: "card", title: "WhatsApp: Mum", draftId: "d", lines: [] } });
  const line = (...tasks) => { const l = taskLine(tasks, now); return l && [l.state, l.text, l.elapsed, l.more]; };
  assert.equal(line(), null);
  assert.equal(line(task("Read", "completed", { unread: false }), task("Dropped", "cancelled")), null);
  assert.deepEqual(line(working), ["working", "Comparing prices", "3m", 0]);
  assert.deepEqual(line(working, answer), ["answer", "Address sent", "", 1]);
  assert.deepEqual(line(answer, failed, working), ["failed", "Failed: Book table", "", 2]);
  assert.deepEqual(line(answer, failed, waiting, working), ["approval", "Approve: WhatsApp: Mum", "", 3]);
});

test("a message about a card is shown as the choice made, not as sent to Hermes", () => {
  const { formatSurfaceInteraction, formatSurfaceEdit, requestInWords } = loader({})("app/assistant/agent-surface.ts");
  const on = { surfaceId: "a", title: "WhatsApp: You" };
  assert.equal(requestInWords(formatSurfaceInteraction({ ...on, kind: "action", actionId: "send", label: "Send" })), "Send: WhatsApp: You");
  assert.equal(requestInWords(formatSurfaceInteraction({ ...on, kind: "select", index: 1, itemId: "x", label: "8:30 PM" })), "8:30 PM: WhatsApp: You");
  assert.equal(requestInWords(formatSurfaceInteraction({ ...on, kind: "checklist", checked: [], unchecked: [] })), "WhatsApp: You");
  assert.equal(requestInWords(formatSurfaceEdit("Draft", "d1", "say hi")), "Draft: say hi");
  assert.equal(requestInWords("Call Sam"), "Call Sam");
});

test("a long task leaves the view by itself, survives a dark lens and wakes it with the answer", async () => {
  const { shell, wait, ask, finish, input, top, atHome } = await fresh();
  const request = await ask("Send my address to myself");
  request.text("STEP: Looking up your address\n");
  request.tool("terminal");
  await wait(300);
  assert.equal(top(), "AssistantLayer");
  await wait(HAND_OFF_MS);
  assert.ok(atHome());
  assert.deepEqual([shell.taskLine().state, shell.taskLine().text], ["working", "Looking up your address"]);
  shell.sleep();
  await wait(1000);
  assert.equal(request.cancelled, false);
  await finish(request, "Address sent. It is in your chat.");
  assert.equal(shell.isScreenOn(), true);
  assert.equal(top(), "NotificationPopupLayer");
  // Left alone it goes dark again, and the line keeps the answer until it is opened.
  await wait(15_000);
  assert.equal(shell.isScreenOn(), false);
  shell.wake("sidebar");
  assert.equal(shell.taskLine().text, "Address sent");
  await input("click");
  assert.equal(top(), "ActivityLayer");
  assert.equal(shell.taskLine(), null);
});

test("a tap still opens the apps while nothing waits for the wearer", async () => {
  const { shell, wait, ask, input } = await fresh();
  await ask("Research something long");
  await wait(HAND_OFF_MS);
  assert.equal(shell.taskLine().state, "working");
  await input("click");
  assert.equal(shell.foregroundWindow().windowId, "launcher");
  assert.ok(shell.stack.isAtBase());
});

test("an approval wakes the lens and is kept until it is answered", async () => {
  const { shell, store, wait, ask, finish, input, send, top, hermes } = await fresh();
  const request = await ask("Write to Mum");
  await wait(HAND_OFF_MS);
  shell.sleep();
  await finish(request, drawn(approval("Mum")));
  assert.equal(shell.isScreenOn(), true);
  assert.equal(top(), "AgentSurfaceLayer");
  shell.sleep();
  await wait(300);
  shell.wake("sidebar");
  await wait(300);
  assert.equal(shell.taskLine().text, "Approve: Send Mum");
  const sent = hermes.length;
  await input("click", 100);
  assert.equal(top(), "AgentSurfaceLayer");
  await input("click", 100);
  assert.equal(hermes.length, sent, "a second tap right after the first doesn't answer it");
  assert.equal(top(), "AgentSurfaceLayer");
  await wait(1000);
  await send();
  assert.equal(hermes.length, sent + 1);
  assert.equal(store.pendingApprovalCount(), 0);
});

test("a card that appears while the assistant is up is also kept", async () => {
  const { shell, ask, finish, input, top } = await fresh();
  const request = await ask("Write to Dad");
  await finish(request, drawn(approval("Dad")));
  assert.equal(top(), "AgentSurfaceLayer");
  await input("double-click");
  assert.equal(shell.taskLine().text, "Approve: Send Dad");
});

test("a second approval goes over an unanswered one, which can be answered after it", async () => {
  const { shell, wait, input, send, hermes } = await fresh();
  const from = { kind: "hermes", sessionId: "s" };
  shell.showAgentSurface(approval("one", { op: "replace" }), from);
  await wait(1000);
  shell.showAgentSurface(approval("two", { op: "replace" }), from);
  assert.equal(shell.agentSurfaceState().count, 2);
  await wait(1000);
  const sent = hermes.length;
  // Closing the second shows the first again, which must not take a tap meant for it.
  await input("double-click", 100);
  assert.equal(shell.agentSurfaceState().top.id, "one");
  await input("scroll-down", 100);
  await input("click", 100);
  assert.equal(hermes.length, sent);
  await wait(1000);
  await input("click");
  assert.equal(hermes.length, sent + 1);
});

test("what could not be drawn takes no taps, and a double tap still leaves it", async () => {
  const { shell, wait, input, hermes, atHome } = await fresh();
  shell.showAgentSurface(approval("unseen"), { kind: "hermes", sessionId: "s" });
  await wait(1000);
  const sent = hermes.length;
  const failing = () => { shell.sceneFailed(); };
  failing();
  await sim.shell.receiveInput({ type: "click", source: "ring", timestampMs: Date.now() });
  assert.equal(hermes.length, sent);
  failing();
  await input("double-click");
  assert.ok(atHome());
});

test("a notification taken away while it is open doesn't break the view", async () => {
  const { wait, input, fixtures, atHome } = await fresh();
  fixtures.post({ key: "gone", title: "Sam", text: "Hello" });
  await wait(500);
  await input("click");
  fixtures.remove("gone");
  await wait(1000);
  await input("double-click");
  await wait(500);
  if (!atHome()) await input("double-click");
  assert.ok(atHome() || !sim.shell.isScreenOn());
});

test("an approval answered while another task is in view sends the answer and keeps that task running", async () => {
  const { shell, store, wait, ask, send, hermes } = await fresh();
  const running = await ask("Research something long");
  shell.showAgentSurface(approval("mid"), { kind: "hermes", sessionId: "s" });
  await wait(1000);
  const sent = hermes.length;
  await send();
  assert.equal(hermes.length, sent + 1);
  assert.equal(running.cancelled, false);
  assert.equal(store.list().filter((task) => task.status === "running" && task.task === "Research something long").length, 1);
});

test("Retry on a confirmed task that failed asks again for that task, not for a copy", async () => {
  const { shell, store, wait, hermes } = await fresh();
  const pending = shell.registerPendingConfirmation({
    task: "Send an email to Carol", background: false, reason: "Sends a message", sessionId: "s",
    conversationId: shell.getAssistantConversations().current().id, source: "hermes-delegate",
  });
  const count = store.list().length;
  shell.resolvePendingDelegation(pending.taskId, "confirm", true);
  await wait(300);
  const request = hermes.at(-1);
  request.fail("reset");
  request.ended = true;
  await wait(300);
  assert.equal(store.get(pending.taskId).status, "failed");
  const retry = shell.assistantLayer.menu.items.find((row) => row.label === "Retry");
  retry.onSelect();
  await wait(300);
  assert.equal(store.list().length, count);
  assert.equal(store.get(pending.taskId).status, "awaiting_confirmation");
});

test("reopening a card never extends its deadline, even across restart", async () => {
  const { shell, store, wait, input, hermes } = await fresh();
  const task = store.createTask({ task: "Send", status: "running", source: "hermes-interaction",
    conversationId: "", hermesSessionId: "deadline", background: true });
  store.markCompleted(task.id, "", approval("deadline", { expiresInSec: 60 }));
  const saved = JSON.stringify({ tasks: [task] });
  await wait(59000);
  assert.ok(shell.openBackgroundTaskSurface(task.id));
  const count = hermes.length;
  await wait(1100);
  await input("click");
  assert.equal(hermes.length, count);
  assert.equal(store.pendingApprovalCount(), 0);
  assert.equal(shell.openBackgroundTaskSurface(task.id), false);
  const { BackgroundTaskStore } = loader({})("app/assistant/background-tasks.ts");
  assert.equal(new BackgroundTaskStore(undefined, saved, () => task.finishedAtMs + 60000).pendingApprovalCount(), 0);
});

test("busy Hermes keeps the armed confirmation usable until one successful send", async () => {
  const { shell, store, wait, ask, finish, input, hermes } = await fresh();
  const request = await ask("Find a flight");
  const conv = shell.getAssistantConversations().current();
  const pending = shell.registerPendingConfirmation({ task: "Send the booking", background: false, reason: "Message",
    sessionId: conv.session.history().hermesSessionId, conversationId: conv.id, source: "hermes-delegate" });
  shell.showAgentSurface(pending.surface, "confirmation");
  await wait(2000);
  const count = hermes.length;
  await input("click");
  assert.equal(store.get(pending.taskId).status, "awaiting_confirmation");
  assert.equal(shell.agentSurfaceState().top?.id, pending.surface.id);
  assert.equal(shell.resolvePendingDelegation(pending.taskId, "background", false), false);
  assert.match(store.get(pending.taskId).error, /busy|working|running|still/i);
  await finish(request, "Found");
  await wait(5000);
  shell.stack.bringToFront(shell.agentSurfaceLayer);
  await input("click");
  assert.equal(hermes.length, count + 1);
  assert.equal(shell.resolvePendingDelegation(pending.taskId, "confirm"), false);
  assert.equal(shell.agentSurfaceState().count, 0);
});

test("queued speech cannot leak into a new conversation", async () => {
  const { shell, ask, wait, hermes } = await fresh();
  const request = await ask("Research a flight");
  shell.say("And book it");
  request.text("Found");
  request.done();
  request.ended = true;
  await wait(100);
  const count = hermes.length;
  assert.ok(shell.getAssistantConversations().create());
  await wait(6000);
  assert.equal(hermes.length, count);
});

test("Stereo home over AI Chat shows the reply overlay", async () => {
  const { shell, wait, ask, top } = await fresh();
  await sim.controller.launchApp("ai-chat");
  await wait(500);
  shell.yieldFocusToSidebar();
  assert.equal(shell.foregroundWindow().appId, "ai-chat");
  assert.ok(shell.stereoHome());
  await ask("What is the forecast?");
  assert.equal(top(), "AssistantLayer");
});

test("a background dispatch during a turn is recorded as started until it finishes", async () => {
  const { shell, ask, finish, hermes } = await fresh();
  const foreground = await ask("Look up the weather");
  const conv = shell.getAssistantConversations().current();
  const pending = shell.registerPendingConfirmation({ task: "Research tickets", background: true, reason: "Review",
    sessionId: "tickets", conversationId: conv.id, source: "hermes-delegate" });
  assert.ok(shell.resolvePendingDelegation(pending.taskId, "background", false));
  await finish(foreground, "Sunny");
  const history = () => JSON.stringify(conv.session.history().messages);
  assert.doesNotMatch(history(), /finished: Research tickets/);
  assert.match(history(), /started: Research tickets/);
  await finish(hermes.at(-1), "Found tickets");
  assert.match(history(), /finished: Research tickets/);
});

test("an armed Hermes draft and phone follow-up both survive a busy bound session", async () => {
  const { shell, store, ask, wait, input, finish, hermes } = await fresh();
  const running = await ask("Find my tickets");
  const conv = shell.getAssistantConversations().current();
  const task = store.createTask({ task: "Message", status: "running", source: "hermes-interaction",
    conversationId: conv.id, hermesSessionId: conv.session.history().hermesSessionId, background: true });
  store.markCompleted(task.id, "", approval("busy-draft"));
  conv.session.detachToBackground();
  assert.ok(shell.openBackgroundTaskSurface(task.id));
  await wait(1000);
  const count = hermes.length;
  await input("scroll-down");
  await input("click");
  assert.equal(hermes.length, count);
  assert.ok(task.surface);
  let error;
  assert.equal(shell.followUpBackgroundTask(task.id, "What time?", false, reason => { error = reason; }), false);
  assert.match(error, /still working/);
  await finish(running, "Found");
  await wait(5000);
  shell.stack.bringToFront(shell.agentSurfaceLayer);
  await input("click");
  assert.equal(hermes.length, count + 1);
  assert.equal(task.surface, null);
});

test("rebuilding an edited local confirmation respects its original expiry", async () => {
  const { shell, store, wait, hermes } = await fresh();
  const pending = shell.registerPendingConfirmation({ task: "Send it", background: false, reason: "Message",
    sessionId: "edit", conversationId: "", source: "hermes-delegate" });
  await wait(60000);
  store.updatePendingTask(pending.taskId, "Send it tomorrow");
  shell.showAgentSurface(shell.confirmSurface(store.get(pending.taskId)), "confirmation");
  assert.equal(shell.agentSurfaceLayer.top().expiresAtMs, store.get(pending.taskId).approvalExpiresAtMs);
  const count = hermes.length;
  await wait(31000);
  assert.equal(shell.agentSurfaceState().count, 0);
  assert.equal(shell.resolvePendingDelegation(pending.taskId, "background", false), false);
  assert.equal(hermes.length, count);
});

const message = (extra = {}) => ({
  ...approval("priya"), title: "WhatsApp to Priya", to: "Priya", via: "WhatsApp", lines: ["Running ten minutes late.", "Start without me."], armDelayMs: 500, voiceEdit: true, ...extra,
});
const from = { kind: "hermes", sessionId: "s" };
const choices = (shell) => shell.agentSurfaceLayer.top().content.choices;

test("a draft shows its choices with its words, and a tap leaves it for later", async () => {
  const { shell, store, wait, ask, finish, input, top, hermes, atHome } = await fresh();
  const request = await ask("Tell Priya I'm late");
  await finish(request, drawn(message()));
  await wait(1000);
  assert.equal(top(), "AgentSurfaceLayer");
  assert.equal(choices(shell).join(), "Not yet,Send,Change the words,Discard");
  const sent = hermes.length;
  await input("click");
  assert.equal(hermes.length, sent);
  assert.ok(atHome());
  assert.equal(store.pendingApprovalCount(), 1);
  assert.equal(shell.taskLine().text, "Approve: WhatsApp to Priya");
});

test("Change the words listens, and the new version starts at Not yet again", async () => {
  const { shell, wait, input, top, hermes, fixtures } = await fresh();
  shell.showAgentSurface(message(), from);
  await wait(1000);
  await input("scroll-down");
  await input("scroll-down");
  const sent = hermes.length;
  await input("click");
  assert.equal(top(), "VoiceInputLayer");
  fixtures.transcript("Make it twenty");
  await input("click", 1500);
  // An edit is read back before it is applied.
  assert.equal(shell.activeVoiceLayer.sendTargets[0].label, "Apply edit");
  await input("click", 1500);
  assert.equal(hermes.length, sent + 1);
  assert.match(hermes.at(-1).body.messages.at(-1).content, /Make it twenty/);
  hermes.at(-1).text("Changed.\n" + drawn(message({ op: "patch", draftId: "draft-2", lines: ["Running twenty minutes late."] })));
  hermes.at(-1).done();
  hermes.at(-1).ended = true;
  await wait(900);
  assert.equal(shell.agentSurfaceLayer.top().spec.draftId, "draft-2");
  assert.equal(shell.agentSurfaceLayer.top().menu.selectedIndex, 0);
});

test("Discard tells Hermes so, and closes the draft", async () => {
  const { shell, wait, input, hermes } = await fresh();
  shell.showAgentSurface(message(), from);
  await wait(1000);
  for (let step = 0; step < 3; step++) await input("scroll-down");
  const sent = hermes.length;
  await input("click");
  assert.equal(hermes.length, sent + 1);
  assert.match(hermes.at(-1).body.messages.at(-1).content, /Cancel/);
  assert.equal(shell.agentSurfaceState().count, 0);
});

test("a long draft is read page by page before it can be sent", async () => {
  const { shell, wait, input, hermes } = await fresh();
  shell.showAgentSurface(message({ lines: Array.from({ length: 8 }, () => "This is a rather long line of a rather long message, which goes on.") }), from);
  await wait(1000);
  const sent = hermes.length;
  // A tap goes to the choices, and the first of them only leaves it.
  await input("scroll-down");
  assert.equal(shell.agentSurfaceLayer.top().choosing, false);
  assert.ok(shell.agentSurfaceLayer.top().pageIndex > 0);
  await input("click");
  assert.equal(shell.agentSurfaceLayer.top().choosing, true);
  assert.equal(hermes.length, sent);
  await input("scroll-down");
  await input("click");
  assert.equal(hermes.length, sent + 1);
});

test("Faceclaw's own question before asking Hermes keeps its rows", async () => {
  const { shell, wait } = await fresh();
  const pending = shell.registerPendingConfirmation({ task: "Send it", background: false, reason: "Message",
    sessionId: "own", conversationId: "", source: "hermes-delegate" });
  shell.showAgentSurface(pending.surface, "confirmation");
  await wait(1000);
  const entry = shell.agentSurfaceLayer.top();
  assert.equal(entry.content, null);
  assert.equal(entry.menu.items.map((row) => row.label).join(), "Send now,Send in background,Cancel");
});

const recipe = (extra = {}) => ({
  kind: "answer", id: "coffee", title: "Descaling", main: { value: "25 minutes" },
  parts: [{ type: "instructions", items: [{ label: "Empty" }, { label: "Add water" }, { label: "Rinse" }] }], ...extra,
});
const supplies = { type: "facts", items: [{ label: "Water", value: "1 litre" }] };
const step = shell => shell.agentSurfaceLayer?.showing()?.step?.label;

test("steps have pages of their own and a patch can add supplies without losing the step", async () => {
  const { shell, input, atHome } = await fresh();
  shell.showAgentSurface(recipe(), from);
  assert.equal(step(shell), "Empty");
  await input("click");
  assert.equal(step(shell), "Add water");
  shell.showAgentSurface(recipe({ op: "patch", parts: [...recipe().parts, supplies], actions: [{ id: "timer", label: "Set timer" }] }), from);
  assert.equal(step(shell), "Add water");
  await input("scroll-up");
  assert.equal(step(shell), "Empty");
  await input("scroll-up");
  assert.equal(step(shell), undefined);
  await input("scroll-down");
  assert.equal(step(shell), "Empty");
  await input("click");
  await input("click");
  assert.equal(step(shell), "Rinse");
  await input("click");
  assert.equal(shell.agentSurfaceLayer.top().choosing, true);
  assert.equal(step(shell), undefined);
  await input("double-click");
  assert.equal(step(shell), "Rinse");
  await input("double-click");
  assert.ok(atHome());
});

test("only a wearer wake resumes instructions, until dismissed, replaced or an hour old", async () => {
  const { shell, input, atHome } = await fresh();
  shell.showAgentSurface(recipe(), from);
  await input("scroll-down");
  const now = Date.now();
  shell.lastInputAtMs = now - 60 * 60_000;
  assert.ok(shell.applyScreenTimeout(now));
  shell.wake("sidebar");
  assert.ok(atHome());
  shell.sleep();
  await input("click");
  assert.equal(step(shell), "Add water");
  assert.equal(shell.agentSurfaceLayer.showing().source, from);
  await input("double-click");
  shell.sleep();
  await input("click");
  assert.ok(atHome());
  shell.showAgentSurface(recipe(), from);
  shell.sleep(Date.now() - 60 * 60_000);
  await input("click");
  assert.ok(atHome());
  shell.showAgentSurface(recipe(), from);
  shell.sleep();
  shell.showAgentSurface(recipe({ parts: [supplies] }), from);
  shell.sleep();
  await input("click");
  assert.ok(atHome());
});

for (const left of [false, true]) {
  test("Hermes gets the step and the wearer sees only the question " + (left ? "after leaving" : "on the step"), async () => {
    const { shell, wait, input, finish, ask, fixtures, hermes, store } = await fresh();
    const first = await ask("How do I descale it?");
    await finish(first, "It takes 25 minutes.\n" + drawn(recipe()));
    await input("click");
    assert.equal(step(shell), "Add water");
    if (left) {
      await input("double-click");
      await wait(60_000);
    } else {
      shell.sleep();
      await input("click");
    }
    await input("wakeword");
    assert.equal(shell.activeVoiceLayer.headerStatusText(), "About Descaling");
    const question = "How long for this one?";
    fixtures.transcript(question);
    await wait(1500);
    const next = hermes.at(-1);
    assert.equal(next.session, first.session);
    assert.match(next.body.messages.at(-1).content, /On step 2 of 3, "Add water": How long for this one\?/);
    assert.equal(shell.getAssistantConversations().current().session.transcript.at(-2).text, question);
    assert.equal(shell.replyThread.about, 'About “' + question + '”');
    await wait(HAND_OFF_MS);
    assert.ok(store.list().some(task => task.summary === question));
    await finish(next, "About a minute.");
  });
}

test("a voice or approval wake leaves the saved step for the next ordinary wake", async () => {
  const { shell, input, top } = await fresh();
  shell.showAgentSurface(recipe(), from);
  await input("click");
  shell.sleep();
  await input("wakeword");
  assert.equal(top(), "VoiceInputLayer");
  assert.equal(shell.agentSurfaceState().count, 0);
  shell.sleep();
  shell.showAgentSurface(approval("wake"), from);
  assert.equal(shell.agentSurfaceState().count, 1);
  shell.sleep();
  shell.applyDisplayWake({ type: "display-wake" });
  assert.equal(step(shell), "Add water");
});

test("only the question itself decides whether to ask first, and is what the wearer is asked about", () => {
  const load = loader({});
  const { formatStepQuestion, requestInWords } = load("app/assistant/agent-surface.ts");
  const { buildDelegationConfirmSurface } = load("app/assistant/delegation-guard.ts");
  const said = (question) => formatStepQuestion({ index: 0, count: 2, label: 'Pay "now"' }, question);
  assert.equal(requestInWords(`${said("How long?")}\n${said("And then?")}`), "How long?\nAnd then?");
  const { lines } = buildDelegationConfirmSurface({ taskId: "t", task: said("Send it to Priya") });
  assert.equal(lines[0], "Send it to Priya");
});
