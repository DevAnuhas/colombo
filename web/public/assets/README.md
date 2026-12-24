# Models and textures

Everything in `vehicles/` and `people/` ships with the game and is generated: change the scripts in `pipeline/models/` and run

```sh
pipeline/models/build.sh            # everything, or name what you changed: build.sh tuktuk saree
```

It needs Blender 5, ImageMagick and `pnpm install`. `fetch.mjs` downloads the sources to `data/models/`, except Quaternius' Universal Base Characters, whose zip you unpack there yourself. Whoever made them is credited in [`credits.html`](../credits.html), which the game links to; keep that in step.

- **Vehicles** (one script each, on top of `kit.py`) hold the meshes `body`, `glass`, `wheel`, `steer` and a coarse `far`, all on one atlas, and empties for the wheel hubs, the steering, a headlamp and the seats. They face -Z. Vertices carry ambient occlusion and what kind of lamp they are.
- **People** (`people.py`) are Quaternius' two bodies in clothes cut by `dress.py` and painted by `tailor.py`: a `near` and a `far` mesh. The picture's alpha says where the game may dye the cloth.
- **Motion** (`motion.mjs`) turns clips of Quaternius' Universal Animation Library into `web/src/render/motion.json`, which fits every body.

## Drop-in landmarks

Copy a self-contained glTF 2.0 binary to `landmarks/`, named `lotus-tower.glb`, `wtc.glb`, `one-galle-face.glb`, `red-mosque.glb`, `galle-face-hotel.glb`, `old-parliament.glb`, `fort-station.glb`. Restart `pnpm dev` or run `pnpm build` and redeploy. Vite inventories files at startup, so missing models never generate HTTP requests. Check `window.sim.loadedGlbs` for those in use.

Use metres, Y up and +Z forward. Apply transforms and exclude cameras, lights, floors and unrelated props from the bounds. The loader centres the base, grounds the model and fits its height. Draco and Meshopt compression are supported. Landmarks replace the model built in code and keep the mapped collision outlines. Use the complete complex for WTC and One Galle Face. Check redistribution rights before deploying models from a marketplace.

## Texture credits

The 512 px WebP tiles are CC0 derivatives of Poly Haven's [Worn Asphalt](https://polyhaven.com/a/worn_asphalt), [Brick Pavement 02](https://polyhaven.com/a/brick_pavement_02), [Concrete Wall 004](https://polyhaven.com/a/concrete_wall_004), [Grey Plaster 02](https://polyhaven.com/a/grey_plaster_02) and ambientCG's [Facade 021 A](https://ambientcg.com/view?id=Facade021A) for curtain glass. Each set has a colour-corrected diffuse image, OpenGL normal map and packed AO (red), roughness (green) and metalness (blue). The worker repacks these into two GPU arrays. Draco is distributed under the Apache 2.0 license in `draco/LICENSE.txt`.
