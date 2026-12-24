# Hermes answers as cards on the glasses

Five ways for Hermes to show an answer on the lens. `page.html` is a working prototype of all five (scroll, tap, back).
`examples.html` shows option 1 answering ten different questions.
Status: the wearer chose option 1, Composed cards. Built in the app: main answer, facts, rows, journey, meter, steps, bars, trends, instructions, drafts, choices, follow-ups, and cards for slow answers (app/assistant/answer-surface.ts, app/ui/shell/stereo/answer-card.ts, app/ui/shell/answer-thread.ts). Bars, trends and instructions have not been seen on real glasses. All data is made up.
`node build.mjs` rebuilds the page. `node build.mjs --sheet` also writes `sheet.html`: every reachable state, with a check for text that overlaps or runs off.

## Why answers came out as text
Checked in the code, and in the simulator with a scripted Hermes.
- Hermes can already send a card (a ```faceclaw-ui block, app/assistant/agent-surface.ts), but is told to reply in plain text and that it "may" add one. No kind suits a flight or a claim.
- A task silent for 5 s goes to the background (HAND_OFF_MS, app/ui/shell/assistant.ts). Its result is shown by TaskResultLayer, which takes text only, so a card is flattened to prose and is two taps away. Approval cards are the exception.
- Cards are drawn in the old small type (app/ui/shell/agent-surface-layer.ts), not in Stereo.

## The five
1. **Composed cards.** One main answer, at most two supporting parts, chosen by Hermes and laid out by the phone. Flights and claims have layouts tuned by hand.
2. **One line that opens.** Two lines at the bottom; a tap opens the details. Can stay on the home screen and change with time.
3. **Explorer.** Groups at the left, the selected one's contents at the right; a tap goes inside to act on it.
4. **Answer wheel.** One big fact at a time, starting with a summary.
5. **Picture answers.** The phone draws a set of diagrams (time ruler, sized moons, seat map) from Hermes's numbers.

## Parts of a composed card
Main answer (always), rows, facts, journey, meter, steps (with a failed state), bars, trend, draft, instructions (a page a step), choices. The reviewers advised starting with about six.

## Needed for any of them
- A finished background task shows its card. Over an app it is one line that opens the card, never a takeover.
- A card is asked for when there are three or more facts, a list, a status, a comparison or a choice; not for "Tuesday at six".
- One plain sentence always comes first, so a broken card still leaves an answer.
- The hand-off timer must not fire while a card is still arriving (SurfaceStreamFilter stops passing text on during the block).
- The phone adds up totals and measures text itself. Facts that go stale carry the time they were checked.
- Text that matters is 24px or more, in two brightness levels.

## Follow-ups
The wearer asked for this: hold, or "Hey Even", while an answer shows continues that answer's thread.
- **What you see is what you are talking about.** It goes to the Hermes session that made the answer, including one from a background task.
- Agreed: for two minutes after the answer goes, the next question still continues it. Listening shows "About your Delhi flight"; a double tap drops that and starts fresh. Later than that is a new question.
- The new answer updates the card in place, or opens over it with back returning to the old one.
- On a draft, hold changes the words, as today.
- If Hermes is still busy in that thread, the follow-up waits its turn.
- The microphone never opens by itself after an answer.

Before this was built (app/ui/shell/shell.ts): routeLongPress drops a hold over a reply or a finished task, and passes one on a card only to draft editing. "Hey Even" continues the thread over a reply; over a card or a finished task it goes to the current conversation, which may not be the session that made it. Nothing starts a new conversation by itself.

## Review record
First version reviewed by GPT-6.3 Astra (medium, fast) and Gemini Neon. Scores are for that version:

| First version | Astra | Gemini | What became of it |
| --- | --- | --- | --- |
| Ready-made cards | 8 | 7.5 | Same idea as blocks, both said. Merged into 1 |
| Building blocks | 8.5 | 7 | 1, with a dominant main answer and fewer parts |
| Answer wheel | 6.5 | 5.5 | 4, with a summary stop, names beside symbols and a count |
| Living cards | 7 | 5 | Not a kind of card but a stage of its life: now part of 2 |
| Freehand drawing | 4 | 3.5 | 5, drawn by the phone from numbers |

New: 2 (Gemini's suggestion) and 3 (Astra's). Both reviewers would build the blocks. The second version has not been reviewed again.
Dropped: codes to scan, as only the wearer can see the lens.
