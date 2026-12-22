# Faceclaw G2 simulator

From the repo root with Node 22 and dev dependencies installed, run `npm run sim`
and open http://127.0.0.1:4173 (override with `PORT`). Restart after edits.
The page shares one in-memory session. Keyboard shortcuts appear on the buttons.
Use Space to tap, Escape to double-tap, arrows to scroll, WASD to swipe, and
V then a typed transcript to speak. Hold and release are separate inputs.
Press X to sleep, then Space or T for the glance, L to lower your head, or
Escape to wake. Daylight and dusk use a generated backdrop or a browser-local photo.

## Headless

```sh
npm run sim:run -- tools/simulator/smoke.json --out /tmp/g2
```

`smoke-classic.json` is the same run through the Classic interface
(`"settings":{"display.interface":"classic"}`).

A script is an array. Each step applies changes, advances UTC timers by
`wait` milliseconds (default zero), optionally saves a PNG, then checks state.
Objects match specified fields, arrays match exactly. A failed assertion exits
nonzero and leaves `state.json` with all steps through the failure.

```json
[
  {"time":"10:15","settings":{"display.timeFormat":"12h"},"batteries":{"headset":32,"ring":70,"phone":51,"watch":80}},
  {"launch":"calendar","capture":"calendar","assert":{"foreground":"calendar"}},
  {"post":{"key":"note","title":"Sam","text":"Ready?"},"wait":800,"capture":"popup"},
  {"remove":"note"},
  {"input":"wakeword","wait":300},
  {"transcript":"Hello","wait":2000,"capture":"reply"},
  {"input":"sleep","assert":{"screenOn":false}},
  {"input":"tilt","wait":300,"capture":"glance","assert":{"home":"glance"}}
]
```

Use settings storage keys and boolean or string values. Time accepts HH:MM
or an ISO timestamp. Input names are `tap`, `double-tap`, `scroll-up`,
`scroll-down`, `hold`, `release`, `tap-then-hold`, `swipe-left`, `swipe-right`,
`swipe-up`, `swipe-down`, `tilt`, `lower`, `wakeword` and `sleep`.
`level` (0 to 1) is the loudness of the microphone while something listens.
The dump includes focus, Stereo's home view (`home`), windows, shell overlays, context menu, voice and
the last focused in-process grid/menu selection where available.

## Coverage

The Android dashboard controller runs its preview-only path with the real
shell, launcher, GlanceHost, in-process apps, notification and voice/assistant
layers. Glanceboard starts enabled; in Stereo only a wake gesture set to it shows it. Six app workers (Blocks, Flappy,
FreeCell, Minesweeper, Pinball and Navigate) run their own bundles on the same
JS thread. Navigate drives a made-up route over a generated street grid.
Other workers get labeled placeholders. Calendar, weather, media, notifications,
batteries, permissions, speech and local model replies use offline fixtures.
Hermes is the app's real client with its connection replaced: `boot()` returns
`hermes`, the requests it sent, for a test to answer (`tests/hermes-tasks.test.cjs`).
Native-only integrations may be inert or incomplete. No BLE, sensors, audio,
network services, durable storage or worker thread timing.

The Node display composites GrayImage frames and shell scenes and feeds
display lists to the recording emulator. Skia rasterizes bundled Roboto Light
and SVGs. Expect small differences in hinting and optical brightness. Like
the phone mirror, this shows one view without the global stereo shift.
An in-memory texture atlas supports menu, grid and folder animations. The
simulator skips firmware cache limits, transport delays and frame dropping.
