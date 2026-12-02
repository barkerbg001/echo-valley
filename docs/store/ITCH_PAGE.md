# itch.io page: copy and settings

Everything needed to set up the Echo Valley page on itch.io. Nothing here is uploaded automatically.

## Title and short description

**Echo Valley**

> A cosy valley to wander: bring your friends home, build your camp, swim the lakes.

## Description

Echo Valley is a gentle exploration game you play in your browser. Seventeen friends live around a valley that grows from a seed, so every valley is different. Find them, help each one with a small favour, and they'll come home to your camp.

- **Wander freely.** There are meadows, forests, lakes and mountains, with trails up to the peaks, lookouts to climb, a cave to find, and echoes of the valley's story along the way.
- **Bring your friends home.** Each friend has their own favour, their own lines and their own knack, and they teach it to you once you've helped them.
- **Build your camp.** Walk over stones, logs, flowers, mushrooms and shells to fill your hotbar. Then build benches, lamps, tables, planters and a dozen more pieces, and watch your friends use them.
- **Swim and dive.** Every hollow is a pond or lake. Swim across, dive down to the lake bed, and come up for air.
- **Days, nights and weather.** Mist, rain, starry nights, and a festival with sky lanterns once everyone is home.

There's no combat, no timer and no way to lose. It plays with keyboard and mouse, a controller, or touch.

**Controls:** WASD to walk, Space to jump, Shift to run, E to talk, Q to pick up or set down, R to throw, B to build, C to dive, and the scroll wheel or 1–5 for the hotbar. Every control is listed in the menu under Controls.

## Settings on itch.io

- Kind of project: **HTML**
- Upload `release/echo-valley-0.3.0-web.zip` and tick **This file will be played in the browser**
- Embed options:
  - Viewport: **1280 × 720**
  - Tick **Mobile friendly**, with orientation set to **Landscape** (portrait also works)
  - Tick **Fullscreen button**
  - Tick **Automatically start on page load**
  - Leave **SharedArrayBuffer support** off (not needed)
- Classification: **Games**, genre **Adventure** or **Simulation**
- Tags: `cozy`, `exploration`, `relaxing`, `building`, `low-poly`, `3d`, `procedural-generation`, `cute`, `wholesome`, `browser`
- Accessibility: tick **Configurable controls** only once key remapping exists (it doesn't yet); tick **Subtitles**, as every line is written on screen
- Cover image: `docs/store/cover-630x500.png`
- Screenshots: `docs/store/01-camp.jpg` to `05-wildlife.jpg`
- Pricing: your choice (free, or pay what you want, are common for a first release)
- Visibility: start with **Draft**, test the embed, then **Restricted** for testers, then **Public**

## Before going public

- [ ] Point `og:image` / `twitter:image` in `index.html` at the full address of the hosted share image
- [ ] Confirm the ElevenLabs plan allows commercial use of the generated sounds and music
- [ ] Play the draft page on a real phone, a controller, and in Firefox and Safari
- [ ] Have someone new play it blind: do they find the hotbar, B (build) and C (dive) without being told?
