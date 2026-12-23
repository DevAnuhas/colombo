# Drop-in models

Copy a self-contained glTF 2.0 binary to one of the paths below. Restart `pnpm dev` or run `pnpm build` and redeploy. Vite inventories files at startup so missing models never generate HTTP requests. Check `window.sim.loadedGlbs` for successfully parsed paths. Keep models small, especially pedestrians and traffic. Each supplied file loads during startup.

| Folder | Exact filenames |
| --- | --- |
| `vehicles/` | `tuktuk.glb`, `ctb-bus.glb`, `sedan.glb`, `scooter.glb`, `police.glb` |
| `npcs/` | `player.glb`, `pedestrian.glb`, `pedestrian-2.glb` |
| `landmarks/` | `lotus-tower.glb`, `wtc.glb`, `one-galle-face.glb`, `red-mosque.glb`, `galle-face-hotel.glb`, `old-parliament.glb`, `fort-station.glb` |

Use metres, Y up and +Z forward. Apply transforms and exclude cameras, lights, floors and unrelated props from the bounds. The loader centres the base, grounds the model and fits its overall vehicle length or character/landmark height. Draco and Meshopt compression are supported. Landmarks replace their mapped shells while retaining the original collision outlines. Use the complete complex for WTC and One Galle Face.

- **Vehicles** should have separate wheels or centred wheel bones. Use names like `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` or `Wheel_Front` and `Wheel_Rear`. The axle runs along X. Name front lamp meshes or materials `Headlight` or `Headlamp`, and red light meshes or materials `Brake` or `TailLight`. Wheels fused into a single body cannot turn independently. Supply the scooter without a rider and police body without a lightbar.
- **People** should have one skinned Mixamo-compatible skeleton and three embedded looping, in-place clips named `idle`, `walk` and `run`. Bake each clip against the same bind pose. Remove horizontal root motion. The game handles travel and jumping. A pedestrian can also stand in for the player.
- **Fallbacks** use the built-in models for absent or unreadable files and distant traffic and crowds. Check redistribution rights before deploying models from a marketplace.

## Texture credits

The 512 px WebP tiles are CC0 derivatives of Poly Haven's [Worn Asphalt](https://polyhaven.com/a/worn_asphalt), [Brick Pavement 02](https://polyhaven.com/a/brick_pavement_02), [Concrete Wall 004](https://polyhaven.com/a/concrete_wall_004), [Grey Plaster 02](https://polyhaven.com/a/grey_plaster_02) and ambientCG's [Facade 021 A](https://ambientcg.com/view?id=Facade021A) for curtain glass. Each set has a colour-corrected diffuse image, OpenGL normal map and packed AO (red), roughness (green) and metalness (blue). The worker repacks these into two GPU arrays. Draco is distributed under the Apache 2.0 license in `draco/LICENSE.txt`.
