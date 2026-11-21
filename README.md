# Uniseed

One seed, one living world. Uniseed is a browser-based procedural 3D world simulator. Each seed generates one connected region: a coastal city centre with named quarters, two neighbourhoods with homes, schools, parks and local shops, a harbour and beach, forested hills with a lake and trails, and a volcano. People keep weekly routines, drive or take minibus taxis between districts, animals graze and shelter, boats sail the bay, and weather systems and volcanic episodes move through the region and change what everyone does.

Fully client-side: Vite + React + Three.js (React Three Fiber + Drei). No accounts, backend or API keys.

## Run

Requires Node 18+ (developed on Node 22).

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build
npm run preview    # serves dist/ on http://localhost:4173
```

## A seed worth trying: `maple-green-421` (the default)

A short tour:

1. **Places → Port Calder** — the city centre: office towers, the Town Hall clock tower, the taxi rank, and traffic in the Market Mile, Civic Quarter and Harbourside quarters.
2. **People** → pick someone described as *Commutes to the city* → **Follow**. At **60×** you'll see them walk to the family car, drive the regional road into the city, park in the car park and walk to their office. The inspector shows every leg and why.
3. **Places → Gull Strand / Port Calder Harbour** — the beach, the pier and the boats (click a boat to follow it).
4. **Places → Heather Downs / Fenwick Woods** — click a deer, rabbit, goat or gull to see what the group is doing and why.
5. **Scenarios → Send a storm** over Willowmere — watch the clouds and rain curtain drift through, park visits get cancelled, cars slow, deer head for the trees and boats run for harbour.
6. **Scenarios → Send a hiker up**, then **Trigger eruption** — Mount Kael's plume darkens, the crater trails close, and the hiker turns back to the lake.
7. **Skip to Saturday** — families drive to the beach and the lake.

## Controls

| Action | Mouse / keyboard | Touch |
| --- | --- | --- |
| Orbit | left-drag | one-finger drag |
| Pan | right-drag | two-finger drag |
| Zoom (overview → street level) | wheel | pinch |
| Select a person, car, boat, animal or building | click | tap |
| Play / pause | ▶ / ❚❚ or **Space** | button |
| Speed | 1× (real time) · 10× · 60× · 300× · 1200× or keys **1–5** | buttons |
| Jump ahead | **Next morning**, **Skip to Saturday** (runs in chunks with a progress bar) | same |
| Exit follow / tool / selection | **Stop following** or **Esc** | button |

HUD tools:

- **Places** — the place browser and regional map; click a name (or anywhere on the map) to fly there. A small map also sits bottom-right showing weather cells, the volcano state and your view.
- **People** — searchable resident list.
- **Close path** — close or reopen footpaths, crossings and trails near the centre of the view, and any regional road. Walkers and drivers reroute immediately; people already on a closed segment step off it; with no alternative they wait or fall back (leisure trips head home, work trips give up after 30 minutes).
- **Open shop** — open a corner shop, bakery or café on a vacant plot in either neighbourhood; nearby residents choose it when it is the nearest open option.
- **Scenarios** — sandbox: send a storm to a chosen place, clear the skies, trigger an eruption, send a hiker up the volcano. Normal time keeps running.
- **Labels** — region names when zoomed out, local landmarks when close.

The strip under the clock shows the weather where you're looking, the volcano state and active closures.

## How the world works

- **Generation** (`src/engine/region.js`, `terrain.js`): heightfield with a seeded coastline and volcano → place the city by the shore and the suburbs inland → flatten their plateaus → carve a lake and a river → A* regional roads over the terrain (no sea crossings; bridges only where a road crosses the river; crossings become junctions) → trails, harbour pier, beach, vegetation, wildlife habitats and a validated boat route. Up to 6 bounded attempts, then a clear error.
- **People**: the original neighbourhood engine (households, schools, local jobs, weekday/weekend routines) runs in each suburb. Residents with city jobs commute; drivers walk to their car, drive the road graph, park, then walk; others ride a minibus taxi between ranks.
- **Vehicles** (`vehicles.js`): lane following on road polylines, spacing to the car ahead, junction locks so cars give way, a deadlock breaker, rain/storm speed limits, rerouting around closures; ambient city traffic and delivery vans; boats follow a loop in navigable water and shelter in harbour during storms.
- **Animals** (`animals.js`): deer, rabbits, goats and gulls graze, move together, rest at night, shelter in forests during rain and flee eruptions. Land animals only target and cross suitable ground.
- **Weather** (`weather.js`): moving cloud cells per day from the seed, plus sandbox storms. Districts experience different weather at the same time.
- **Volcano** (`volcano.js`): quiet → restless → active episodes from the seed; active eruptions close trails within 205 m of the crater (anyone at the summit evacuates; hikers reroute) and reopen them afterwards.
- **Time**: fixed 2-second ticks independent of frame rate and speed; rendering interpolates motion. Off-screen trips and regional time keep progressing.

## Saving

Autosaves to IndexedDB every 10 s, after interventions, scenarios and skips, and when the tab is hidden. The save (`version: 2`) stores the seed, clock, residents (including walkers mid-route and riders mid-drive), vehicles, animals, forced weather, volcano episodes, closures and opened shops; the world itself is regenerated from the seed. Unreadable saves — including saves from the earlier single-neighbourhood version — are moved to a backup slot rather than deleted, and a fresh region starts. Generating a new world always asks first.

## Tests

```bash
npm test             # engine unit tests (Vitest, Node — no browser): 40 tests
npm run test:e2e     # Playwright against the production build (desktop + Pixel 7 touch)
npm run check        # unit tests + production build
```

The e2e suite uses the locally installed Google Chrome (`channel: 'chrome'`) with SwiftShader software WebGL, so it is slow.

## Code layout

```
src/engine/        plain JS — runs in Node tests
  region.js        regional generation + validation
  terrain.js       heightfield, noise, flattening, sampling
  generate.js      block-grid districts (neighbourhood and city profiles)
  population.js    households, jobs, city commuters, car ownership
  schedule.js      daily agendas (incl. beach/lake/hike outings)
  sim.js           fixed-tick simulation, multimodal trips, hazards, saves
  vehicles.js      cars, taxis, traffic, boats
  animals.js       wildlife groups
  weather.js       moving weather cells
  volcano.js       volcanic episodes
src/scene/         React Three Fiber renderer (terrain, water, roads, districts merged per material, vehicles, animals, weather, volcano)
src/ui/            HUD panels, map, place browser, scenarios
tests/             Vitest engine tests
e2e/               Playwright walkthroughs
docs/CHECKPOINT.md verification log, performance notes and screenshots
```

## Not in this version

Passengers sharing a car, traffic lights, flooding or fire, building construction beyond opening shops, and saves from the earlier single-neighbourhood version.
