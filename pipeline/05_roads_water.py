"""Ground: one non-overlapping surface map per tile, shoreline, lane markings -> data/work/ground.json.

Every square metre belongs to exactly one class, so no two ground surfaces are ever coplanar and
z-fighting between road, pavement, grass and water cannot happen.
"""

import json
import math
from collections import Counter

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, box

from common import EXTENT, GRID_N, GRID_X0, GRID_Z0, PATH_WIDTH, TILE, WORK, load, num, polygons, road_width

GREEN = {"grass", "park", "garden", "pitch", "playground", "recreation_ground", "meadow", "flowerbed", "scrub",
         "grassland", "wood", "forest", "greenfield", "golf_course"}
SAND = {"beach"}
PAVED = {"pedestrian"}
SIDEWALK_M = 2.2
MARKED = {"trunk", "primary", "secondary", "tertiary"}

layers = load("layers")
union = shapely.union_all


def area_union(classes):
    return union([g for a in layers["areas"] if a["class"] in classes for g in polygons(a["geom"])])


ways = [(r["geom"], r["tags"], w) for r in layers["roads"] if (w := road_width(r["tags"]))]
paths = [(r["geom"], PATH_WIDTH[c]) for r in layers["roads"] if (c := r["tags"]["highway"]) in PATH_WIDTH]

road = union([g.buffer(w / 2, quad_segs=5) for g, _, w in ways])
kerbed = union([g.buffer(w / 2 + SIDEWALK_M, quad_segs=5) for g, t, w in ways if t["highway"] != "service"])
water = union([layers["ocean"].intersection(EXTENT), layers["lakes"]])

# Highest priority first. Roads beat water, so bridges become causeways until there are real decks.
priority = [
    ("road", road),
    ("rail", union([r["geom"].buffer(1.6) for r in layers["rails"]])),
    ("path", union([g.buffer(w / 2) for g, w in paths] + [area_union(PAVED)])),
    ("water", water),
    ("sidewalk", kerbed),
    ("sand", area_union(SAND)),
    ("grass", area_union(GREEN)),
    ("land", EXTENT),
]
surface, taken = {}, shapely.Polygon()
for name, geom in priority:
    # A 2 cm grid matches the tile quantisation, so neighbouring classes keep identical vertices.
    geom = shapely.set_precision(geom.intersection(EXTENT).simplify(0.05), 0.02)
    surface[name] = geom.difference(taken, grid_size=0.02)
    taken = taken.union(geom, grid_size=0.02)

shore = surface["water"].boundary.difference(EXTENT.boundary.buffer(0.05))

# Lane lines, interrupted where three or more ways meet.
degree = Counter()
for g, _, _ in ways:
    pts = [tuple(np.round(p, 2)) for p in g.coords]
    degree.update(pts[1:-1] * 2 + [pts[0], pts[-1]])
junctions = shapely.STRtree([shapely.Point(p) for p, n in degree.items() if n >= 3])

marks = []  # each is a quad centre line: (x0, z0, x1, z1, width)
for g, tags, w in ways:
    if tags["highway"] not in MARKED or tags.get("junction") == "roundabout" or tags.get("lane_markings") == "no":
        continue
    lanes = int(num(tags.get("lanes")) or (1 if w < 6 else 2))
    for k in range(1, lanes):
        line = g.offset_curve(-w / 2 + k * w / lanes)
        for part in shapely.get_parts(line):
            for d in np.arange(3, part.length - 3, 9.0):
                a, b = part.interpolate(d), part.interpolate(d + 3)
                if not len(junctions.query(a, predicate="dwithin", distance=w / 2 + 4)):
                    marks.append((a.x, a.y, b.x, b.y, 0.14))
for r in layers["crossings"]:
    line = r["geom"].intersection(road)
    for part in shapely.get_parts(line):
        if part.geom_type != "LineString" or part.length < 3:
            continue
        for d in np.arange(0.6, part.length - 0.3, 1.1):
            a, b = part.interpolate(d - 0.05), part.interpolate(d + 0.05)
            dx, dz = (b.x - a.x) / 0.1, (b.y - a.y) / 0.1
            mx, mz = (a.x + b.x) / 2, (a.y + b.y) / 2
            marks.append((mx - dz * 1.5, mz + dx * 1.5, mx + dz * 1.5, mz - dx * 1.5, 0.5))


# The sea and the Beira system are drawn in different colours but share one shoreline.
drawn = {k: g for k, g in surface.items() if k != "water"}
drawn["sea"] = surface["water"].intersection(layers["ocean"], grid_size=0.02)
drawn["lake"] = surface["water"].difference(drawn["sea"], grid_size=0.02)


def water_on_right(line):
    """Orient a shoreline piece so quay walls and collision know which side is wet."""
    c = np.asarray(line.coords)
    i = int(np.argmax(np.hypot(*(c[1:] - c[:-1]).T)))
    dx, dz = c[i + 1] - c[i]
    length = math.hypot(dx, dz)
    mid = (c[i] + c[i + 1]) / 2
    probe = shapely.Point(mid[0] + dz / length * 0.1, mid[1] - dx / length * 0.1)
    return c if surface["water"].contains(probe) else c[::-1]


def rings(geom):
    return [[np.round(np.asarray(r.coords)[:-1], 2).tolist() for r in (p.exterior, *p.interiors)]
            for p in polygons(geom) if p.area > 0.02]


shapely.prepare(surface["water"])
tiles = []
for tx in range(GRID_N):
    for tz in range(GRID_N):
        x, z = GRID_X0 + tx * TILE, GRID_Z0 + tz * TILE
        cell = box(x, z, x + TILE, z + TILE)
        pieces = [l for l in shapely.get_parts(shapely.get_parts(shore.intersection(cell)))
                  if isinstance(l, LineString) and not l.is_empty]
        lines = shapely.get_parts(shapely.line_merge(MultiLineString(pieces)))
        tiles.append({
            "tx": tx, "tz": tz,
            "surface": {name: rings(shapely.intersection(geom, cell, grid_size=0.02)) for name, geom in drawn.items()},
            "shore": [np.round(water_on_right(l), 2).tolist() for l in lines],
            "marks": [np.round(m, 3).tolist() for m in marks
                      if x <= (m[0] + m[2]) / 2 < x + TILE and z <= (m[1] + m[3]) / 2 < z + TILE],
        })

# Coarse backdrop, always resident: "around" continues the tiles beyond the grid edge at the same height,
# "under" lies a few metres below them and only shows where a tile is not loaded.
far = {}
for name, area in (("around", layers["far"].difference(EXTENT)), ("under", EXTENT)):
    sea = layers["ocean"].simplify(3).intersection(area)
    lake = layers["lakes"].simplify(3).intersection(area).difference(sea)
    far[name] = {"sea": rings(sea), "lake": rings(lake), "land": rings(area.difference(sea).difference(lake))}

# Spawn on the northbound carriageway beside Galle Face Green (Sri Lanka drives on the left).
north = next(r["geom"] for r in layers["roads"] if r["tags"].get("name") == "Galle Face Centre Road"
             and r["geom"].length > 900 and r["geom"].coords[0][1] > r["geom"].coords[-1][1])
a, b = north.interpolate(240), north.interpolate(250)
spawn = {"x": round(a.x, 2), "z": round(a.y, 2), "heading": round(math.atan2(b.x - a.x, -(b.y - a.y)), 4)}

(WORK / "ground.json").write_text(json.dumps({"tiles": tiles, "far": far, "spawn": spawn}))

missed = union([s.intersection(EXTENT) for s in layers["segments"]]).difference(road.buffer(3)).length
total = union([s.intersection(EXTENT) for s in layers["segments"]]).length
print(f"ground: {len(ways)} drivable ways, {len(paths)} paths, {len(marks)} markings, shoreline {shore.length / 1000:.1f} km, "
      f"areas (ha) { {k: round(g.area / 1e4, 1) for k, g in surface.items()} }")
print(f"ground: sum of classes {sum(g.area for g in surface.values()) / 1e4:.2f} ha vs extent {EXTENT.area / 1e4:.2f} ha; "
      f"Overture road length missing from ribbons {missed / total:.1%}; spawn {spawn}")
