# Brief: ten home interfaces for Faceclaw

Faceclaw is a home interface for see-through smart glasses. Design ten complete, genuinely different directions. The wearer will pick one, and it will be built.

## What the wearer asked for

- "The app feels too windowy." No window frames, borders, boxes, panels or cards round things.
- On waking the glasses, a **mini glance screen**: a small HUD, and it has to be really beautiful.
- A better way to picture the **app drawer** (28 apps), and to switch between **running apps**, reached by a simple gesture from the glance.
- Saying **"Hey Even"** today opens listening on top of the app drawer and looks ugly. Listening must own a clean view.

## The display

- 640x480, one colour (green), 16 brightness levels, light only: black is transparent, so dark fills and shadows do not exist. Whatever is lit covers the real world. Keep the centre of view clear at rest, and light few pixels.
- Real world behind it, often bright. Nothing under 19px; main text 24px or more. Only about three brightness steps are reliably told apart, and very dim things vanish outdoors.
- Text can be any size in any of the bundled fonts. Real stereo depth is possible for whole elements.
- Sent over Bluetooth: moving a few elements is cheap, constantly animating the whole screen is not.
- A small number of designs in the repo already explored this. Do not copy them, and do not redo a small HUD stuck in a corner: that was tried and removed.

## Input: a ring

Scroll up/down, tap, double tap, hold, tap-then-hold. So choosing is **one-dimensional**: a turn of the ring moves one selection. Design for that. Fixed for all designs:

dark: tap or double tap wakes to glance. Glance: scroll = running apps, tap = app drawer, hold = talk, double tap = dark. Running apps / drawer: scroll, tap opens, double tap back. In an app: double tap = glance, tap-then-hold = app menu.

## What makes the ten good

- Ten different **ideas** about how to picture time, apps and switching, not ten skins of one layout. Someone should be able to tell any two apart from across a room.
- Within a design, all eight screens clearly belong together and come from one idea.
- Beautiful: strong hierarchy, confident type, exact alignment, generous space. Nothing decorative that says nothing. No fake telemetry, scanlines, brackets or sci-fi clutter.
- The selected thing is unmistakable. Nothing overlaps, clips, or runs off the lens, in any state, for the longest names too ("Minesweeper", "Notifications", "Teleprompter").

## What to deliver

One file, `sets/<yours>.js`, that calls `add({...})` ten times. It runs in the browser after `kit/lib.js`, which holds the sample data and SVG helpers (read it: `D`, `ICON`, `AZ`, `CATS`, `CAT`, `RUN`, `FACT`, `MENU`, `appOf`, `T`, `I`, `L`, `C`, `A`, `fit`, `wrap`, `up`, `down`, `around`, `line`, `mix`, `fall`...). Add any helpers of your own inside your file. A design is:

    add({
      name: "Short name",
      font: "Geist", w: 500,       // default face and weight for T()
      order: AZ,                   // the array state.sel indexes in the drawer (AZ, CAT, or your own array of all 28 app names)
      idea: "Two or three plain sentences: the idea, and how it feels to use.",
      good: "What it is best at.",
      cost: "Its honest weakness.",
      // each returns an SVG string for viewBox 0 0 640 480
      glance: (s) => ..., running: (s) => ..., drawer: (s) => ..., app: (s) => ...,
      menu: (s) => ..., listen: (s) => ..., answer: (s) => ..., note: (s) => ...,
    });

State `s`: `sel` (drawer; an unbounded float that eases between items, so wrap it with `near()`/`around()`), `run` (0..2 float), `menu` (0..3 float), `app` (the open app's name: Navigate, Music, Terminal or any other), `t` (seconds, only moves while listening). Handle in-between float values gracefully, since that is what the scroll animation is.

Colour is `currentColor` with `opacity`. Fonts available (family/weight): Geist 400 500 600, Geist Mono 500, Space Grotesk 500 700, Doto 900, Montserrat 300 400, Inter 300 400, Roboto 300 400. Icons: every name in `app/graphics/icons.ts`, plus `left` (turn arrow) and `x`.

Use only the sample data in `lib.js`. Do not edit any file but your own set file.

Check your work: `node check.mjs <yours> <scratch dir>` writes five PNG contact sheets (two designs each, screens in the order glance, running, drawer, app / menu, listen, answer, note). Add `photo` as a third argument to see them over a real scene. Look at every one, fix what is wrong or merely ordinary, and repeat until you would be proud of each. Also check states away from the defaults (long names, other selections).
