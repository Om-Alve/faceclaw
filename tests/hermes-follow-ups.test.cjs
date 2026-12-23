// Hermes's answer cards on the glasses and speaking about them, end to end in
// the simulator with a scripted Hermes and a scripted voice.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("../tools/simulator/runtime.cjs");

const HERMES = { "assistant.model": "hermes", "assistant.hermesUrl": "http://hermes.test/v1", "assistant.hermesKey": "key" };
const HAND_OFF_MS = 6000;
const FOLLOW_UP_WINDOW_MS = 2 * 60_000;

const drawn = (spec) => "```faceclaw-ui\n" + JSON.stringify(spec) + "\n```";
const flight = (extra = {}) => ({
  kind: "answer", title: "Your Delhi flight", main: { value: "6:10 AM", note: "Tue 12 Jan" },
  parts: [{ type: "facts", items: [{ label: "Seat", value: "14A" }, { label: "Terminal", value: "1" }] }], ...extra,
});
const flightReply = "You fly at 6:10 AM.\n" + drawn(flight());

let sim;
async function fresh() {
  sim ??= await boot(HERMES);
  const { shell, clock, controller, hermes, fixtures } = sim;
  const wait = async (ms) => { await clock.tickAsync(0); await clock.tickAsync(ms); };
  const input = async (gesture, ms = 700) => { await controller.injectSyntheticRingInput(gesture, "ring"); await wait(ms); };
  for (const request of hermes) if (!request.cancelled && !request.ended) { request.done(); request.ended = true; }
  await wait(100);
  shell.stack.clearToBase();
  const store = shell.getBackgroundTasks();
  for (const task of store.list()) { store.cancelTask(task.id); store.markRead(task.id); }
  await wait(FOLLOW_UP_WINDOW_MS);
  shell.sleep();
  shell.wake("sidebar");
  await wait(300);
  const top = () => shell.stack.layers.at(-1).constructor.name;
  const finish = async (request, text) => { request.text(text); request.done(); request.ended = true; await wait(900); };
  // What the listening view says the words are about.
  const listening = () => {
    const status = shell.activeVoiceLayer?.headerStatusText() ?? "";
    return status.startsWith("About ") ? status : null;
  };
  const words = async (text) => { fixtures.transcript(text); await wait(1500); return hermes.at(-1); };
  const heyEven = async (text) => { await input("wakeword"); return words(text); };
  const asks = (request) => request.body.messages.at(-1).content;
  const said = (request, text) => assert.ok(asks(request).includes(text), `${asks(request)} should have ${text}`);
  const showing = () => shell.agentSurfaceLayer?.showing()?.spec.title ?? null;
  return { shell, store, wait, input, top, finish, listening, words, heyEven, said, showing, hermes, fixtures,
    conversations: shell.getAssistantConversations() };
}

test("a hold on a card opens the voice menu about it and the words go to its thread", async () => {
  const { input, top, finish, listening, words, heyEven, said, showing } = await fresh();
  const first = await heyEven("When is my flight to Delhi");
  await finish(first, flightReply);
  assert.equal(top(), "AgentSurfaceLayer");
  await input("long-press-start");
  assert.equal(top(), "VoiceInputLayer");
  assert.equal(listening(), "About Your Delhi flight");
  await input("long-press-release");
  const second = await words("What about baggage");
  assert.notEqual(second, first);
  said(second, "What about baggage");
  assert.equal(second.session, first.session);
  await finish(second, "15 kg.\n" + drawn(flight({ title: "Your baggage" })));
  assert.equal(showing(), "Your baggage");
});

test("Hey Even goes on with the answer in view, and with one that just left", async () => {
  const { input, wait, finish, listening, words, heyEven, shell } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, flightReply);
  const second = await heyEven("Which seat");
  assert.equal(second.session, first.session);
  await finish(second, "Seat 14A.");
  await input("double-click");
  shell.stack.clearToBase();
  await wait(FOLLOW_UP_WINDOW_MS / 2);
  await input("wakeword");
  assert.match(listening(), /^About /);
  const third = await words("Can I change it");
  assert.equal(third.session, first.session);
});

test("after two minutes the next question starts a thread of its own", async () => {
  const { wait, finish, input, listening, words, heyEven, shell } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, flightReply);
  shell.stack.clearToBase();
  await wait(FOLLOW_UP_WINDOW_MS);
  await input("wakeword");
  assert.equal(listening(), null);
  const second = await words("What is for dinner");
  assert.notEqual(second, first);
  assert.notEqual(second.session, first.session);
});

test("a double tap while listening makes it a new question, a second one cancels", async () => {
  const { input, finish, listening, words, heyEven, top, hermes } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, flightReply);
  await input("wakeword");
  await input("double-click");
  assert.equal(top(), "VoiceInputLayer");
  assert.equal(listening(), null);
  const second = await words("What is for dinner");
  assert.notEqual(second, first);
  assert.notEqual(second.session, first.session);
  await finish(second, flightReply);
  const sent = hermes.length;
  await input("wakeword");
  await input("double-click");
  await input("double-click");
  assert.notEqual(top(), "VoiceInputLayer");
  assert.equal(hermes.length, sent);
});

test("a slow answer comes up as its card, and leaves by itself with its line kept", async () => {
  const { wait, finish, heyEven, top, shell, input, listening, words } = await fresh();
  const first = await heyEven("When is my flight");
  await wait(HAND_OFF_MS);
  assert.ok(shell.stack.isAtBase());
  shell.sleep();
  await finish(first, flightReply);
  assert.equal(shell.isScreenOn(), true);
  assert.equal(top(), "AgentSurfaceLayer");
  await wait(40_000);
  assert.equal(shell.isScreenOn(), false);
  shell.wake("sidebar");
  assert.equal(shell.taskLine().state, "answer");
  await input("click");
  assert.equal(top(), "AgentSurfaceLayer");
  assert.equal(shell.taskLine(), null);
  await input("long-press-start");
  assert.equal(listening(), "About Your Delhi flight");
  await input("long-press-release");
  const second = await words("Which seat");
  assert.equal(second.session, first.session);
});

test("a slow card the wearer touches stays until they close it", async () => {
  const { wait, finish, heyEven, top, shell, input } = await fresh();
  const first = await heyEven("When is my flight");
  await wait(HAND_OFF_MS);
  await finish(first, flightReply);
  assert.equal(top(), "AgentSurfaceLayer");
  await input("scroll-down");
  // Longer than it stays by itself, shorter than the screen does.
  await wait(20_000);
  assert.equal(top(), "AgentSurfaceLayer");
  assert.equal(shell.taskLine(), null);
  await input("double-click");
  assert.ok(shell.stack.isAtBase());
});

test("a slow answer in words is followed up in its thread too", async () => {
  const { wait, finish, heyEven, top, input, listening, words } = await fresh();
  const first = await heyEven("When is my flight");
  await wait(HAND_OFF_MS);
  await finish(first, "You fly at 6:10 AM on Tuesday.");
  assert.equal(top(), "NotificationPopupLayer");
  await input("long-press-start");
  assert.match(listening(), /When is my flight/);
  await input("long-press-release");
  const second = await words("Which seat");
  assert.notEqual(second, first);
  assert.equal(second.session, first.session);
  await finish(second, "Your seat.\n" + drawn(flight({ title: "Your seat" })));
  assert.equal(top(), "AgentSurfaceLayer");
});

test("the hand-off waits for a card that has begun to arrive", async () => {
  const { wait, heyEven, top } = await fresh();
  const first = await heyEven("When is my flight");
  await wait(2000);
  const [start, end] = [flightReply.slice(0, 60), flightReply.slice(60)];
  first.text(start);
  await wait(HAND_OFF_MS);
  assert.equal(top(), "AssistantLayer");
  first.text(end);
  first.done();
  first.ended = true;
  await wait(900);
  assert.equal(top(), "AgentSurfaceLayer");
});

test("a follow-up to a thread that is still at work is sent there once it is free", async () => {
  const { wait, finish, heyEven, hermes, shell, said, showing } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, flightReply);
  const second = await heyEven("Can I change my seat");
  await wait(HAND_OFF_MS);
  assert.equal(showing(), "Your Delhi flight");
  const sent = hermes.length;
  await heyEven("And add a bag");
  assert.equal(hermes.length, sent);
  await finish(second, "Yes.\n" + drawn(flight({ title: "Seat change" })));
  await wait(500);
  assert.equal(hermes.length, sent + 1);
  const third = hermes.at(-1);
  said(third, "And add a bag");
  assert.equal(third.session, first.session);
  assert.equal(showing(), "Seat change");
  await finish(third, "Added.\n" + drawn(flight({ title: "Extra bag" })));
  assert.equal(showing(), "Extra bag");
  assert.ok(shell.isScreenOn());
});

test("a choice on a card is sent to its thread", async () => {
  const { finish, heyEven, input, hermes, said, showing } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, "At 6:10 AM.\n" + drawn(flight({ actions: [{ id: "seat", label: "Change seat" }, { id: "later", label: "Later flights" }, { id: "cab", label: "Book a cab" }] })));
  await input("click");
  await input("scroll-down");
  await input("click", 1500);
  const second = hermes.at(-1);
  assert.notEqual(second, first);
  said(second, "Later flights");
  assert.equal(second.session, first.session);
  await finish(second, "There are none.");
  await input("double-click");
  // One that spends money asks first.
  assert.equal(showing(), "Your Delhi flight");
  await input("click");
  await input("scroll-down");
  await input("scroll-down");
  await input("click", 1500);
  assert.equal(hermes.at(-1), second);
  assert.notEqual(showing(), "Your Delhi flight");
});

test("an answer that comes while the wearer speaks shows once they are done", async () => {
  const { wait, finish, heyEven, input, top, showing } = await fresh();
  const first = await heyEven("When is my flight");
  await finish(first, flightReply);
  const second = await heyEven("Can I change my seat");
  await wait(HAND_OFF_MS);
  await input("wakeword");
  await finish(second, "Yes.\n" + drawn(flight({ title: "Seat change" })));
  assert.equal(top(), "VoiceInputLayer");
  await input("double-click");
  await input("double-click", 2000);
  assert.equal(showing(), "Seat change");
});

test("only so many conversations that questions started are kept, and no others go", async () => {
  const { heyEven, finish, conversations, wait, shell } = await fresh();
  const manual = conversations.current();
  delete manual.auto;
  for (let index = 0; index < 55; index++) {
    const request = await heyEven(`Question ${index}`);
    await finish(request, "Done.");
    shell.stack.clearToBase();
    await wait(FOLLOW_UP_WINDOW_MS);
  }
  assert.equal(conversations.list().filter((item) => item.auto).length, 50);
  assert.ok(conversations.list().some((item) => item.id === manual.id));
});
