"""The city beyond the tile grid, so no view ends at a bare edge: data/work/outskirts.json.

Looked at from afar and never driven into, so it is coarse: real roads, water, parks and four-sided footprints for a mile
around, only the towers further out, and trees along the seam.
"""

import json
import math
from collections import Counter

import numpy as np
import shapely
from shapely.geometry import box, shape

from common import DATA, EXTENT, FLOOR_M, GRID_X0, GRID_Z0, TILE, GRID_N, WORK, load, num, polygons, road_width, to_local, unit
from paint import FLAT, SHEET_ROOF, SHEETED, SLAB_ROOF, STYLE, TILE_ROOF, TILED, WALL, pick, rgb, ring

RING = 1500.0  # metres around the grid that get streets and houses
SEAM = 220.0  # metres around the grid that get trees
CLEAR = {"trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street"}
GREEN = {"park", "grass", "recreation_ground", "cemetery", "wood", "forest", "garden", "golf_course", "pitch", "meadow", "scrub", "wetland"}

union = shapely.union_all
layers = load("layers")
inner = EXTENT.buffer(-1, join_style="mitre")  # reaches a little under the tiles, or the sky shows through the seam
near = EXTENT.buffer(RING, join_style="mitre").difference(inner)
shapely.prepare([near, EXTENT])

houses, towers, roads, rails, lakes, greens, sands = [], [], [], [], [], [], []
with open(DATA / "around.geojsonseq") as f:
    for line in f:
        feat = json.loads(line)
        tags, kind = feat["properties"], feat["geometry"]["type"]
        way = kind == "LineString" and tags.get("tunnel", "no") == "no" and tags.get("area") != "yes"
        cover = {tags.get(k) for k in ("leisure", "landuse", "natural")}
        built = tags.get("building", "no") != "no"
        if not (way and ("highway" in tags or tags.get("railway") == "rail")) and not (kind.endswith("Polygon") and (built or cover & (GREEN | {"water", "beach", "sand"}))):
            continue
        geom = to_local(shape(feat["geometry"]))
        if way:
            if geom.intersects(near):
                if tags.get("railway") == "rail":
                    rails.append(geom.buffer(2.2, cap_style="flat"))
                elif tags["highway"].removesuffix("_link") in CLEAR and (w := road_width(tags)):
                    roads.append(geom.buffer(w / 2, quad_segs=2))
        elif built:
            centre, area, floors = shapely.centroid(geom), geom.area, num(tags.get("building:levels")) or 0
            height, gap = num(tags.get("height")) or 0, shapely.distance(geom, EXTENT)
            if gap <= 0 or area < 30:
                continue
            record = (feat["id"], geom, area, max(height, floors * FLOOR_M + 0.5 if floors else 0), tags, centre)
            if gap < RING - 20 and area > (45 if gap < 500 else 100):
                houses.append(record)
            elif gap >= RING - 20 and record[3] > 22:
                towers.append(record)
        elif "water" in cover:
            lakes += polygons(geom)
        elif geom.intersects(near):
            (sands if cover & {"beach", "sand"} else greens).append(geom)

ocean = layers["ocean"].simplify(3)
sea_near = ocean.intersection(near)
lake = union(lakes).simplify(2).intersection(layers["far"].difference(inner)).difference(ocean)
dry = near.difference(ocean).difference(lake)
road = union(roads).simplify(0.6).intersection(dry)
rail = union(rails).simplify(0.6).intersection(dry).difference(road)
sand = union([shapely.make_valid(g) for g in sands]).simplify(2).intersection(dry).difference(road)
grass = union([shapely.make_valid(g) for g in greens]).simplify(2).intersection(dry).difference(union([road, rail, sand]))
land = dry.difference(union([road, rail, sand, grass]))
beyond = layers["far"].difference(EXTENT.buffer(RING, join_style="mitre"))


def rings(geom, smallest=2.0):
    return [[np.round(np.asarray(r.coords)[:-1], 2).tolist() for r in (p.exterior, *p.interiors)] for p in polygons(geom) if p.area > smallest]


def building(fid, geom, area, height, tags, centre):
    """One solid on the ground: a rectangle where that is close enough, otherwise the footprint with its wiggles ironed out."""
    outline = max(polygons(geom), key=lambda p: p.area)
    frame = shapely.minimum_rotated_rectangle(outline)
    plain = outline.area > 0.72 * frame.area
    foot = frame if plain else shapely.Polygon(outline.exterior).simplify(2.5)
    if not foot.is_valid or foot.geom_type != "Polygon":
        foot = frame
    if not height:
        most = 1 if area < 80 else 2 if area < 400 else 4
        height = (1 + int(unit(fid, "floors") * most)) * FLOOR_M + 0.5 + unit(fid, "jitter") * 0.8
    r, works = unit(fid, "style"), tags.get("building") in ("warehouse", "industrial", "hangar", "roof") or (area > 1800 and height < 10)
    style = "shed" if works else ("balcony" if r < 0.45 else "glass" if r < 0.7 else "ribbon") if height > 24 else "shop" if r < 0.25 else "ribbon" if r < 0.35 and height > 9 else "plaster"
    pitched = plain and height < 15 and area < 6000 and (works or unit(fid, "tile") < 0.72)
    kind = FLAT if not pitched else SHEETED if works or unit(fid, "tile") > 0.42 else TILED
    return {"x": centre.x, "z": centre.y, "style": STYLE[style], "seed": int(unit(fid, "seed") * 255), "wall": rgb(pick(WALL[style], fid, "wall")),
            "roof": rgb(pick({FLAT: SLAB_ROOF, TILED: TILE_ROOF}.get(kind, SHEET_ROOF), fid, "roof")),
            "solids": [{"base": 0.0, "top": round(height, 2), "roof_kind": kind, "rings": [r := ring(foot.exterior.coords, True).tolist()], "edges": [[0] * len(r)]}]}


chunks = []
for i in range(-1, 3):
    for k in range(-1, 3):
        x, z = GRID_X0 + i * RING, GRID_Z0 + k * RING
        if EXTENT.contains(shapely.Point(x + 1, z + 1)):
            continue
        cell = box(x - 1, z - 1, x + RING + 1, z + RING + 1)
        surface = {n: rings(g.intersection(cell)) for n, g in (("land", land), ("road", road), ("rail", rail), ("grass", grass), ("sand", sand))}
        inside = [building(*h) for h in houses if x <= h[5].x < x + RING and z <= h[5].y < z + RING]
        if inside or any(surface.values()):
            chunks.append({"x": x + RING / 2, "z": z + RING / 2, "surface": surface, "buildings": inside})

# --- Trees along the seam, the same mix as the gardens inside. They join the others in scene.json. -----------------

scene = json.loads((WORK / "scene.json").read_text())
footprints = union([h[1].buffer(1.2) for h in houses if h[1].distance(EXTENT) < SEAM + 10])
open_land = union([land, grass]).intersection(EXTENT.buffer(SEAM, join_style="mitre")).difference(EXTENT).difference(footprints).difference(road.buffer(0.8))
shapely.prepare(open_land)
trees = 0
x0, z0, x1, z1 = open_land.bounds
for gx in np.arange(x0, x1, 16):
    for gz in np.arange(z0, z1, 16):
        key = f"{gx:.0f},{gz:.0f}seam"
        x, z, r = gx + unit(key, "x") * 13, gz + unit(key, "z") * 13, unit(key, "species")
        if unit(key, "p") < 0.55 and shapely.contains_xy(open_land, x, z):
            species = 0 if r < (0.7 if x < 500 else 0.24) else 1 if r < 0.62 else 2
            scene["trees"] += [round(x * 10), round(z * 10), species, round(70 + 50 * unit(key, "size")), int(unit(key, "turn") * 256)]
            trees += 1
(WORK / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))

(WORK / "outskirts.json").write_text(json.dumps({
    "chunks": chunks, "towers": [building(*t) for t in towers],
    "far": {"land": rings(beyond.difference(ocean).difference(lake), 400), "sea": rings(ocean.intersection(layers["far"].difference(inner)), 400), "lake": rings(lake, 60)},
}))
print(f"outskirts: {len(houses)} buildings within {RING:.0f} m of the grid and {len(towers)} towers beyond, {len(chunks)} chunks, "
      f"roads {road.area / 1e4:.0f} ha, parks {grass.area / 1e4:.0f} ha, {trees} trees along the seam, sea {sea_near.area / 1e4:.0f} ha")
