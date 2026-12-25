# Colombo 3D

Drive a tuk-tuk around central Colombo in your browser. The streets and buildings come from open map data, and there is
nothing to install.

**[Play it at colombo-3d.vercel.app](https://colombo-3d.vercel.app)**, on a computer or a phone.

https://github.com/user-attachments/assets/05015a07-26fd-4a71-a2cc-4147d4558fa7

The map covers 3 x 3 km: Fort, Galle Face, Beira Lake, Slave Island, Pettah and the Lotus Tower. Pick up fares, race the
clock down the coast, get out and walk, or take a police bike and see how long you last.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Drive or walk | WASD or arrows | Steering pad and Go or Walk |
| Sprint | Hold Shift | Hold Sprint while walking |
| Brake / jump | Space | Brake / Jump |
| Enter or exit a nearby vehicle | F | Enter / Exit |
| Orbit the camera | Drag the scene | Swipe the scene |
| Horn | H | Horn |
| Jump to the next time of day | T | Time of day |
| Graphics / mute | Q / V | Quality / speaker |
| Tuk-Tuk Hustle / Checkpoint Run | M / G | Hustle / Run |
| Reset to the Galle Face start | R | Reset arrow |

- **Tuk-Tuk Hustle**: stop at the turquoise markers in a tuk-tuk to collect and drop off passengers.
- **Checkpoint Run**: a timed drive from the first amber marker on Galle Road, via Station Road, to a narrow stretch of Marine Drive.
- **Wanted**: leave the police cones on the radar and stay out of sight until the countdown ends.

Select a job again to cancel it. Reset clears jobs and pursuit. Earnings last until you close the page.

## Run it locally

Needs Node 24 and pnpm. The map tiles are in the repo.

```sh
pnpm install
pnpm dev
```

| Command | What it does |
| --- | --- |
| `pnpm tiles` | Full data pipeline. Delete `data/` first to pull fresh sources |
| `pnpm build` | Type check, then a deployable `web/dist`: Node only, no Python |
| `pnpm check` | Type check |
| `pnpm verify [url]` | Headless drive against a running server, at desktop and phone size: streaming, traffic, collision, landmark streets and disabled fast travel, minimap, thumb controls, frame rate, console errors, screenshots in `tester/out/`. For real numbers point it at `pnpm build && pnpm preview`, not the dev server |
| `pnpm verify:game [url]` | Playwright sandbox checks on desktop and mobile. Defaults to the production preview at port 4173. Includes both jobs, wanted stars, controls, FPS and four screenshots in `tester/out/` |
| `pnpm verify:sound [scene]` | Renders a drive in each vehicle and a street scene through the real mixer to `tester/out/sound-*.wav`. Listen to those after touching the sound |
| `pnpm sounds` | Downloads the recordings and cuts them again into `web/src/sounds/`. Needs ffmpeg. The table at the top of `pipeline/sounds.mjs` says where each one comes from |
| `pnpm record-trailer` | Films `?trailer=1` of a fresh build into `trailer.mp4`: 16 s, 1080p, under 20 MB, ready for X. Fails on any page error. Takes about two minutes and needs [ffmpeg](https://ffmpeg.org) |
| `pnpm soak [traffic\|drives\|bridges] [seed]` | No browser: 150 minutes of traffic checked for overlaps, jams, red lights and one-way streets, 1,500 random drives checked for a wedged tuk-tuk, then every way over a raised bridge or flyover checked for bumps and obstacles. Takes a few minutes; run one traffic seed (4, 11 or 12) per terminal to save time |

### Change the map

`pnpm tiles` rebuilds the map. It also needs [uv](https://docs.astral.sh/uv/) and
[osmium-tool](https://osmcode.org/osmium-tool/) (`brew install osmium-tool`). It downloads about 140 MB once and rewrites
`web/public/tiles`; the same sources give the same bytes, so commit whatever changed.

### Change a vehicle or a person

`pipeline/models/build.sh [name...]` rebuilds the models in `web/public/assets`. It needs [Blender](https://www.blender.org)
5 and ImageMagick (`brew install --cask blender`, `brew install imagemagick`). The
[asset guide](web/public/assets/README.md) says how they are put together, and covers drop-in landmarks and texture credits.

## Deploy

Import the repo on Vercel and deploy; there is nothing to configure. `vercel.json` sets the build and lets browsers keep
tiles and scripts for a year, which is safe because every tile address carries the data revision. The link preview
(`web/public/og.jpg`) takes its address from the production domain Vercel passes to the build. Any other static host
works too: serve `web/dist`.

## How it fits together

Static files only: an offline pipeline bakes OpenStreetMap and Overture Maps into 144 binary tiles of 250 m, and a Three.js
app streams them.

- `pipeline/` runs in order: `fetch.sh`, `01_extract`, `02_streets`, `03_merge_buildings`, `04_heights`, `05_roads_water`, `06_street_life`, `07_outskirts`, `08_tile`.
- Coordinates are metres from 6.9270, 79.8450: x east, y up, z south.
- `02_streets.py` turns mapped ways into streets: one carriageway per street with rounded corners, traffic islands, roundabouts, lane markings, stop lines, crossings, lights and signs. One-way streets and banned turns come from OpenStreetMap, and traffic, police and job routes read the same graph.
- What the map lacks was measured on satellite images and sits in `pipeline/overrides/`: `roads.csv` (kerbs and lanes), `roundabouts.csv`, `islands.csv`, `lights.csv` (junctions with lights the map does not have) and `flyovers.csv` (heights). A row in the wrong place stops the build with a message.
- Buildings that reach into a carriageway are cut back to the pavement by `03_merge_buildings.py`.
- The timing of the lights is an estimate and lives in `web/src/street/lights.ts`.
- Flyovers are a second level above the flat city: `web/src/street/flyovers.ts` draws them and tells wheels, traffic and collision how high the deck is.
- Only about 2% of buildings have a mapped height. The rest are stable guesses by neighbourhood; correct one by adding a row to `pipeline/overrides/heights.csv`.
- Facade style, wall colour and roof are guessed by neighbourhood and building type; `pipeline/overrides/facades.csv` corrects single buildings.
- Landmarks and named towers are modelled in code from photos, on their mapped outlines. `pipeline/overrides/heroes.json` lists them: `parts` names the outlines a model reads, `replaces` hides mapped buildings the model already covers. The models are in `web/src/world/landmarks/` (`towers.ts` holds the ordinary high-rises), wall patterns in `web/src/kit/looks.ts`. Seema Malaka and the Red Mosque are in `web/src/world/heroes.ts` and `redMosque.ts`. The app stops at startup if the list names a tower nothing draws.
- Tiles carry footprints, heights and facade traits, not meshes. `web/src/kit/` extrudes them in a worker, with ledges, signs, awnings and rooftop plant for buildings close to the camera.
- Bridges over water get a deck, parapets and piers from `pipeline/bridges.py`. Everything is stored flat; one height map per tile (`rise`) says how far a deck and its approaches lift the ground, and the meshes, traffic, tuk-tuk and camera all read that same map.
- Beyond the 3 x 3 km you can drive in, `07_outskirts.py` adds a coarse city from the same map data, 1.5 km deep, so the world has no visible edge.
- The texture worker combines CC0 WebP scans and procedural layers into texture arrays. Windows and shop interiors are ray-cast in the facade shader.
- `web/src/street/` holds trees, lamps, bus halts and the traffic, which drives on the left along the mapped roads.
- Landmark pins and starting spots are in `web/src/places.ts`. The minimap is drawn from the street data the traffic uses.
- `web/src/game/` owns player movement, the camera, jobs, routes, pedestrians, police, the game HUD and Web Audio.
- `web/src/render/` draws the vehicles and the people, instanced by model (`Vehicles.ts`, `People.ts`), HDR environments, two shadow cascades, lights and adaptive bloom. Touch devices start on Medium. Low bypasses the HDR post-processing pass.
- Who somebody is comes from their number (`wardrobe.ts`): look, clothes, height, gait. `Skeleton.ts` blends recorded motion on the CPU and bends arms and legs to reach handlebars, wheels and pegs (`seating.ts`); the graphics card reads the poses from a texture.
- `web/src/trailer/` is the filmed tour behind `?trailer=1`: four scripted shots in `shots.ts`, no controls. `window.__stepTrailer(frame, fps)` draws any one frame, always the same way, once `window.__trailerReady` is true.
- Buildings of 45 m or more live in `base.bin`, which is always loaded, so the skyline never pops. Each building is drawn from exactly one file.
- The tile layout is documented at the top of `pipeline/08_tile.mjs`.
- `window.sim` exposes mode, vehicle, LKR, mission, waypoint, route, wantedStars, patrols, timeOfDay, graphicsQuality, loadedGlbs, fps and streaming metrics. Only the `?test=1` inspection mode provides `teleport(x, z, heading)` to inspect a location, `look(from, to, fov)` to pin the camera and `walkers`, everybody on foot. Call `look()` to resume following.

## Data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and [Overture Maps Foundation](https://docs.overturemaps.org/attribution/),
including Google Open Buildings (CC BY 4.0) and Microsoft ML Buildings (ODbL). The app must keep showing this credit.

The vehicles build on models by Hariharan, Daniel Zhabotinsky, ProPolyModels, own.guest, idth006 and Silas6 (CC BY 4.0), the
people and their motion on work by Quaternius (CC0). [`credits.html`](web/public/credits.html) has the links; the app must keep linking to it.

Satellite images were only looked at to check and measure streets. No image or traced outline is in the repo.
