# Showing Hermes's work on the glasses: five ways (draft for review)

Faceclaw is the UI on Even Realities G2 glasses: 640x480, one colour, 16 levels, black is
transparent, text at 13px+ but comfortable from ~20px. Input is a ring: scroll, tap, double tap,
hold (voice), tap-then-hold (menu). Everything lit sits over the wearer's real view, so less is better.
Bluetooth: a small text change is cheap; constant repainting is not. Looping animation can be held by
the glasses and costs nothing once sent.

The current interface ("Stereo"), pictures in ../stereo-build/: `glance.png` (wake screen: time top
left, weather top right, middle and bottom EMPTY), `running.png` (wheel of running apps),
`listening.png` (eclipse with the request under it), `reply.png`. Glance: scroll = running apps,
tap = all apps, hold = talk, double tap = off.

## The wearer's complaints
1. A task to Hermes (their agent) showed "Running running...", "Running completed...". They want a
   one-line plain account of what it is doing.
2. A slow task keeps the whole screen. It should move to the background by itself.
3. When the answer comes it should wake the glasses; if they wake them earlier themselves, the home
   screen (glance) should show progress: "a small line about the progress across tasks".

## What the code allows
- Hermes streams an event per tool step: {tool, label (raw preview such as a search query or shell
  command), toolCallId, status: running|completed}. We wrongly show `status`. No percentage or step
  total exists, so no progress bars that pretend otherwise. Elapsed time is known.
- One line in plain words: the system prompt can ask Hermes to write a short marked line before each
  step ("> Looking up your home address"), which we strip from the reply. Fallback: tool name mapped
  to words ("Searching the web").
- Several tasks can run at once, each with a name, latest line, start time, and end state: done with
  reply / failed / needs approval.
- Bug: the glasses going dark cancels a task in the foreground.

## Shared by all five
- Fix the label; add the one-liner.
- A turn with no reply after ~8 s goes to the background by itself (tap = sooner, double tap = cancel).
  Quick answers stay as they are. Going dark never cancels a task.
- A finished task wakes the glasses with the answer, for ~8 s, then dark again. If the wearer is in an
  app it is a notice, not a takeover. Approvals wake them too and wait on the glance until answered.

## The five
1. **Status line.** One line low-centre on the glance: small eclipse mark, latest step, time taken:
   "Finding your home address  2m". Several tasks: the one that changed last, then "+2".
   Finished and unseen: "Address sent". Hand-off: the eclipse shrinks and drops into the line's place.
2. **Short list.** Up to three rows across the lower middle: task name at left (bright), its step at
   right (dimmer), running/done/needs you told by the mark. More than three: "+2 more".
3. **Little moons.** Each task is a small eclipse in a row under the time and weather. Working ones
   ripple, done ones are a full disc, one that needs you is a ring with a dot. Under the row, one line
   for the one that changed last. Glanceable without reading.
4. **On the wheel.** Tasks sit with the running apps: one scroll from the glance, eclipse as icon,
   task name as title, step as subtitle; tap opens the reply or details, tap-then-hold cancels.
   The glance itself only says "2 working" or "1 ready".
5. **One sentence.** No list at all: a single sentence in the middle of the glance covering
   everything, in the assistant's voice: "Sending your address. Two others still going."
