# Hermes on glass

Prototype: `prototype.html`. All names and numbers in it are sample data. Status: proposal, second version, nothing built in the app. Not yet seen on real glasses.

## What is true

1. The wearer is looking at the world. Every lit pixel covers some of it.
2. Handing work over is only a relief if you can stop thinking about it. That takes three things: it understood me, it will come to me when it must, and I can look, correct or stop at any time.
3. Speaking is the fastest way in. Glancing is the fastest way out.
4. The only moments worth interrupting for are a decision only the wearer can make, an outcome they asked for, and the moment that outcome becomes useful.
5. Mistakes that can be undone need no permission. Mistakes that cannot need exactly one.

## The model

There is one object, the **task**, and three depths of attention:

| Depth | Shows | When |
| --- | --- | --- |
| Dark | Nothing, or one small mark while a decision waits | Default, including while work is running |
| Line | One sentence | Handed over, needs you, finished, stopped, or a moment has come |
| Card | One question answered | Only when the wearer goes to it |

There are no apps, chat log, transcript, or avatar. Content rises from the bottom, so the centre of view stays clear.

## Input means the same thing everywhere

| Input | Dark | Lit |
| --- | --- | --- |
| "Hey Even" | New task or question | Same |
| Hold | Talk | Talk about what is showing: correct it, answer it, stop it |
| Double tap | Show tasks | Clear the view. Never cancels anything |
| Scroll | Nothing | Move the mark, or turn the page |
| Tap | Nothing, so a stray touch is harmless | Choose what is marked |

Choices stack vertically, because the ring scrolls vertically. Tap-then-hold stays with Faceclaw, for reaching its other apps; the app requires at least one wake gesture that does this.

Each screen shows a short hint the first two times, then never again.

## Rules

- **Repeat the understanding, not the words.** Say what will be done and, separately, what was assumed. Work starts without a confirmation.
- **Correct, do not restart.** "Actually, make it seven" changes one detail and says the rest is unchanged.
- **Progress is not a log.** What is settled, what is happening now, when the wearer is next needed. No tool names, no invented percentages.
- **A decision is never lost.** A notice waits until the current card is closed. If ignored, it leaves the small mark. A choice that is about to expire gets one reminder.
- **One confirmation, at the irreversible step.** It names the exact thing, starts on "Not yet", ignores taps for half a second, and always offers a way to change the choice.
- **Say only what is known.** "Stopping" until Hermes confirms. If a booking times out, say it is not known whether it went through, and check before trying again.
- **Failures are outcomes.** Say what did not happen, what did, and the best next step. They sit with the tasks that need you.

## Several tasks at once

- **Several in one breath:** Hermes splits them and repeats back a short list.
- **Task list:** needs you, then running, then finished. Finished tasks stay for a day, and can be asked for later. A long list scrolls in a window of about five lines.
- **Standing watches:** when there are several, they share one line until one of them fires.
- **Notices are grouped:** "Two things need you."
- **"Where are we?":** one card across all tasks and the wearer's day, most important first. This is the main way to check in; the list is the backup.
- **Dependent tasks:** become one task with steps.

## Moments

A finished task with a future use comes back by itself when it matters: "Leave in 10 minutes for Marigold." It only comes from something the wearer already asked for, so it is not unsolicited.

## Generative cards

Hermes returns a structured answer: the conclusion, the evidence, how sure it is, and what can be done. The phone chooses the layout and checks that it fits.

Parts: `say`, `facts`, `compare`, `steps`, `series`, `draft`, `pages`, `choose`, `picture`.

- The first part is always `say`: the answer in one sentence.
- One question per card. The first page stands alone; up to four pages follow, and longer reading opens on the phone.
- `compare` stacks options and shows only what differs.
- `series` shows its values, and what the answer compares against.
- `draft` shows the exact words to be sent, and can be edited by voice.
- `picture` is for diagrams, maps and codes. Photographs do not survive one colour on a transparent display.
- Two brightness levels only. A third, dimmer one is likely to vanish in daylight. Size, position and outline carry the rest.

## Buzzer

Four cues, all optional: listening, accepted, needs you (two short chirps), finished. The app can already play tone sequences.

## What has to be built

Checked against the Hermes checkout at `d9165d7a67` and this repo.

| Need | Today | Change |
| --- | --- | --- |
| Tasks outlive the phone connection | The app streams `/v1/chat/completions`; a restart marks tasks interrupted | Use `/v1/runs`, which keeps working after a disconnect |
| Catch up after reconnecting | The event stream is deleted when the phone drops. Status can be polled, but it lives in memory and finished runs are kept for an hour | Hermes keeps a durable task record, and lets the phone subscribe again |
| Approvals after reconnecting | Status says only `waiting_for_approval`. What is being approved is sent once and not stored | Store the pending approval with the task |
| Follow-ups keep context | Runs do not store a response that `previous_response_id` could find, and `session_id` alone does not load history | Send the conversation history with each run |
| Bookings and messages ask first | Hermes approvals cover risky tool calls, not these | A gate in Hermes itself, not only an instruction in the prompt |
| Questions mid-task | No question event | End the run with a `choose` card; the answer starts the next run |
| Correcting a running task | No way to add input to a run | Stop it, then start again with the corrected brief and the work so far |
| Repeat-back matches the work | Two models could read the request differently | One structured brief is both shown to the wearer and sent to Hermes |
| Meaningful progress | Events carry only a tool name and preview | A small Hermes tool that reports settled, now and next |

## Decided unless the wearer says otherwise

Both reviewers and the author agree on these.

1. **Voice:** silent by default. Short spoken replies through earbuds are opt-in.
2. **Authority:** research, drafts and anything reversible are free. Anything external asks, until a narrow standing permission is given.
3. **Speaking first:** only about something already handed over.
4. **Holding back:** during meetings, calls, driving and sleep, except for things marked urgent.
5. **Home screen:** sits over the current one at first.

## Review record

Reviewed by GPT-6.3 Astra (7/10) and Gemini Neon (6.5/10) on the first version.

Taken from both: double tap never cancels, spoken corrections, notices that cannot be lost, finished tasks that can be found again, stronger cards, legibility, consistent hold, hints, buzzer cues. Astra: a way back from the booking, honest stopping and unknown outcomes, the briefing. Gemini: vertical choices, no single tap from dark, moments, the reconnect gaps.

Not taken:

- **A separate walking mode** (Astra). A mode is one more thing to manage. Every card should be readable while walking; revisit after testing on glasses.
- **A two-second wait before starting** (Gemini). Early work is reversible, so a wait costs speed and protects nothing.
- **Head tilt to open tasks** (Gemini). People look up all the time. Worth trying later as an option.
