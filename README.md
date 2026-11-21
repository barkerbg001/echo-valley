# Uniseed

One seed, one living world. Uniseed is a browser-based globe explorer, living-world simulator and map creator.

- **Explore** a seeded planet from orbit, fly down to a region, and drop to street level among people, cars, boats, wildlife and weather.
- **Create Map**: shape terrain, draw roads and paths, place homes and workplaces, check that people can get to work, playtest it, and save it as another world.
- **My Worlds** keeps every saved and imported world in your browser.

Fully client-side: Vite + React + Three.js (React Three Fiber + Drei). No accounts, backend or API keys. All terrain, models and imagery are procedural and original to this project.

## Run

Requires Node 18+ (developed on Node 22 and 24).

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build:

```bash
npm run build
npm run preview    # serves dist/ on http://localhost:4173
```

## The start screen

| Action | What it does |
| --- | --- |
| **Continue** | Reopens the most recently played world at the same view (shown once a world has been played). |
| **Explore** | Opens the default planet, *Uniseed Prime* (seed `uniseed-prime`), in orbit. |
| **Create Map** | Starts a new map from a template and seed, a copy of one of your maps, or an imported map file. |
| **My Worlds** | Thumbnail, name, seed and last-played date for every world; open, edit (maps), rename, duplicate, export, delete (asks first), import a file, or grow a new planet or single region from a seed. |
| **Settings** | Graphics quality (Low / Medium / High), camera sensitivity, place labels, reduced motion. Remembered in this browser. |

If 3D graphics can't start, the start screen says so and the library still works (rename, duplicate, export, import, delete). Append `?nowebgl` to the URL to see that mode on any machine.

## A sample world tour (default planet)

1. **Explore**. Drag to spin the planet, scroll to zoom toward the cursor. The four labelled regions are real, separate places: *Ember Coast* (harbour city on an open coast), *Tollan Isle* (volcanic island), *Harlow Valley* (inland river valley with a dormant peak) and *Stonehaven Shore*.
2. **Search** → type `Ember Harbour` → pick the result marked *City · Ember Coast*. The camera flies across the globe, descends, and settles over the city.
3. **Street** (or **T**): you are standing on a real street. Hold **W** to glide along it, drag to look around, **A/D** to turn; at junctions you follow the street you are facing. **Exit street level** or **Esc** returns you to a rooftop view; the compass (bottom right) shows your bearing and one press faces north.
4. Click a car, then **Follow vehicle**. **Esc** stops following.
5. **Layers** → switch on *Roads and transit*, *Live activity*, *Terrain* or *Weather*. Each has a legend; closed roads and volcano-closed trails turn red on the route layer and on the small map.
6. **Measure** → click two points for ground and straight-line distance and elevation; **Save last point** makes a placemark. Placemarks appear in Search, on the map, and on the globe.
7. **Tours** → *First light: city, coast and volcano* flies orbit → Ember Harbour → Gull Strand → the Scoria Dome volcano on Tollan Isle. **Exit tour** stops at any point. Add your own stops with **Add this view as a stop**, reorder them, save, and play them back.
8. **Orbit** (or keep scrolling out at the top of the zoom range) returns to the globe. Reload the page and press **Continue**: you are back in orbit at the same view, with your placemarks, favourites and tours.

The original single-region scenarios still work inside any generated region: **Close path**, **Open shop**, **Scenarios** (storms, eruptions, a hiker), **Next morning** and **Skip to Saturday**. To play the classic seed, use **My Worlds → New world from a seed → Single region — coast → `maple-green-421`**.

## A map-creation walkthrough

1. **Create Map** → *Coastal town*, give it a name and seed → **Create and edit**. You get terrain plus a small, working harbour town.
2. **Raise / Lower / Smooth / Level**: drag on the ground. One drag is one undo step. **Sea level**: slide to preview — the water moves, the relief shows the new coast, and the panel lists what would flood — then **Apply**.
3. **Road**: click points; the line turns red where a segment can't be built (open sea, more than 120 m of water to bridge, through a building). Points snap to junctions and to existing roads; crossing another road creates a junction; short water gaps become bridges. **Enter**, double-click or **Finish** builds it. Roads and sidewalks bed themselves into the ground.
4. **Home**, **Workplace**, **Shop**, **School**, **Park**, landmarks: click to place. Buildings turn to face the nearest road. Select one to rename it, change what the simulation uses (shop type, jobs, storeys, household size), **Rotate**, **Move** or **Delete**.
5. The **Checks** panel updates after every edit: buildings with no access, flooded or stranded features, crossings without a junction, and *Disconnected* groups cut off from the rest of the map. **Show** flies to the problem; many have a one-press fix (for example **Connect with a road**).
6. **↶ / ↷** or **Ctrl/⌘ Z**, **Ctrl/⌘ Shift Z** undo and redo anything.
7. **▶ Playtest** runs a snapshot of the map. **Commutes** lists who walks or drives where — pick someone to follow them. **Back to the editor** returns to exactly the map you left; nothing that happened in the playtest is kept.
8. **Save** adds the map to My Worlds (unsaved work is kept as a draft and offered on the start screen). **Export** downloads a `.uniseed.json` file; **Import** always adds a new entry, so existing maps are never overwritten.

Other tools: **Paint land** (grass, forest, sand, heath, rock, lava field — forest grows trees), **Trees**, **Habitat** (deer, rabbits, goats, gulls), **Volcano** (one per map; trails near it close during eruptions), **Erase**, and **Start & scenario** (starting day, time, weather, eruption scenario, household size).

## Controls

| Action | Mouse / keyboard | Touch |
| --- | --- | --- |
| Orbit | left-drag, **Q / E** | one-finger drag |
| Pan | right-drag, **W A S D** or arrows | two-finger drag |
| Tilt | drag up/down, **R / F** | two-finger drag / ◢ ◣ buttons |
| Zoom toward the cursor | wheel, **+ / −** | pinch, ＋ － buttons |
| Centre on a spot | double-click the ground, or click the small map | tap the small map |
| Face north / whole region | **N** / **H**, compass button | compass button |
| Street level | **T**; **W/S** move, **A/D** turn, drag to look | Street button; ↑ ↓ ⟲ ⟳ buttons, drag to look |
| Select a person, car, boat, animal or building | click | tap |
| Play / pause, speed | **Space**, **1–5** | buttons |
| Search, layers, measure, orbit | **/**, **L**, **M**, **O** | buttons |
| Leave a tour, street level, follow or tool | **Esc** | the button on each bar |
| Shortcut guide | **?** | **?** button |

Camera flights are interruptible: any drag, scroll or key cancels them. With *Reduce motion* on they become instant cuts and the menu planet stops spinning.

Editor: left-drag paints while a brush is active (middle-drag orbits, right-drag pans; on touch, one finger paints and two fingers move the camera). Hover previews (ghost building, snap point, brush ring) need a mouse and are labelled as such; every tool also works by tapping.

## How the world works

- **Scale and coordinates** (`src/engine/geo.js`): one unit is one metre everywhere. The planet is a sphere of radius 60 km; positions are latitude/longitude. Each region is a 1.6 km square with a local frame (+x east, +z south, y metres above sea level) anchored at its latitude/longitude. Distances are shown in metres below 1 km and kilometres above.
- **Planet** (`planet.js`): a seeded height field drawn as a low-detail globe (land, ocean, ice, day/night from the world clock, atmosphere, clouds). Four regions are placed on it; their top-down pictures are laid on the surface at true scale. Only regions are playable — the rest of the globe is an honest backdrop.
- **Regions** (`region.js`, `terrain.js`): terrain first, then a city, two neighbourhoods, roads, trails, harbour, beach, vegetation and habitats. Three terrain styles — open coast, island, river valley — share one generator. Seeds without a style generate exactly as before.
- **Created maps** (`custommap.js`): a map document (terrain, land paint, habitats, junctions, paths, buildings, trees, optional volcano, start settings) is the single source of truth. The world — walking graph, road graph, entrances, kerb parking, bridges, biomes, habitats, boat route — is rebuilt from it after every edit, and validated by `mapcheck.js`.
- **People, vehicles, animals, weather, volcano**: as before (`sim.js`, `vehicles.js`, `animals.js`, `weather.js`, `volcano.js`). In created maps, car owners drive trips longer than 220 m and walk shorter ones; jobs go to the nearest reachable adults.
- **Time** (`catchup.js`, `src/app/session.js`): fixed 2-second ticks. A planet has one world clock; a region's local time is the clock plus its longitude offset, so the sun on the globe matches the time on the ground. Only the region on screen is simulated. When you return to a region it is brought to the clock with bounded work: gaps up to two game hours are replayed exactly; longer gaps put everyone where their day plan says they should be two hours earlier and replay those two hours. Closures, opened shops, forced storms and eruptions persist either way. Single regions and created maps keep their own clock and only run while open. At most two regions are held in memory; others are saved and dropped.

## Saving and files

IndexedDB database `uniseed`: world records, one simulation save per region, map documents, editor drafts. Autosaves every 10 s, on interventions and skips, when leaving a region, and when the tab is hidden. A save from the earlier single-save version (database `neighbourhood-sim`) is upgraded once into My Worlds as a region world and the old database is left untouched.

- **Map files** (`.uniseed.json`, `format: "uniseed-map"`, `version: 1`): the whole map document. Import validates size (4 MB limit), version and every field, and explains what is wrong with malformed or newer files.
- **World files** (`format: "uniseed-world"`): seed-based planets and regions export as their seed plus your placemarks, favourites and tours (simulation progress is not included).

## Quality settings

| | Low | Medium | High |
| --- | --- | --- | --- |
| Resolution cap | 1× | 1.5× | 2× |
| Shadows | off | 1024² | 2048² |
| Trees drawn | 35% | 75% | 100% |
| Sea mesh | 60² | 140² | 220² |
| Globe texture | 512×256 | 1024×512 | 2048×1024 |
| Globe clouds, antialiasing | off | on | on |

Measured numbers are in `docs/CHECKPOINT.md`.

## Tests

```bash
npm test             # engine unit tests (Vitest, Node — no browser)
npm run test:e2e     # Playwright against the production build (desktop + Pixel 7 touch)
npm run check        # unit tests + production build
```

The e2e suite uses the locally installed Google Chrome (`channel: 'chrome'`) with SwiftShader software WebGL, so it is slow. It covers the Explore journey, the Creator journey, the original regional scenarios, the no-WebGL library, editor drafts and a volcano scenario, and phone-sized touch runs of Explore, the region HUD and the editor.

## Code layout

```
src/engine/        plain JS — runs in Node tests
  geo.js           coordinate model, distances, time zones
  planet.js        seeded planet, region placement, default tour
  region.js        regional generation + validation (coast / island / valley)
  terrain.js       heightfield, noise, flattening, sampling
  generate.js      block-grid districts (neighbourhood and city profiles)
  custommap.js     map documents, templates, editing operations, world builder, population
  mapcheck.js      map warnings, sea-level preview, commute report
  history.js       undo / redo
  mapfile.js       versioned export / import with validation
  places.js        search index
  streetnav.js     street-level navigation network
  catchup.js       time catch-up for regions that were not on screen
  sim.js …         simulation, vehicles, animals, weather, volcano, schedules, population
src/app/session.js a world being played: regions, world clock, saves, search index
src/persistence/   world library (IndexedDB), legacy upgrade, settings
src/scene/         React Three Fiber: region scene, globe, custom-map renderer, layers, camera rig
src/ui/            start screen, library, Explore HUD and tools, map editor
tests/             Vitest engine tests
e2e/               Playwright journeys
docs/CHECKPOINT.md verification log, performance notes and screenshots
```

## Limits

- Regions are fixed 1.6 km tiles. A map's *region size* (0.8, 1.2 or 1.6 km) is the land area inside that tile; the rest is sea.
- The globe outside the four regions is low-detail backdrop: you cannot land there. A planet always has four regions.
- Created maps are separate worlds; they are not placed on a planet. Generated regions cannot be opened in the editor.
- Buildings face one of four directions. Roads are single carriageways with a walkable verge; there are no traffic lights, one-way streets or public transport in created maps (generated regions keep their minibus taxis).
- Zoom-toward-cursor on the globe works with the wheel; pinch zooms toward the centre. Tilt applies in regions, not in orbit.
- Simulation progress is not part of exported files, and a map's saved town restarts if the map is edited afterwards.
- Passengers sharing a car, flooding as an event, fire and construction over time are not simulated.
