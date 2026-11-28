# Echo Valley

**One seed, one living world — in your browser, free and open source.**

Echo Valley is a browser-based planet explorer, living-world simulator, map creator and free-roam drive, all in one app. No accounts, no backend, no API keys: it runs entirely client-side and works offline once loaded.

| Mode | What you do |
| --- | --- |
| **Explore** | Start in orbit over one continuous procedural planet, come down anywhere — land or sea — and travel across it without loading screens, down to street level among people, cars, trains, boats, wildlife and weather. |
| **Create Map** | Shape terrain, draw roads, place homes and workplaces, check that people can get to work, playtest it and save it. |
| **Free Roam** | Drive a little racer through an endless, seeded valley of rolling hills, grass and water with a day–night cycle. No goals, just the view. |
| **My Worlds** | Every saved and imported world, kept in your browser. |

The planet can also be generated from the command line with `scripts/generate-world.mjs`.

Built with Vite, React and Three.js (React Three Fiber + Drei). Terrain, buildings, people, animals, boats and trees are procedural. Third-party assets (Kenney CC0 vehicles, Lucide icons, two ElevenLabs audio clips) are listed with their licences in [docs/ASSET_CREDITS.md](docs/ASSET_CREDITS.md). A comparison with other world and transport games is in [docs/COMPETITOR_FEATURE_MATRIX.md](docs/COMPETITOR_FEATURE_MATRIX.md).

> **History.** This repository combines two projects: *Echo Valley*, an infinite-terrain explorer built on Bruno Simon's MIT-licensed [infinite-world](https://github.com/brunosimon/infinite-world), and *Uniseed*, a seeded planet simulator and map editor. Both projects' git histories are kept. Internally the planet engine and its file formats still use the name `uniseed` (`.uniseed.json`, the `uniseed` IndexedDB database), so existing saves and exported maps keep working.

**Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md). **Licence:** [MIT](LICENSE).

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
| **Explore** | Opens the default continuous planet, *Uniseed Prime* (seed `uniseed-prime`), in orbit. |
| **Create Map** | Starts a new map from a template and seed, a copy of one of your maps, or an imported map file. |
| **My Worlds** | Thumbnail, name, seed and last-played date for every world; open, edit (maps), rename, duplicate, export, delete (asks first), import a file, or grow a new planet or single region from a seed. |
| **Free Roam** | Opens the endless valley (`/valley.html`). Same sound settings as the rest of the app. |
| **Settings** | Graphics quality (Low / Medium / High), render distance, volume, sound effects and ambience, background music, camera sensitivity, place labels, reduced motion. Remembered in this browser. |

If 3D graphics can't start, the start screen says so and the library still works (rename, duplicate, export, import, delete). Append `?nowebgl` to the URL to see that mode on any machine.

## Finding your way around

Explore and Create Map share one layout.

- **Sidebar** (left): a slim rail of tools. **Collapse** shrinks it to icons with tooltips; the choice is remembered. In Explore: *Search and places*, *Layers*, *Tours and placemarks*, *Edit roads*, *Selected* (when something is selected), *Settings*, *Help*; the world's name at the top opens the world menu (storms, exit).
- **Docked panel**: one panel at a time opens beside the rail and the map makes room for it, so what you are looking at stays in the middle of the view. On a small laptop (up to 1300 px wide) the panel lies over the edge of the map instead, and the map's controls move clear of it. **Esc** backs out: field, selection, then panel.
- **Selecting** a person, vehicle, boat, herd, train, station or town shows its details in the docked panel — never on top of the thing itself. *Follow* is in the panel; closing it returns to whatever panel you had open before.
- **On the map**: time and speed (top left), where you are (weather, ground, coordinates, nearest place), *Placemark*, *Street* and *Orbit* (top right), compass and small map (bottom right), and one stack of notices at the bottom (following, street level, tours, messages) that never overlap.
- **Phone**: the rail is a bottom toolbar and the panel a bottom sheet. Drag-handle at its top collapses it to its title so you can see the world; tap again to bring it back.
- **Create Map**: *Exit* at the top of the rail; **Tools** and **Checks** (with a count of problems) below. The panel has **Select / Erase** at the top, then tabs — **Terrain**, **Roads**, **Objects**, **Nature**, **Checks** — with the options for the chosen tool underneath and the details of whatever is selected in a card above the tabs. Undo, redo, save state, **Save**, **Export** and **Playtest** stay in a compact header over the map. The tool, tab and options are as you left them when you come back from a playtest.

## Free Roam: the endless valley

**Free Roam** on the start screen opens `valley.html`, a separate lightweight page (it does not load the planet engine, so it starts fast).

- **W A S D** or arrows drive, **Shift** boosts, **Space** jumps, drag to look around.
- **V** switches between the chase camera and a free-flying camera; **P** locks the pointer; **F** goes fullscreen; **B** toggles the debug panel (lil-gui + stats).
- **Seed** (top right): type any text and press **Go** to grow a different valley. The seed is in the URL (`valley.html?seed=hello`), so you can share a valley by its link.
- On phones and tablets an on-screen pad replaces the keyboard.
- Ambience (wind, birdsong by day, the engine while you drive) and music come from the same sound engine and volume settings as the rest of the app.
- **← Echo Valley** (top left) returns to the start screen.

The terrain is generated in a Web Worker with simplex noise, in chunks around the car that subdivide as you get closer; grass, water, sky, stars and the sun are custom GLSL shaders. The code is in `src/valley/` (vanilla Three.js, no React).

## The railway

Seed `uniseed-prime` has one passenger line, the **Eleport–Wrenehaven Railway**: 6.7 km of single track between **Eleport Station** (59.158°S 21.683°E) and **Wrenehaven Station** (56.521°S 24.781°E), crossing 23 chunk boundaries through forest beside the coast road. A three-car set (driving car, coach, driving car) shuttles all day: it leaves Eleport at :10, :30 and :50 past each hour from 05:30 to 23:10, takes 4 min 43 s, and leaves Wrenehaven eight minutes after each Eleport departure.

**The easiest way to see a departure:** Explore → **Search** → `Eleport Station` → the station's panel shows whether the train is at the platform and the next five departures. Press **Follow the train**, or **Follow the next passenger**: the clock jumps to the moment a resident sets out, and you go with them — walking to the station, waiting, boarding, riding to Wrenehaven, getting off and walking on to where they were going. Their panel lists each stage with its time. From a fresh start the first such trip is Rosa Dlamini's outing on the 10:30. Use **60×** to shorten the walk.

- **Layers → Railway** shows or hides station names, the line on the small map and the line seen from far off.
- Click the train to see where it is going, its next stop and how long until it gets there, its speed, and who is aboard (when it is near the view).
- The train's position is a function of the clock alone, so it keeps running wherever you are looking, and reloading mid-journey resumes the same journey. 36 residents of Eleport and 4 of Wrenehaven travel by train: weekday commuters and, about one day in three, retirees on a day out.
- Other seeds get a line where a town and a village 7–13 km apart can be joined within the limits (curves no tighter than about 250 m, gradients under 2.5 %, bridges under 220 m); 37 of 40 seeds tried did. `node scripts/generate-world.mjs --seed <seed> --out ./world-output` reports it, and `--place "Eleport Station"` describes a station.

## A route across the default planet

Seed `uniseed-prime`. Every name and coordinate below comes out of the generator; none is hand-placed, and the same route is there every time.

1. **Explore**. Drag to spin the planet, scroll to zoom toward the cursor. Towns and cities are labelled, but you do not need them: click any point, land or sea. A card names what is there (for example *Unnamed forest · 59.3°S 21.5°E · 6 m above sea level · 1.2 km from Eleport*); **Land here** — or simply keep zooming in — brings you down at that spot. The globe stays on screen until the first terrain is in place.
2. For this route, land on the coast near **59.36°S 21.45°E**, a little outside the town of **Eleport** (or use **Search** → `Eleport`). The coastline you saw from orbit is the coastline under you.
3. Travel with **W A S D**, drag, and the wheel. Terrain, roads, rivers, trees and buildings stream in around you; there is no edge to reach and no region to pick. The strip at the top shows weather, ground and height, coordinates, the nearest place and how many terrain tiles and chunks are loaded.
4. In Eleport, press **Street** (**T**) to stand on a generated street; **W** glides along it and follows the street you are facing at junctions. **Esc** returns to the free camera.
5. Click the town (or its name in Search). Its panel lists the roads out — Wrenehaven 7.3 km, Iselwick 11.4 km, Ulinhaven 39.6 km — and **Follow the next commuter out of town**. The clock jumps to just before the next resident leaves for work in another settlement and the camera rides with them. From a fresh start that is Zara Bello, leaving Eleport at 07:27 local time on Tuesday for a 42-minute drive down the coast road to the Ulinhaven Pharmacy; her panel shows the destination and how far along she is. Use **300×** to shorten the drive. The short hop is the *Eleport–Wrenehaven Road*: 7.3 km north-east through forest and farmland (23 chunks) to the village of **Wrenehaven** at **56.37°S 24.96°E**, driven every weekday morning by Quinn Chen, Neville Botha and Vusi Dlamini.
6. Reload the page mid-trip and press **Continue**: you are still following the same person on the same trip, and they arrive.
7. **Orbit** (**O**, or keep scrolling out) lifts you straight up from where you are; the globe appears centred on the same spot. Land again anywhere along the road — for example **58.00°S 23.65°E**, the middle of it — and the same road, forest and coast are there.
8. **Tours** has a built-in flight across this world, and you can add any view as a stop. **Placemark** saves a spot; placemarks show in Search, on the ground and on the globe.
9. **Edit roads**: tap points on the ground to draw a road. Ends join towns and roads they touch. **Finish** grades it into the terrain in every chunk it crosses and adds it to the route network; commuters use it if it is quicker. **Undo/Redo**, **Playtest** (the clock is put back when you return), **Save edits** or **Discard**. Edits are stored as an overlay on the planet, apart from the generated terrain.

Stations are in **Search** too (`Eleport Station`, `Wrenehaven Station`).

Older planets made of four separate regions still open from **My Worlds**, labelled *Classic planet (four separate regions)*, with their tools — layers, measure, **Close path**, **Open shop**, **Scenarios**, **Next morning**, **Skip to Saturday** — unchanged. To play the classic single-region seed, use **My Worlds → New world from a seed → Single region — coast → `maple-green-421`**.

## The planet generator

The browser and the command line run the same plain-JavaScript generator (`src/world/`).

```bash
node scripts/generate-world.mjs --seed maple-green-421 --out ./world-output
```

This writes, in about a second:

- `world-output/manifest.json` — `format: "uniseed-planet"`, `version: 1`, the seed, the generator version and the scale (chart width, planet radius, chunk size), then the compact global geography (elevation, moisture, biome and landmass grids at 256², base64), and every volcano, river, settlement and road with stable ids, names and coordinates.
- `world-output/map.bmp` — a picture of the whole chart.

Inspect any location, at a chosen level of detail:

```bash
node scripts/generate-world.mjs --seed uniseed-prime --out ./world-output --at -58.0,23.654 --detail 2 --radius 1
node scripts/generate-world.mjs --seed uniseed-prime --out ./world-output --place Wrenehaven --detail 2
```

| Option | Meaning |
| --- | --- |
| `--seed <text>` | The world seed (default `uniseed-prime`). |
| `--out <dir>` | Output folder (default `./world-output`). |
| `--at <lat,lon>` | A coordinate in degrees, south and west negative. Any point on the surface is valid, including open ocean, the antimeridian and the polar ice. |
| `--place <name>` | A generated settlement by name, instead of `--at`. |
| `--detail 0\|1\|2` | 0: the point (elevation, biome, nearest settlement). 1: the terrain grid of each chunk plus the roads, rivers, streets and trails crossing it. 2: also buildings, piers, tree counts and the residents of settlements in view. |
| `--radius <n>` | Chunks around the point: 0 is one chunk (384 m), 1 is 3×3, and so on. |
| `--overlay <file>` | A saved road-edit overlay to apply before describing the area. |

Area output is `area-<lat>_<lon>-d<detail>.json` (`format: "uniseed-area"`) and a matching `.bmp`. The command prints a JSON report of what it wrote.

**To reproduce a location** you need three things: the seed, the generator version (`generator` in the manifest; currently 1) and the latitude/longitude — the app shows them in the strip at the top of the screen. The same three always give the same terrain, roads, buildings and residents, in the browser and on the command line, whatever was loaded before. A chunk id such as `10/579/715` (level/column/row) names the same 384 m square everywhere.

### Detail at each zoom

| View | What is drawn | Resolution |
| --- | --- | --- |
| Orbit | The globe, painted from the planet's global geography: continents, oceans, islands, mountain ranges, climate, ice. City and town labels, your placemarks, day and night. | 768 m cells |
| High altitude (camera 30 km down to about 5 km away) | Quadtree terrain tiles from the same height function, roads as lines, settlement footprints and labels. | 1.5 km per vertex far away, about 100 m under the camera |
| Regional (about 5 km to 2.6 km) | Finer tiles: river valleys, graded road beds, coastlines and beaches, volcano cones. | 48 m to 24 m per vertex under the camera |
| Local (camera closer than 2.6 km; full detail within 0.8 / 1.1 / 1.5 km of the view at Low / Medium / High) | 384 m chunks with streets, sidewalk-width street beds, buildings, piers, trails, trees; residents, cars, vans, boats, herds, weather. | 12 m per vertex; objects at true size |
| Street level | The same chunks from eye height, moving along streets, roads and trails. | same |

Terrain height is one function of position (`World.height`), sampled more or less densely; it is never a different map at a different zoom. Away from the view, only the fine detail is dropped: the cache holds 260 terrain tiles and 90 chunks (or just what is on screen, where High quality shows more: about 280 and 100), and everything else is regenerated on demand.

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
| Search, orbit | **/**, **O** | buttons |
| Layers, measure (classic planets and regions) | **L**, **M** | buttons |
| Finish a road while editing roads | **Enter** | Finish button |
| Leave a tour, street level, follow or tool; clear the selection; close the panel | **Esc** | the button on each bar, ✕ on the panel |
| Shortcut guide | **?** | **?** button |

Camera flights are interruptible: any drag, scroll or key cancels them. With *Reduce motion* on they become instant cuts and the menu planet stops spinning.

Editor: left-drag paints while a brush is active (middle-drag orbits, right-drag pans; on touch, one finger paints and two fingers move the camera). Hover previews (ghost building, snap point, brush ring) need a mouse and are labelled as such; every tool also works by tapping.

## How the world works

### The continuous planet (`src/world/`)

- **One coordinate model** (`chart.js`): one unit is one metre. The planet is a Mercator chart 393,216 m around (1,024 chunks of 384 m), which makes a sphere of radius 62.6 km. `x` runs east and wraps at the antimeridian, `z` runs south. The chart ends at ±85° latitude, where a permanent ice sheet closes each pole; the camera stops there. Latitude/longitude, chart metres and chunk ids convert exactly both ways.
- **Global structure first** (`manifest.js`): building a world takes about half a second and fixes everything large — continents and oceans from noise on the sphere (so nothing lines up with the chart and the antimeridian has no seam), mountain ranges, moisture and climate zones, biomes, volcanoes, rivers traced downhill to the sea, settlement sites chosen where the land supports them (coasts, river mouths, flat fertile ground; none in deserts, ice or high mountains), a few remote outposts, and road corridors routed between neighbouring settlements.
- **One terrain model** (`world.js`): `World.height(x, z)` is the base elevation plus volcano cones, settlement terraces, graded road beds and carved river channels. The globe texture, distant tiles, local chunks, the simulation and the CLI all call it.
- **Chunks** (`tiles.js`): terrain tiles form a quadtree from level 3 to level 10. Each chunk's roads, rivers, streets, lots and trees are a pure function of the seed and the chunk id, so a chunk is identical whichever neighbour loaded first. Roads and rivers are single polylines defined once for the planet and clipped per chunk, so they meet exactly at chunk edges; each street belongs to exactly one chunk.
- **Settlements** (`settlement.js`): a village, town or city is planned whole — streets, lots, homes, shops, offices, school, park, harbour, trails, residents and their jobs — from its id, and cached (14 at a time).
- **Simulation** (`sim.js`): one world clock. Where a resident, van, boat, herd, storm or eruption is at any moment is a function of the seed, your road edits and the clock, so nothing needs to stay loaded: agents keep their ids, destinations and progress across chunk boundaries and after their chunks unload, distant activity costs nothing until you look, and a save is just the clock plus the storms and eruptions you forced. Local time follows longitude.
- **Railway** (`rail.js`): one line per world, routed over the terrain with limits on curvature and gradient, graded into `World.height` like a road (except on bridge spans), cut into chunk pieces that meet exactly at chunk edges. The train's position, each car's place on the curve, the timetable and every passenger's stage are functions of the clock.
- **Edits** (`overlay.js`): roads you draw are an overlay anchored to world coordinates, versioned and saved with the world record, separate from anything the generator produces.

### Classic regions and created maps (`src/engine/`)

- **Scale and coordinates** (`src/engine/geo.js`): one unit is one metre everywhere. The planet is a sphere of radius 60 km; positions are latitude/longitude. Each region is a 1.6 km square with a local frame (+x east, +z south, y metres above sea level) anchored at its latitude/longitude. Distances are shown in metres below 1 km and kilometres above.
- **Planet** (`planet.js`): a seeded height field drawn as a low-detail globe (land, ocean, ice, day/night from the world clock, atmosphere, clouds). Four regions are placed on it; their top-down pictures are laid on the surface at true scale. Only regions are playable — the rest of the globe is an honest backdrop.
- **Regions** (`region.js`, `terrain.js`): terrain first, then a city, two neighbourhoods, roads, trails, harbour, beach, vegetation and habitats. Three terrain styles — open coast, island, river valley — share one generator. Seeds without a style generate exactly as before.
- **Created maps** (`custommap.js`): a map document (terrain, land paint, habitats, junctions, paths, buildings, trees, optional volcano, start settings) is the single source of truth. The world — walking graph, road graph, entrances, kerb parking, bridges, biomes, habitats, boat route — is rebuilt from it after every edit, and validated by `mapcheck.js`.
- **People, vehicles, animals, weather, volcano**: as before (`sim.js`, `vehicles.js`, `animals.js`, `weather.js`, `volcano.js`). In created maps, car owners drive trips longer than 220 m and walk shorter ones; jobs go to the nearest reachable adults.
- **Time** (`catchup.js`, `src/app/session.js`): fixed 2-second ticks. A planet has one world clock; a region's local time is the clock plus its longitude offset, so the sun on the globe matches the time on the ground. Only the region on screen is simulated. When you return to a region it is brought to the clock with bounded work: gaps up to two game hours are replayed exactly; longer gaps put everyone where their day plan says they should be two hours earlier and replay those two hours. Closures, opened shops, forced storms and eruptions persist either way. Single regions and created maps keep their own clock and only run while open. At most two regions are held in memory; others are saved and dropped.

## Saving and files

IndexedDB database `uniseed`: world records, one simulation save per region, map documents, editor drafts. A continuous planet's record holds its seed, the clock, forced weather and eruptions, your view and who you were following, placemarks, tours and the road overlay (`version: 1`) — never terrain, which is regenerated. Planets saved before the continuous planet existed keep their records and open as classic planets; nothing is migrated or deleted. Autosaves every 10 s, on interventions and skips, when leaving a region, and when the tab is hidden. A save from the earlier single-save version (database `neighbourhood-sim`) is upgraded once into My Worlds as a region world and the old database is left untouched.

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

On the continuous planet, **Render distance** sets how far full detail (buildings, streets, trees, the finest terrain) is drawn around the view, in 384 m chunks: *Auto* follows the quality setting (0.8 / 1.1 / 1.5 km), or choose 3 to 8 chunks (1.2 to 3.1 km). It applies immediately, and the tile and chunk caches grow to hold what is on screen (8 chunks: up to 324 detailed chunks and about 710 terrain tiles). Measured numbers are in `docs/CHECKPOINT.md`; `node scripts/perf-world.mjs` repeats the planet measurements and `node scripts/perf.mjs` the classic ones.

## Sound

`src/audio/` plays three kinds of sound through Web Audio, starting at your first click, tap or key press (browsers do not allow sound before that):

- **Ambience** on the continuous planet: looping beds — wind, surf, rain, forest, town, car — whose volumes follow where you are (`mix.js`): surf near open water, birdsong in forest by day, town murmur inside a settlement, rain and thunder under a storm, a car when you follow a driver, more wind and less of everything else as you climb. Orbit has no ambience.
- **Effects**: a click on buttons, a whoosh when you descend, a pop when you place a road point or placemark, thunder.
- **Music**: one looping background track.

Clips are MP3 files in `public/audio/`, generated with ElevenLabs (sound effects v3, music v2.5); the prompts are kept in the ElevenLabs flow *Uniseed game audio*. `public/audio/manifest.json` lists the clips that are present. Any clip without a file is synthesised in the browser by `src/audio/synth.js` (filtered noise for wind, surf, rain and thunder; swept whistles for birds; a harmonic engine tone; a generative sixteen-bar music loop), so every sound always exists and the app works offline with no audio files at all. To replace a synthesised clip with a recorded or generated one, save it as `public/audio/<name>.mp3` and add its name to `clips`. `node scripts/render-audio.mjs ./audio-preview` writes the synthesised versions as WAV files for listening.

**Chunk loading**: while terrain and chunks are still streaming in, the status strip shows *Loading N chunks…*; chunks that arrive after the first view grow up out of the ground over about 0.4 s instead of popping in (switched off by *Reduce motion*).

## Tests

```bash
npm test             # engine unit tests (Vitest, Node — no browser)
npm run test:e2e     # Playwright against the production build (desktop + Pixel 7 touch)
npm run check        # unit tests + production build
```

The e2e suite uses the locally installed Google Chrome (`channel: 'chrome'`) with SwiftShader software WebGL, so it is slow (about 20 minutes). The desktop project is 1920×820, which leaves a map of about 1366 px beside the sidebar and docked panel; the phone project is Chrome's Pixel 7 emulation with touch (an emulated phone, not a device). Each test runs on one of the two and is skipped on the other.

| Spec | What it covers |
| --- | --- |
| `world.spec.js` | The continuous planet: unmarked landing, travel across chunks, street level, commuter across a reload, mountains and open sea, road editing; a phone run; a classic planet still opens |
| `rail.spec.js` | Station search, rail layer, a passenger's walk–wait–board–ride–alight–walk across chunk boundaries and a reload, train inspector and follow; station and train panels on the phone |
| `layout.spec.js` | Sidebar and docked panel: search and fly, layers, inspect and follow a vehicle, collapse and reopen, wheel and clicks not reaching the map; small-laptop overlay; keyboard and focus |
| `creator.spec.js` | The editor journey through the tabbed panel, drafts, volcano scenario; the editor by touch |
| `settings.spec.js` | Render distance; sound and chunk loading |
| `flow.spec.js`, `explore.spec.js` | Classic regional scenarios, the library without 3D graphics, classic phone HUD |

`node scripts/ui-shots.mjs <dir>` captures the interface at 1920×1080, 1280×720 and the phone size; `node scripts/model-shots.mjs <dir>` captures close-ups of the models.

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
src/world/         plain JS — the continuous planet; runs in Node, the CLI and the browser
  chart.js         coordinates, wrapping, chunk ids
  manifest.js      global geography, rivers, settlements, road corridors
  world.js         the authoritative terrain and feature lookup
  settlement.js    streets, lots and residents of one settlement
  tiles.js         terrain tiles, chunk contents, level-of-detail selection, bounded caches
  sim.js           schedule-driven residents, vans, boats, herds, weather, volcanoes
  rail.js          railway alignment, train kinematics, timetable
  overlay.js       road edits
src/valley/        Free Roam: vanilla Three.js game (State / View / Workers / GLSL shaders)
src/scene/world/    Agents.jsx and models.js (people, animals, boats, cars), kit.js and vehicleModels.js (Kenney cars), Rail.jsx and trainModels.js (track, stations, train)
src/ui/Shell.jsx    rail, docked panel, tabs, toggles; icons.jsx is the icon set; src/shell.css their styles
src/audio/         audio.js (Web Audio engine), mix.js (what you hear where), synth.js (procedural clips)
public/audio/      generated clips and manifest.json
  area.js          area descriptions for the CLI
scripts/           generate-world.mjs (planet CLI), render-audio.mjs, perf-world.mjs, perf.mjs
src/app/session.js a world being played: regions, world clock, saves, search index
src/persistence/   world library (IndexedDB), legacy upgrade, settings
src/scene/         React Three Fiber: region scene, globe, custom-map renderer, layers, camera rig
src/ui/            start screen, library, Explore HUD and tools, map editor
tests/             Vitest engine tests
e2e/               Playwright journeys
docs/CHECKPOINT.md verification log, performance notes and screenshots
```

## Limits

Continuous planet:

- One railway line with two stations and one train. There is no track laying, no second train or passing loop, no signalling and no freight; a road you draw across the line gets a crossing but is not re-graded to the rail. Station footpaths are straight and are not checked against roads.
- Passengers aboard are not drawn inside the cars. Clock times on a rider's plan use their home town's local time, which differs from the far station's by up to twelve minutes on this line.
- The classic four-region view and the playtest of a created map keep their older floating panels; they have the new icons but not the sidebar.
- The chart is Mercator: ground distances are true to the metre locally, but the same 384 m chunk covers less of the globe toward the poles, so high-latitude land looks larger on the ground than on the globe. The surface stops at the ice sheets near ±85°; you cannot cross a pole.
- Buildings, streets, trees, people and vehicles are drawn within the full-detail radius (0.8–1.5 km); beyond it you see terrain, roads, rivers and settlement footprints only.
- Vehicles travel at fixed speeds and do not queue, overtake or react to weather. Residents follow daily plans; there are no households changing, no shops opening or closing, and the classic interventions (Close path, Open shop, scenarios, skip to a day) are not available here.
- Only roads can be edited on the planet. Terrain, buildings and settlements cannot, and created maps are still separate worlds rather than places on the planet.
- Road edits cannot cross more than 160 m of water, and a new road joins the network only where it ends on a settlement or an existing road.
- Rivers are carved channels with a flat water surface per stretch; there are no lakes, waterfalls or tides. Boats keep to harbour loops.
- Pinch zooms toward the centre of the screen rather than between your fingers.
- Changing the generator will change every world; saves record the generator version so this can be detected, but there is no migration between versions yet.

Classic planets, regions and created maps:

- Regions are fixed 1.6 km tiles. A map's *region size* (0.8, 1.2 or 1.6 km) is the land area inside that tile; the rest is sea.
- The globe outside the four regions is low-detail backdrop: you cannot land there. A planet always has four regions.
- Created maps are separate worlds; they are not placed on a planet. Generated regions cannot be opened in the editor.
- Buildings face one of four directions. Roads are single carriageways with a walkable verge; there are no traffic lights, one-way streets or public transport in created maps (generated regions keep their minibus taxis).
- Zoom-toward-cursor on the globe works with the wheel; pinch zooms toward the centre. Tilt applies in regions, not in orbit.
- Simulation progress is not part of exported files, and a map's saved town restarts if the map is edited afterwards.
- Passengers sharing a car, flooding as an event, fire and construction over time are not simulated.
