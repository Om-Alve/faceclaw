import { T, working, done, asks, glance, HI, MID, LOW } from "./kit.mjs";
const tick = (x, y, o = LOW) => `<path d="M${x - 7} ${y}l5 6l10 -12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
const L = (x, y, s, z, o) => T(x, y, s, z, o, "start");
const R = (x, y, s, z, o) => T(x, y, s, z, o, "end");
/** A mark and a line of text, centred together near the bottom. Widths are of Montserrat Light at 24. */
const line = (mark, s, extra = "", y = 376) => {
  const w = s.length * 12.4, more = extra ? extra.length * 12 + 16 : 0, x = 320 - (w + more + 34) / 2;
  return mark(x + 10, y - 8, 10) + `<text x="${x + 34}" y="${y}" font-size="24">${s}<tspan dx="14" opacity="${LOW}">${extra}</tspan></text>`;
};
const row = (y, mark, name, step, extra = "") => mark(92, y - 8, 9) + L(118, y, name, 24) + L(262, y, step, 22, MID) + (extra ? R(566, y, extra, 22, LOW) : "");

export const shared = {
  text: "Hermes writes one plain line before each step, and that line replaces “Running running… completed”. If there is no answer after about 5 seconds, the task moves to the background and the lens clears. Letting the glasses go dark no longer cancels it.",
  lenses: [
    ["The first few seconds", working(320, 178, 44) + T(320, 290, "Finding your home address", 28) + T(320, 330, "Send my address to myself", 21, LOW)],
    ["The answer wakes the glasses, then they go dark again", done(92, 200, 26) + L(160, 196, "Address sent", 34) + L(160, 234, "To your own WhatsApp chat", 22, MID)],
    ["If it needs your OK, it wakes them and waits", asks(92, 150, 24) + L(160, 146, "Send your address?", 32) + L(160, 184, "WhatsApp, to yourself", 22, MID) + `<circle cx="166" cy="251" r="4" fill="currentColor"/>` + L(184, 260, "Send", 26) + L(184, 300, "Cancel", 26, LOW)],
    ["If you are in an app, it is only a notice", L(80, 90, "Timers", 30, LOW) + T(320, 200, "12:40", 76, LOW) + done(92, 366, 13) + L(124, 374, "Address sent", 25)],
  ],
};

export const ways = [
  {
    name: "Status line",
    text: "One line at the bottom of the home screen. It shows whatever matters most: something that needs your OK, then a failure, then an unread answer, then the step running now. “+2” counts the rest.",
    good: "least to read, and closest to the small line you described.", weak: "other tasks are only a number until you tap.",
    lenses: [
      ["Working", glance() + line(working, "Finding your home address", "2m")],
      ["Three tasks, one needs you", glance() + line(asks, "Approve: send address", "+2")],
    ],
  },
  {
    name: "Step trail",
    text: "Two lines under the time: the last step it finished, and the step it is on. You can see it moving forward, and where it stopped if it fails.",
    good: "showing real progress on a long task.", weak: "follows one task at a time, and takes two lines.",
    lenses: [
      ["Working", glance() + tick(82, 316) + L(108, 324, "Found your home address", 21, LOW) + working(82, 356, 9) + L(108, 364, "Writing the WhatsApp message", 24)],
      ["Three tasks, one needs you", glance() + tick(82, 316) + L(108, 324, "Wrote the message", 21, LOW) + asks(82, 356, 10) + L(108, 364, "Approve: send address", 24) + R(566, 364, "+2", 22, LOW)],
    ],
  },
  {
    name: "Short list",
    text: "Up to two tasks, a row each: what it is, then what it is doing. A third task becomes “+1”. Rows keep their places, except that one needing you moves to the top.",
    good: "following two tasks at once.", weak: "the most text over your view.",
    lenses: [
      ["Two tasks", glance() + row(324, working, "Address", "Finding it in Maps", "2m") + row(368, working, "Calendar", "Checking Friday", "40s")],
      ["Three tasks, one needs you", glance() + row(324, asks, "Address", "Needs your OK") + row(368, working, "Calendar", "Checking Friday", "+1")],
    ],
  },
  {
    name: "On the wheel",
    text: "The home screen only gives a count. Scroll once and Hermes is first among your running apps, with every task inside it. Tap it for steps, answers and approvals.",
    good: "keeping the home screen clear, with room for detail one scroll away.", weak: "you have to scroll to learn what it is doing.",
    lenses: [
      ["Home", glance() + line(working, "2 working")],
      ["One scroll", working(126, 216, 36) + `<g opacity=".6" stroke="currentColor" stroke-width="4" fill="none"><circle cx="150" cy="332" r="14"/><path d="M150 332l6 -6M145 311h10"/><rect x="161" y="391" width="25" height="24" rx="3"/><path d="M161 399h25"/></g>` + T(420, 214, "Hermes", 46) + T(420, 254, "Finding your home address", 21, MID) + T(420, 286, "1 more working", 21, LOW)],
    ],
  },
  {
    name: "Little moons",
    text: "Each task is a small moon: an eclipse while it works, a full moon when it is done, a ring when it needs you, a cross if it failed. One line below explains the most important.",
    good: "telling at a glance, without reading. It matches the listening eclipse.", weak: "you learn the marks first, and can't tell which moon is which task.",
    lenses: [
      ["Working", glance() + working(320, 316, 15) + T(320, 374, "Finding your home address", 24)],
      ["Three tasks, one needs you", glance() + asks(264, 316, 15) + working(320, 316, 13) + done(376, 316, 13) + T(320, 374, "Approve: send address", 24)],
    ],
  },
];
