# Contributing to Echo Valley

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Getting set up

Requires Node 18 or newer.

```bash
git clone https://github.com/barkerbg001/echo-valley
cd echo-valley
npm install
npm run dev        # http://localhost:5173
```

Add `#debug` to the URL (or press **B**) for the debug panel and frame stats.

## Before you open a pull request

```bash
npm run check      # unit tests (Vitest) + production build
```

Then try your change in the browser: walk around, switch weather with **N** and characters with **G**.

## Where things live

| Area | Folder |
| --- | --- |
| Terrain generation (Web Worker) | `sources/Game/Workers/` |
| Game state: player, chunks, day cycle, weather, wildlife | `sources/Game/State/` |
| Drawing: sky, terrain, grass, player, weather, wildlife | `sources/Game/View/` |
| Shaders | `sources/Game/View/Materials/shaders/` |
| Sound | `sources/Audio/` |
| Page set-up and HUD | `sources/index.js`, `index.html`, `sources/style.css` |

## Guidelines

- **The same seed must always give the same valley.** `tests/generation.test.js` compares the
  terrain against the original generator; if you change generation on purpose, say so in the PR.
- **Clear weather must look like the original.** New shader hooks should be neutral by default
  (multiply by 1, add 0).
- **Keep logic testable.** Put rules in plain modules with no Game imports (like
  `weatherTimeline.js` and `wildlifeLogic.js`) and test them in `tests/`.
- **Keep it client-side.** No servers, accounts or API keys.
- **Assets:** only add models, images or sounds you have the right to share, and list them with
  their licence in `docs/ASSET_CREDITS.md`.

## Reporting bugs

Open an issue with: what you did, what you expected, what happened, your browser and OS, and the
seed you were playing.

By contributing you agree that your contribution is licensed under the MIT License.
