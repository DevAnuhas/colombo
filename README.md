<img src="assets/icon.svg" width="64" height="64" alt="">

# colombo

Drive a tuk-tuk through central Colombo in the browser. Static files only: an offline pipeline bakes
OpenStreetMap and Overture Maps into 250 m binary tiles, and a Three.js app streams them.

Covered so far: Fort, Galle Face, Beira Lake, Slave Island, Pettah and the Lotus Tower (3 x 3 km, 144 tiles).

## Run it

Needs Node 24, pnpm, [uv](https://docs.astral.sh/uv/) and [osmium-tool](https://osmcode.org/osmium-tool/) (`brew install osmium-tool`).

```sh
pnpm install
pnpm tiles   # downloads about 140 MB once, then writes web/public/tiles
pnpm dev
```

WASD or arrows drive, Space brakes, R restarts. `pnpm build` writes a deployable `web/dist`.

| Command | What it does |
| --- | --- |
| `pnpm tiles` | Full data pipeline. Delete `data/` first to pull fresh sources |
| `pnpm check` | Type check |
| `pnpm verify [url]` | Headless drive against a running server: streaming, traffic, collision, frame rate, console errors, four screenshots in `tester/out/`. For real numbers point it at `pnpm build && pnpm preview`, not the dev server |

## How it fits together

- `pipeline/` runs in order: `fetch.sh`, `01_extract`, `02_merge_buildings`, `03_heights`, `05_roads_water`, `06_street_life`, `08_tile`. Gaps in the numbers are later phases.
- Coordinates are metres from 6.9270, 79.8450: x east, y up, z south.
- Only about 2% of buildings have a mapped height. The rest are stable guesses by neighbourhood; correct one by adding a row to `pipeline/overrides/heights.csv`.
- Facade style, wall colour and roof are guessed by neighbourhood and building type; `pipeline/overrides/facades.csv` corrects single buildings. The Lotus Tower and Seema Malaka are modelled by hand in `web/src/world/heroes.ts` and placed by `heroes.json`.
- Tiles carry footprints, heights and facade traits, not meshes. `web/src/kit/` extrudes them in a worker, with ledges, signs, awnings and rooftop plant for buildings close to the camera.
- Every texture is drawn in code at start-up (`web/src/world/textures.worker.ts`); there are no image assets. Windows and shop interiors are ray-cast in the facade shader.
- `web/src/street/` holds trees, lamps, bus halts and the traffic, which drives on the left along the mapped roads.
- Light, haze and sky share one sun, in `web/src/world/atmosphere.ts`.
- Buildings of 45 m or more live in `base.bin`, which is always loaded, so the skyline never pops. Each building is drawn from exactly one file.
- The tile layout is documented at the top of `pipeline/08_tile.mjs`.
- `?test=1` exposes `window.sim` (position, speed, teleport, loaded tiles, traffic, `look` for a free camera).

## Data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and [Overture Maps Foundation](https://docs.overturemaps.org/attribution/),
including Google Open Buildings (CC BY 4.0) and Microsoft ML Buildings (ODbL). The app must keep showing this credit.
