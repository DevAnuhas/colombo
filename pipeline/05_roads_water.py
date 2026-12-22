"""Ground: one non-overlapping surface map per tile, kerbs, shoreline, lane markings, distance fields -> data/work/ground.json.

Every square metre belongs to exactly one class, so no two ground surfaces are ever coplanar and
z-fighting between road, pavement, grass and water cannot happen.
"""

import json
import math
from collections import Counter

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, box

from common import EXTENT, GRID_N, GRID_X0, GRID_Z0, PATH_WIDTH, TILE, WORK, load, num, polygons, road_width, save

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

# Carriageways and tracks lie 12 cm below everything else; a kerb stone stands wherever a road meets the higher ground.
frame = EXTENT.boundary.buffer(0.05)
shore = surface["water"].boundary.difference(frame)
kerb = surface["road"].boundary.difference(union([frame, surface["water"].buffer(0.05), surface["rail"].buffer(0.05)]))

# What the land does at the water's edge. "beach" slopes in, the rest are walls.
QUAYS = box(-780, -1665, 1000, -760)
beach = shore.intersection(surface["sand"].buffer(0.05))
rest = shore.difference(beach.buffer(0.05))
bridge = rest.intersection(union([surface["road"], surface["rail"]]).buffer(0.05))
rest = rest.difference(bridge.buffer(0.05))
sea = rest.intersection(layers["ocean"].buffer(1))
SHORE = {"beach": beach, "bridge": bridge, "quay": sea.intersection(QUAYS), "seawall": sea.difference(QUAYS), "lake": rest.difference(layers["ocean"].buffer(1.05))}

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


def facing(area, line):
    """Orient a boundary piece so that walls built along it look onto `area` (water, or carriageway)."""
    c = np.asarray(line.coords)
    i = int(np.argmax(np.hypot(*(c[1:] - c[:-1]).T)))
    dx, dz = c[i + 1] - c[i]
    length = math.hypot(dx, dz)
    mid = (c[i] + c[i + 1]) / 2
    probe = shapely.Point(mid[0] + dz / length * 0.1, mid[1] - dx / length * 0.1)
    return c if area.contains(probe) else c[::-1]


def rings(geom):
    return [[np.round(np.asarray(r.coords)[:-1], 2).tolist() for r in (p.exterior, *p.interiors)]
            for p in polygons(geom) if p.area > 0.02]


def lines_in(geom, cell, area):
    pieces = [l for l in shapely.get_parts(shapely.get_parts(geom.intersection(cell))) if isinstance(l, LineString) and not l.is_empty]
    return [np.round(facing(area, l), 2).tolist() for l in shapely.get_parts(shapely.line_merge(MultiLineString(pieces))) if l.length > 0.3]


# Distance fields, one sample every 2 m. The shaders read them for contact shade under walls, wear along the
# carriageway, the kerb step and surf. Bilinear sampling keeps straight edges exact.
STEP = 2.0
SAMPLES = int(TILE / STEP) + 1


def distance_to(geom, pts, limit):
    parts = [p for p in shapely.get_parts(shapely.segmentize(geom, 40))]
    if not parts:
        return np.full(len(pts), limit)
    coords = [np.asarray(g.coords) for g in shapely.get_parts(shapely.get_parts(parts))]
    segments = shapely.linestrings(np.concatenate([np.stack([c[:-1], c[1:]], axis=1) for c in coords]))
    out = np.full(len(pts), limit)
    (i, _), d = shapely.STRtree(segments).query_nearest(pts, max_distance=limit, return_distance=True, all_matches=False)
    out[i] = d
    return out


footprints = union([shapely.Polygon(s["rings"][0]) for b in json.loads((WORK / "buildings.json").read_text())["buildings"]
                    for s in b["solids"] if s["base"] < 2.5])
shapely.prepare([footprints, *surface.values()])
marked = union([g.buffer(w / 2) for g, t, w in ways if t["highway"] in MARKED])
crossroads = union([shapely.Point(p).buffer(9) for p, n in degree.items() if n >= 3 and marked.contains(shapely.Point(p))])
# Edge lines are drawn from the 2 m distance field, which cannot resolve the two sides of a slim median: leave those plain.
off_road = marked.buffer(8).difference(surface["road"])
slim = off_road.difference(off_road.buffer(-2.4).buffer(2.6))
ruled = marked.difference(crossroads).difference(slim.buffer(2.6))
shapely.prepare(ruled)
axis_x, axis_z = (np.arange(GRID_N * (SAMPLES - 1) + 1) * STEP + o for o in (GRID_X0, GRID_Z0))
gx, gz = np.meshgrid(axis_x, axis_z)  # rows run south
pts = shapely.points(gx.ravel(), gz.ravel())
inside = lambda g: shapely.intersects_xy(g, gx.ravel(), gz.ravel())  # counting the edge, so the rim of the grid belongs to it
wall_gap = np.where(inside(footprints), 0, distance_to(footprints.boundary, pts, 6.4))
road_depth = distance_to(surface["road"].boundary, pts, 8.7) * np.where(inside(surface["road"]), 1, -1)
surf = np.minimum(distance_to(beach, pts, 25) - 8, distance_to(shore.difference(beach.buffer(0.05)), pts, 25)) if not beach.is_empty else distance_to(shore, pts, 25)
wet = np.where(inside(surface["water"]), surf, -np.minimum(distance_to(shore, pts, 25), 6))
fields = np.stack([wall_gap * 39.8, (road_depth + 4) * 20, (wet + 8) * 10, inside(ruled) * 255], axis=-1)
fields = np.clip(np.round(fields), 0, 255).astype(np.uint8).reshape(len(axis_z), len(axis_x), 4)

shapely.prepare(surface["water"])
tiles, raster = [], []
for tx in range(GRID_N):
    for tz in range(GRID_N):
        x, z = GRID_X0 + tx * TILE, GRID_Z0 + tz * TILE
        cell = box(x, z, x + TILE, z + TILE)
        i, j = tz * (SAMPLES - 1), tx * (SAMPLES - 1)
        raster.append(fields[i:i + SAMPLES, j:j + SAMPLES].tobytes())
        tiles.append({
            "tx": tx, "tz": tz,
            "surface": {name: rings(shapely.intersection(geom, cell, grid_size=0.02)) for name, geom in drawn.items()},
            "shore": {name: lines_in(geom, cell, surface["water"]) for name, geom in SHORE.items()},
            "kerb": lines_in(kerb, cell, surface["road"]),
            "rails": [np.round(np.asarray(l.coords), 2).tolist() for r in layers["rails"]
                      for l in shapely.get_parts(shapely.get_parts(r["geom"].intersection(cell))) if l.geom_type == "LineString" and l.length > 1],
            "marks": [np.round(m, 3).tolist() for m in marks
                      if x <= (m[0] + m[2]) / 2 < x + TILE and z <= (m[1] + m[3]) / 2 < z + TILE],
        })

# Coarse backdrop, always resident, a few metres below the tiles: it only shows where one is not loaded.
floor = EXTENT.buffer(12, join_style="mitre")  # past the edge, so nobody looks through the step between the two
under_sea = layers["ocean"].simplify(3).intersection(floor)
under_lake = layers["lakes"].simplify(3).intersection(floor).difference(under_sea)
under = {"sea": rings(under_sea), "lake": rings(under_lake), "land": rings(floor.difference(under_sea).difference(under_lake))}

# Spawn on the northbound carriageway beside Galle Face Green (Sri Lanka drives on the left).
north = next(r["geom"] for r in layers["roads"] if r["tags"].get("name") == "Galle Face Centre Road"
             and r["geom"].length > 900 and r["geom"].coords[0][1] > r["geom"].coords[-1][1])
a, b = north.interpolate(240), north.interpolate(250)
spawn = {"x": round(a.x, 2), "z": round(a.y, 2), "heading": round(math.atan2(b.x - a.x, -(b.y - a.y)), 4)}

(WORK / "ground.json").write_text(json.dumps({"tiles": tiles, "samples": SAMPLES, "under": under, "spawn": spawn}))
(WORK / "fields.bin").write_bytes(b"".join(raster))
save("ground", {"surface": surface, "shore": SHORE, "footprints": footprints})

missed = union([s.intersection(EXTENT) for s in layers["segments"]]).difference(road.buffer(3)).length
total = union([s.intersection(EXTENT) for s in layers["segments"]]).length
print(f"ground: {len(ways)} drivable ways, {len(paths)} paths, {len(marks)} markings, "
      f"kerbs {kerb.length / 1000:.1f} km, shoreline (km) { {k: round(g.length / 1000, 1) for k, g in SHORE.items()} }, "
      f"areas (ha) { {k: round(g.area / 1e4, 1) for k, g in surface.items()} }")
print(f"ground: sum of classes {sum(g.area for g in surface.values()) / 1e4:.2f} ha vs extent {EXTENT.area / 1e4:.2f} ha; "
      f"Overture road length missing from ribbons {missed / total:.1%}; spawn {spawn}")
