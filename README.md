<img src="assets/icon.svg" width="64" height="64" alt="">

# colombo

Explore central Colombo on foot or by vehicle, earn LKR from fares and checkpoint runs, and evade police patrols. Static files only: an offline pipeline bakes
OpenStreetMap and Overture Maps into 250 m binary tiles, and a Three.js app streams them.

Covered so far: Fort, Galle Face, Beira Lake, Slave Island, Pettah and the Lotus Tower (3 x 3 km, 144 tiles).

## Run it

Needs Node 24 and pnpm. The tiles are in the repo.

```sh
pnpm install
pnpm dev
```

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

Stop at the turquoise markers in a tuk-tuk to collect and deliver passengers. The timed run starts at the first amber marker
on Galle Road and continues via Station Road onto a narrow drivable stretch of the coarser Marine Drive outskirts.
Select a job again to cancel. Reset clears pursuit and jobs. Earnings last for the current page session.
When wanted, leave the police cones on the radar and stay out of sight until the countdown ends.

Landmark pins help you navigate. Reach each destination on foot or by vehicle.
See the [asset guide](web/public/assets/README.md) for optional GLB models and texture credits.

To change the map itself, `pnpm tiles` also needs [uv](https://docs.astral.sh/uv/) and
[osmium-tool](https://osmcode.org/osmium-tool/) (`brew install osmium-tool`). It downloads about 140 MB once and rewrites
`web/public/tiles`; the same sources give the same bytes, so commit whatever changed.

| Command | What it does |
| --- | --- |
| `pnpm tiles` | Full data pipeline. Delete `data/` first to pull fresh sources |
| `pnpm build` | Type check, then a deployable `web/dist`: Node only, no Python |
| `pnpm check` | Type check |
| `pnpm verify [url]` | Headless drive against a running server, at desktop and phone size: streaming, traffic, collision, landmark streets and disabled fast travel, minimap, thumb controls, frame rate, console errors, screenshots in `tester/out/`. For real numbers point it at `pnpm build && pnpm preview`, not the dev server |
| `pnpm verify:game [url]` | Playwright sandbox checks on desktop and mobile. Defaults to the production preview at port 4173. Includes both jobs, wanted stars, controls, FPS and four screenshots in `tester/out/` |
| `pnpm record-trailer` | Films `?trailer=1` of a fresh build into `trailer.mp4`: 16 s, 1080p, under 20 MB, ready for X. Fails on any page error. Takes about two minutes and needs [ffmpeg](https://ffmpeg.org) |
| `pnpm soak [traffic\|drives\|bridges]` | No browser: 150 minutes of traffic checked for overlaps and jams, 1,500 random drives checked for a wedged tuk-tuk, then every lane over a raised bridge checked for bumps and obstacles. Takes a few minutes |

## Deploy

Import the repo on Vercel and deploy; there is nothing to configure. `vercel.json` sets the build and lets browsers keep
tiles and scripts for a year, which is safe because every tile address carries the data revision. The link preview
(`web/public/og.jpg`) takes its address from the production domain Vercel passes to the build. Any other static host
works too: serve `web/dist`.

## How it fits together

- `pipeline/` runs in order: `fetch.sh`, `01_extract`, `02_merge_buildings`, `03_heights`, `05_roads_water`, `06_street_life`, `07_outskirts`, `08_tile`. Gaps in the numbers are later phases.
- Coordinates are metres from 6.9270, 79.8450: x east, y up, z south.
- Only about 2% of buildings have a mapped height. The rest are stable guesses by neighbourhood; correct one by adding a row to `pipeline/overrides/heights.csv`.
- Facade style, wall colour and roof are guessed by neighbourhood and building type; `pipeline/overrides/facades.csv` corrects single buildings. The Lotus Tower, Seema Malaka and the Red Mosque are modelled in code (`web/src/world/heroes.ts`, `redMosque.ts`) and placed by `heroes.json`.
- Tiles carry footprints, heights and facade traits, not meshes. `web/src/kit/` extrudes them in a worker, with ledges, signs, awnings and rooftop plant for buildings close to the camera.
- Bridges over water get a deck, parapets and piers from `pipeline/bridges.py`. Everything is stored flat; one height map per tile (`rise`) says how far a deck and its approaches lift the ground, and the meshes, traffic, tuk-tuk and camera all read that same map.
- Beyond the 3 x 3 km you can drive in, `07_outskirts.py` adds a coarse city from the same map data, 1.5 km deep, so the world has no visible edge.
- The texture worker combines CC0 WebP scans and procedural layers into texture arrays. Windows and shop interiors are ray-cast in the facade shader.
- `web/src/street/` holds trees, lamps, bus halts and the traffic, which drives on the left along the mapped roads.
- Landmark pins and starting spots are in `web/src/places.ts`. The minimap is drawn from the street data the traffic uses.
- `web/src/game/` owns player movement, the camera, jobs, routes, pedestrians, police, the game HUD and Web Audio.
- `web/src/render/` handles articulated models, HDR environments, two shadow cascades, lights and adaptive bloom. Touch devices start on Medium. Low bypasses the HDR post-processing pass.
- `web/src/trailer/` is the filmed tour behind `?trailer=1`: four scripted shots in `shots.ts`, no controls. `window.__stepTrailer(frame, fps)` draws any one frame, always the same way, once `window.__trailerReady` is true.
- Buildings of 45 m or more live in `base.bin`, which is always loaded, so the skyline never pops. Each building is drawn from exactly one file.
- The tile layout is documented at the top of `pipeline/08_tile.mjs`.
- `window.sim` exposes mode, vehicle, LKR, mission, waypoint, route, wantedStars, patrols, timeOfDay, graphicsQuality, loadedGlbs, fps and streaming metrics. Only the `?test=1` inspection mode provides `teleport(x, z, heading)` to inspect a location and `look(from, to, fov)` to pin the camera. Call `look()` to resume following.

## Data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and [Overture Maps Foundation](https://docs.overturemaps.org/attribution/),
including Google Open Buildings (CC BY 4.0) and Microsoft ML Buildings (ODbL). The app must keep showing this credit.
