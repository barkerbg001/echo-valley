# Contributing to Echo Valley

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Getting set up

Requires Node 18 or newer.

```bash
git clone https://github.com/barkerbg001/echo-valley
cd echo-valley
npm install
npm run dev        # http://localhost:5173 (Free Roam is at /valley.html)
```

## Before you open a pull request

```bash
npm run check      # unit tests (Vitest) + production build
```

`npm run test:e2e` runs the Playwright browser journeys against a production build. It is slow
(about 20 minutes, software WebGL), so run the spec you touched, e.g.
`npx playwright test e2e/layout.spec.js`.

## Where things live

| Area | Folder |
| --- | --- |
| Planet generator (plain JS, runs in Node and the browser) | `src/world/` |
| Classic regions, created maps, simulation | `src/engine/` |
| React UI and 3D scenes | `src/ui/`, `src/scene/` |
| Free Roam valley (vanilla Three.js + GLSL) | `src/valley/` |
| Sound | `src/audio/` |
| Saves and settings | `src/persistence/` |

## Guidelines

- **Determinism matters.** The same seed must always produce the same world. If you change the
  generator, say so in the PR; the planet records a generator version for this reason.
- **Keep it client-side.** No servers, accounts or API keys at run time.
- **Assets:** only add models, images or sounds you have the right to share, and list them with
  their licence in `docs/ASSET_CREDITS.md`.
- Keep pull requests focused, and describe how you tested the change (screenshots help for UI).

## Reporting bugs

Open an issue with: what you did, what you expected, what happened, your browser and OS, and the
seed and coordinates shown in the status strip if it is about a place in the world.

By contributing you agree that your contribution is licensed under the MIT License.
