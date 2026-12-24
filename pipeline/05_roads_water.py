"""Ground: one non-overlapping surface map per tile, kerbs, shoreline, lane markings, distance fields -> data/work/ground.json.

Every square metre belongs to exactly one class, so no two ground surfaces are ever coplanar and
z-fighting between road, pavement, grass and water cannot happen.
"""

import json
import math

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, box

import bridges
import markings
from common import EXTENT, GRID_N, GRID_X0, GRID_Z0, PATH_WIDTH, RISE_UNITS, TILE, WORK, height_at, load, polygons, save

GREEN = {"grass", "park", "garden", "pitch", "playground", "recreation_ground", "meadow", "flowerbed", "scrub",
         "grassland", "wood", "forest", "greenfield", "golf_course"}
SAND = {"beach"}
PAVED = {"pedestrian"}
SIDEWALK_M = 2.2

layers, streets = load("layers"), load("streets")
union = shapely.union_all


def area_union(classes):
    return union([g for a in layers["areas"] if a["class"] in classes for g in polygons(a["geom"])])


ways = [(LineString(e["line"]), e["tags"], 2 * e["half"]) for e in streets["edges"] if not e["up"]]
paths = [(r["geom"], r["tags"], PATH_WIDTH[c]) for r in layers["roads"] if (c := r["tags"]["highway"]) in PATH_WIDTH]
rails = [(r["geom"], r["tags"], 3.2) for r in layers["rails"]]

road = streets["road"]
kerbed = streets["walked"].buffer(SIDEWALK_M, quad_segs=5)
lawns = union([p.buffer(-0.35) for p, kind in streets["islands"] if kind == "grass"])  # with a kerb stone around them
water = union([layers["ocean"].intersection(EXTENT), layers["lakes"]])

# Bridges stand on decks with the water running on below. Everything else that crosses water, mapped as a bridge or not,
# is a causeway: roads beat water in the list below.
decks = [d for d in bridges.find(ways, paths, rails, water) if EXTENT.contains(d.area)]
bridges.raise_decks([d for d in decks if not d.area.intersects(streets["causeway"])], ways, rails)  # beside the foot of a ramp the street is level
deck = shapely.set_precision(union([d.area for d in decks]), 0.02)

# Highest priority first.
priority = [
    ("road", road),
    ("rail", union([g.buffer(w / 2) for g, _, w in rails])),
    ("path", union([g.buffer(w / 2) for g, _, w in paths] + [area_union(PAVED)])),
    ("water", water.difference(union([deck, streets["causeway"]]))),
    ("sidewalk", union([kerbed.difference(lawns), deck, streets["flyover"].buffer(0.5), streets["causeway"], *(p.difference(lawns) for p, _ in streets["islands"])])),
    ("sand", area_union(SAND)),
    ("grass", union([area_union(GREEN), lawns])),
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
wet_ground = surface["water"].union(shapely.set_precision(water, 0.02).intersection(deck, grid_size=0.02), grid_size=0.02)  # and what the decks cover
shore = surface["water"].boundary.difference(union([frame, deck.buffer(0.06)]))
kerb = surface["road"].boundary.difference(union([frame, surface["water"].buffer(0.05), surface["rail"].buffer(0.05)]))

# What the land does at the water's edge. "beach" slopes in, the rest are walls.
QUAYS = box(-780, -1665, 1000, -760)
beach = shore.intersection(surface["sand"].buffer(0.05))
rest = shore.difference(beach.buffer(0.05))
sea = rest.intersection(layers["ocean"].buffer(1))
SHORE = {"beach": beach, "quay": sea.intersection(QUAYS), "seawall": sea.difference(QUAYS), "lake": rest.difference(layers["ocean"].buffer(1.05))}
# Decks: a railing along the open edge that runs on a little way ashore, the bank underneath, and piers.
traffic = union([surface["road"], surface["rail"], surface["path"]]).buffer(0.7)
for kind in ("parapet", "guard"):
    rim = shapely.set_precision(union([d.area for d in decks if d.kind == kind]), 0.02).boundary
    SHORE[kind] = union([rim.intersection(surface["water"].buffer(0.06)), rim.intersection(water.buffer(3)).difference(traffic)])
SHORE["abutment"] = wet_ground.boundary.intersection(deck.buffer(-0.06))
SHORE["pier"] = union([p for d in decks for p in bridges.piers(d, water)])

lines, shapes = markings.paint(streets)


def strokes(lines):
    """Paint on a slope in short pieces, a hair higher, so that it follows the surface."""
    for x0, z0, x1, z1, w in lines:
        n = max(1, math.ceil(math.hypot(x1 - x0, z1 - z0) / 1.6)) if slopes.intersects(LineString([(x0, z0), (x1, z1)])) else 1
        dx, dz = x1 - x0, z1 - z0
        l = math.hypot(dx, dz) or 1
        nx, nz = dz / l * w / 2, -dx / l * w / 2
        for k in range(n):
            ax, az, bx, bz = x0 + dx * k / n, z0 + dz * k / n, x0 + dx * (k + 1) / n, z0 + dz * (k + 1) / n
            yield [0.035 if n > 1 else 0.02, ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz]


# The sea and the Beira system are drawn in different colours but share one shoreline.
drawn = {k: g for k, g in surface.items() if k != "water"}
drawn["sea"] = wet_ground.intersection(layers["ocean"], grid_size=0.02)
drawn["lake"] = wet_ground.difference(drawn["sea"], grid_size=0.02)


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
    return [np.round(facing(area, bent(l)), 2).tolist() for l in shapely.get_parts(shapely.line_merge(MultiLineString(pieces))) if l.length > 0.3]


# The height of the decks and the banks leading up to them, as one more field. The app bends the flat ground by it, so
# surfaces and lines are cut fine enough to follow wherever it is not zero.
STEP = 2.0
SAMPLES = int(TILE / STEP) + 1
axis_x, axis_z = (np.arange(GRID_N * (SAMPLES - 1) + 1) * STEP + o for o in (GRID_X0, GRID_Z0))
gx, gz = np.meshgrid(axis_x, axis_z)  # rows run south
rise = np.zeros(gx.shape)
for d in decks:
    if d.crown:
        x0, z0, x1, z1 = d.corridor.buffer(bridges.SIDE + 2).bounds
        i, j = np.ix_((axis_z >= z0) & (axis_z <= z1), (axis_x >= x0) & (axis_x <= x1))
        rise[i, j] = np.maximum(rise[i, j], d.lift(np.column_stack([gx[i, j].ravel(), gz[i, j].ravel()])).reshape(gx[i, j].shape))
rise = np.round(rise * RISE_UNITS).astype(np.uint8)
CUT = 2.5  # divides the tile, so neighbours are cut alike
lattice = np.arange(GRID_N * int(TILE / CUT) + 1) * CUT
raised = height_at(rise, *(g.ravel() for g in np.meshgrid(lattice + GRID_X0, lattice + GRID_Z0))).reshape(len(lattice), -1) > 0
rows, columns = np.nonzero(raised[:-1, :-1] | raised[1:, :-1] | raised[:-1, 1:] | raised[1:, 1:])
patches = shapely.box(GRID_X0 + columns * CUT, GRID_Z0 + rows * CUT, GRID_X0 + (columns + 1) * CUT, GRID_Z0 + (rows + 1) * CUT)
patch_tree, slopes = shapely.STRtree(patches), union(patches)
shapely.prepare(slopes)


def bent(line):
    return shapely.segmentize(line, CUT) if slopes.intersects(line) else line


def cut(geom, cell):
    """Rings of a surface inside a tile, in small pieces where the ground is not flat."""
    geom = union(polygons(shapely.intersection(geom, cell, grid_size=0.02)))  # without the lines it touches
    if not slopes.intersects(geom):
        return rings(geom)
    hill = union(polygons(shapely.intersection(geom, slopes, grid_size=0.02)))
    return rings(shapely.difference(geom, slopes, grid_size=0.02)) + [
        r for p in shapely.intersection(hill, patches[patch_tree.query(hill, predicate="intersects")], grid_size=0.02) for r in rings(p)]


# Distance fields, one sample every 2 m. The shaders read them for contact shade under walls, wear along the
# carriageway, the kerb step and surf. Bilinear sampling keeps straight edges exact.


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
shapely.prepare([footprints, wet_ground, *surface.values()])
pts = shapely.points(gx.ravel(), gz.ravel())
inside = lambda g: shapely.intersects_xy(g, gx.ravel(), gz.ravel())  # counting the edge, so the rim of the grid belongs to it
wall_gap = np.where(inside(footprints), 0, distance_to(footprints.boundary, pts, 6.4))
road_depth = distance_to(surface["road"].boundary, pts, 8.7) * np.where(inside(surface["road"]), 1, -1)
banks = wet_ground.boundary.difference(frame)
surf = np.minimum(distance_to(beach, pts, 25) - 8, distance_to(banks.difference(beach.buffer(0.05)), pts, 25)) if not beach.is_empty else distance_to(banks, pts, 25)
wet = np.where(inside(wet_ground), surf, -np.minimum(distance_to(banks, pts, 25), 6))
fields = np.stack([wall_gap * 39.8, (road_depth + 4) * 20, (wet + 8) * 10], axis=-1)
fields = np.clip(np.round(fields), 0, 255).astype(np.uint8).reshape(len(axis_z), len(axis_x), 3)

below = union(polygons(deck.intersection(wet_ground.buffer(0.3), grid_size=0.02)))  # the underside
shapely.prepare(surface["water"])
tiles, raster, heights = [], [], []
painted = [np.round(m, 3).tolist() for m in [*strokes(lines), *([0.02, *np.asarray(s).ravel()] for s in shapes)]]
in_tile = {}
for m in painted:  # a mark belongs to the tile its middle is in
    x, z = np.mean(m[1::2]), np.mean(m[2::2])
    in_tile.setdefault((int((x - GRID_X0) // TILE), int((z - GRID_Z0) // TILE)), []).append(m)
for tx in range(GRID_N):
    for tz in range(GRID_N):
        x, z = GRID_X0 + tx * TILE, GRID_Z0 + tz * TILE
        cell = box(x, z, x + TILE, z + TILE)
        i, j = tz * (SAMPLES - 1), tx * (SAMPLES - 1)
        raster.append(fields[i:i + SAMPLES, j:j + SAMPLES].tobytes())
        heights.append(rise[i:i + SAMPLES, j:j + SAMPLES].tobytes())
        tiles.append({
            "tx": tx, "tz": tz,
            "surface": {name: cut(geom, cell) if name not in ("sea", "lake") else rings(shapely.intersection(geom, cell, grid_size=0.02)) for name, geom in drawn.items()},
            "deck": cut(below, cell),
            "shore": {name: lines_in(geom, cell, wet_ground if name == "abutment" else surface["water"]) for name, geom in SHORE.items()},
            "kerb": lines_in(kerb, cell, surface["road"]),
            "rails": [np.round(np.asarray(bent(l).coords), 2).tolist() for r in layers["rails"]
                      for l in shapely.get_parts(shapely.get_parts(r["geom"].intersection(cell))) if l.geom_type == "LineString" and l.length > 1],
            "marks": in_tile.get((tx, tz), []),
        })

# Coarse backdrop, always resident, a few metres below the tiles: it only shows where one is not loaded.
floor = EXTENT.buffer(12, join_style="mitre")  # past the edge, so nobody looks through the step between the two
under_sea = layers["ocean"].simplify(3).intersection(floor)
under_lake = layers["lakes"].simplify(3).intersection(floor).difference(under_sea)
under = {"sea": rings(under_sea), "lake": rings(under_lake), "land": rings(floor.difference(under_sea).difference(under_lake))}

# Spawn on the northbound carriageway beside Galle Face Green (Sri Lanka drives on the left).
north = min((LineString(e["line"]) for e in streets["edges"] if e["tags"].get("name") == "Galle Face Centre Road" and e["line"][0][1] > e["line"][-1][1]),
            key=lambda g: g.distance(shapely.Point(92, 417)))
at = min(north.project(shapely.Point(92, 417)), north.length - 12)
a, b = north.interpolate(at), north.interpolate(at + 10)
spawn = {"x": round(a.x, 2), "z": round(a.y, 2), "heading": round(math.atan2(b.x - a.x, -(b.y - a.y)), 4)}

(WORK / "ground.json").write_text(json.dumps({"tiles": tiles, "samples": SAMPLES, "under": under, "spawn": spawn}))
(WORK / "fields.bin").write_bytes(b"".join(raster))
(WORK / "rise.bin").write_bytes(b"".join(heights))
save("ground", {"surface": surface, "shore": SHORE, "footprints": footprints, "deck": deck, "rise": rise})

raised_decks = [d for d in decks if d.crown]
print(f"bridges: {len(decks)} decks, {len(raised_decks)} of them raised by {min(d.crown for d in raised_decks):.2f} to {max(d.crown for d in raised_decks):.2f} m, "
      f"{len(shapely.get_parts(SHORE['pier']))} piers, steepest road {max(bridges.slope(p, lambda xz: height_at(rise, *xz.T)) for g, *_ in ways if slopes.intersects(g) for p in bridges.parts_of(g.intersection(slopes)) if p.length > 2):.1%}")
missed = union([s.intersection(EXTENT) for s in layers["segments"]]).difference(road.buffer(3)).length
total = union([s.intersection(EXTENT) for s in layers["segments"]]).length
print(f"ground: {len(ways)} drivable ways, {len(paths)} paths, {len(painted)} strokes of paint, "
      f"kerbs {kerb.length / 1000:.1f} km, shoreline (km) { {k: round(g.length / 1000, 1) for k, g in SHORE.items()} }, "
      f"areas (ha) { {k: round(g.area / 1e4, 1) for k, g in surface.items()} }")
print(f"ground: sum of classes {sum(g.area for g in surface.values()) / 1e4:.2f} ha vs extent {EXTENT.area / 1e4:.2f} ha; "
      f"Overture road length missing from ribbons {missed / total:.1%}; spawn {spawn}")
