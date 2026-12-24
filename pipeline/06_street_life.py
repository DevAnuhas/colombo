"""Everything that stands or moves on the ground: trees, lamps, bus halts, traffic lights, signs, bollards, rocks, the traffic graph.

Writes data/work/scene.json, which 07_outskirts.py adds to. Positions are integers in decimetres, angles in 1/256 turns.
"""

import json
import math
from collections import Counter, defaultdict

import numpy as np
import shapely
from shapely.geometry import Point, box

from common import EXTENT, RISE_UNITS, WORK, height_at, load, num, polygons, unit
from controls import RANK, Graph
from markings import lane_plan

PALM, RAIN, BROAD, BUSH = 0, 1, 2, 3
TRUNK_GAP = {PALM: 3.6, RAIN: 7.5, BROAD: 5.0, BUSH: 1.6}  # least distance to the next trunk
CROWN = {PALM: 3.2, RAIN: 8.0, BROAD: 4.6, BUSH: 1.2}
CLEAR_WAYS = {"trunk", "primary", "secondary", "tertiary"}

layers, ground, streets = load("layers"), load("ground"), load("streets")
surface, footprints, deck, rise = (ground[k] for k in ("surface", "footprints", "deck", "rise"))
union = shapely.union_all
graph = Graph(streets)
edges, lines = graph.edges, graph.lines
ways = [(line, e["tags"], 2 * e["half"], e) for line, e in zip(lines, edges) if not e["up"]]
flyover = streets["flyover"]

# Only lamps follow the ground up to a bridge; everything else keeps to the level.
j, i = np.nonzero(rise > 0.1 * RISE_UNITS)
step = EXTENT.length / 4 / (len(rise) - 1)
banks = union(shapely.box(EXTENT.bounds[0] + (i - 1) * step, EXTENT.bounds[1] + (j - 1) * step, EXTENT.bounds[0] + (i + 1) * step, EXTENT.bounds[1] + (j + 1) * step))
blocked = union([surface["road"].buffer(0.7), surface["rail"].buffer(1.2), surface["water"].buffer(0.6), footprints.buffer(0.9), deck, banks, flyover.buffer(2)])
shapely.prepare([blocked, footprints, surface["road"], surface["water"]])
walls = shapely.STRtree(shapely.get_parts(shapely.segmentize(footprints.boundary, 30)))


def turn(angle):
    return int(round(angle / (2 * math.pi) * 256)) % 256


def heading(dx, dz):
    return math.atan2(dx, -dz)


def along(line, spacing, start=0.0):
    """Points every `spacing` metres with the unit direction of travel there."""
    for part in shapely.get_parts(shapely.get_parts(line)):
        for d in np.arange(start + spacing * 0.5, part.length, spacing):
            a, b = part.interpolate(d - 0.2), part.interpolate(d + 0.2)
            l = math.hypot(b.x - a.x, b.y - a.y) or 1
            yield (a.x + b.x) / 2, (a.y + b.y) / 2, (b.x - a.x) / l, (b.y - a.y) / l


# --- Traffic lights and signs ----------------------------------------------------------------------------------------

junctions = shapely.STRtree([Point(streets["pos"][p]) for p, arms in graph.at.items() if len(arms) >= 3])
no_post = union([surface["road"].buffer(0.25), surface["rail"].buffer(0.8), surface["water"], footprints.buffer(0.35), flyover.buffer(0.6)])
shapely.prepare(no_post)


def beside(i, d, forward, right=False, gap=0.7, slide=(0, 1, 2, 3, 4.5, 6)):
    """Where a post stands beside the traffic that passes `d` metres along an edge: behind the kerb on its left, or on the
    right. Gives the spot and the width of carriageway in front of it, or nothing when all of the kerb there is taken."""
    for back in slide:
        at = min(max(d - back if forward else d + back, 0.5), lines[i].length - 0.5)
        middle, t = graph.point(i, at)
        t = t if forward else -t
        out = np.array([t[1], -t[0]]) * (-1 if right else 1)
        ray = shapely.LineString([middle, middle + out * (edges[i]["half"] + 7)]).intersection(surface["road"])
        lane = [p for p in shapely.get_parts(ray) if p.distance(Point(middle)) < 0.1]
        for more in (0, 0.5, 1) if lane else ():
            x, z = middle + out * (lane[0].length + gap + more)
            if not shapely.contains_xy(no_post, x, z) and shapely.contains_xy(EXTENT, x, z):
                return x, z, lane[0].length + more, t
    return None


lights, poles = [], []  # stop lines per set of lights, and the poles that show them
for k, s in enumerate(streets["signals"]):
    here = [a for a in s["approaches"] if shapely.contains_xy(EXTENT, *a["xy"])]
    lights.append((s["phases"], [(a["edge"], a["end"], a["at"], a["phase"]) for a in here]))
    for a in here:
        i, forward = a["edge"], a["end"] == 1
        oneway, room = edges[i]["oneway"], edges[i]["half"] * (2 if edges[i]["oneway"] else 1)
        first = beside(i, a["at"], forward)
        # A long arm holds a second head over the outer lanes. Where there is a median, a pole on it does the same.
        second = beside(i, a["at"], forward, right=True, slide=(0, 1, 2)) if oneway and room > 5.5 else None
        for spot, arm in ((first, room > 6 and not second), (second, not first)):
            if spot:
                x, z, out, t = spot
                poles.append((x, z, turn(heading(*t)), k, a["phase"], min(out + edges[i]["half"] * 0.45, 6.5) if arm else 0))

ONE_WAY, NO_ENTRY = 0, 1
signs, taken = [], defaultdict(list)
tree = shapely.STRtree(lines)


def divided(i):
    """One half of a street whose other half runs beside it."""
    middle, t = graph.point(i, lines[i].length / 2)
    for j in tree.query(Point(middle).buffer(24), predicate="intersects"):
        if j != i and edges[j]["oneway"] and not edges[j]["ring"] and graph.driven[j]:
            p, u = graph.point(j, lines[j].project(Point(middle)))
            if u @ t < -0.8 and abs((p - middle) @ t) < 6:
                return True
    return False


for i, e in enumerate(edges):
    if not e["oneway"] or e["ring"] or e["link"] or e["up"] or not graph.driven[i] or lines[i].length < 22 or divided(i):
        continue
    for end, sign in ((0, ONE_WAY), (1, NO_ENTRY)):
        if len(graph.at[graph.node(i, end)]) < 3:
            continue
        d = streets["mouth"].get((i, end), 3) + 1.5
        # Whoever would drive in the wrong way sees the plate from the far end, on both sides of the street.
        for right in (False,) if sign == ONE_WAY else (False, True):
            spot = beside(i, lines[i].length - d if end else d, end == 0, right=right)
            if spot and all(math.dist(spot[:2], o) > 9 for o in taken[sign]):
                taken[sign].append(spot[:2])
                signs.append((spot[0], spot[1], turn(heading(*spot[3])), sign))

# Nothing grows between a driver and the lights.
sight = union([shapely.LineString([(x, z), (x - math.sin(r * math.tau / 256) * 34, z + math.cos(r * math.tau / 256) * 34)]).buffer(2.4) for x, z, r, *_ in poles])
blocked = union([blocked, sight])
shapely.prepare(blocked)

# --- Trees ---------------------------------------------------------------------------------------------------------

trees, cells = [], defaultdict(list)
source = Counter()


def crowded(x, z, gap):
    cx, cz = int(x // 10), int(z // 10)
    return any(math.hypot(x - t[0], z - t[1]) < gap for i in (-1, 0, 1) for j in (-1, 0, 1) for t in cells[cx + i, cz + j])


def plant(x, z, species, origin, forced=False):
    if not forced and (crowded(x, z, TRUNK_GAP[species]) or shapely.contains_xy(blocked, x, z) or not shapely.contains_xy(EXTENT, x, z)):
        return False
    key = f"{x:.1f},{z:.1f}"
    size = 0.78 + 0.44 * unit(key, "size")
    # Crowns are pruned back from walls rather than growing through them.
    room = walls.query_nearest(Point(x, z), max_distance=12, return_distance=True)[1]
    if not forced and len(room) and 1.1 < room[0] < 2.2:
        return False  # a gap that a tuk-tuk gets into but not out of
    if species != PALM and len(room):
        size *= min(1.0, max(0.42, (room[0] + 1.6) / CROWN[species]))
    trees.append((x, z, species, size, unit(key, "turn")))
    cells[int(x // 10), int(z // 10)].append((x, z))
    source[origin] += 1
    return True


def coastal(x, z):
    return x < 60 + max(0, z) * 0.32 and z > -420


def species_at(x, z, key):
    r = unit(key, "species")
    if coastal(x, z):
        return PALM if r < 0.82 else BROAD
    if x > 1300:
        return RAIN if r < 0.62 else BROAD if r < 0.92 else PALM
    return RAIN if r < 0.38 else BROAD if r < 0.74 else PALM


moved = 0
for t in layers["trees"]:  # every mapped tree is drawn; a few sit on our estimated road widths and shift to the verge
    x, z = t["geom"].x, t["geom"].y
    kind = RAIN if num(t["tags"].get("diameter_crown")) or "Banyan" in t["tags"].get("name", "") else BROAD if "name" in t["tags"] else species_at(x, z, t["id"])
    if shapely.contains_xy(blocked, x, z):
        spots = [(x + math.cos(a) * r, z + math.sin(a) * r) for r in np.arange(0.6, 9, 0.6) for a in np.arange(0, 6.28, 0.52)]
        free = ~shapely.contains_xy(blocked, *np.array(spots).T)
        if free.any():
            x, z = spots[int(np.argmax(free))]
            moved += 1
    plant(x, z, kind, "mapped", forced=True)
for k, row in enumerate(layers["tree_rows"]):
    for x, z, *_ in along(row, 8.5):
        plant(x, z, species_at(x, z, f"row{k}"), "mapped row")

green_areas = [(a["class"], p) for a in layers["areas"] for p in polygons(a["geom"].intersection(EXTENT))]
galle_face = max((p for c, p in green_areas if c in ("park", "grass", "recreation_ground") and p.intersects(Point(60, 300).buffer(80))),
                 key=lambda p: p.area)
for inset, spacing in ((4.0, 10.5), (13.0, 19.0)):  # palms ring the Green and leave the middle open for kites and cricket
    for x, z, *_ in along(galle_face.buffer(-inset).boundary, spacing):
        j = f"{x:.0f},{z:.0f}"
        plant(x + (unit(j, "jx") - 0.5) * 4, z + (unit(j, "jz") - 0.5) * 4, PALM, "Galle Face")
for line, tags, w, _ in ways:
    if "Galle Face" not in tags.get("name", "") and tags.get("name") != "Galle Road":
        continue
    for side in (-1, 1):
        for x, z, dx, dz in along(line, 12):
            if coastal(x, z):
                plant(x + side * dz * (w / 2 + 1.5), z - side * dx * (w / 2 + 1.5), PALM, "Galle Face")

for x, z, dx, dz in along(union(list(ground["shore"]["lake"].geoms)), 8.0):  # lake banks; water lies on either side of the raw line
    r = unit(f"{x:.0f},{z:.0f}", "bank")
    for side in (-1, 1):
        inland = 2.6 + 3.2 * r
        if r < 0.85:
            plant(x + side * dz * inland, z - side * dx * inland, PALM if r < 0.34 else RAIN if r < 0.62 else BROAD, "Beira banks")

for line, _, w, e in ways:  # avenue trees: the rain-tree tunnels of Cinnamon Gardens, thinner downtown
    if e["cls"] not in CLEAR_WAYS or e["link"]:
        continue
    for side in (-1, 1):
        for x, z, dx, dz in along(line, 15 if w > 8 else 17, start=(side + 1) * 3.5):
            chance = 0.85 if x > 1250 else 0.5 if z > 300 else 0.24
            if not coastal(x, z) and z > -1000 and unit(f"{x:.0f},{z:.0f}{side}", "avenue") < chance:
                plant(x + side * dz * (w / 2 + 1.5), z - side * dx * (w / 2 + 1.5), RAIN if x > 700 else BROAD, "avenues")


def scatter(area, spacing, chance, origin, pick):
    x0, z0, x1, z1 = area.bounds
    shapely.prepare(area)
    for i, gx in enumerate(np.arange(x0, x1, spacing)):
        for k, gz in enumerate(np.arange(z0, z1, spacing)):
            key = f"{gx:.0f},{gz:.0f}{origin}"
            x, z = gx + unit(key, "x") * spacing, gz + unit(key, "z") * spacing
            if unit(key, "p") < chance and shapely.contains_xy(area, x, z):
                plant(x, z, pick(x, z, key), origin)


play = union([p for c, p in green_areas if c in ("pitch", "playground")] + [galle_face.buffer(2)])
parks = union([p for c, p in green_areas if c in ("park", "garden", "wood", "forest", "scrub")]).difference(play)
scatter(parks, 9.5, 0.8, "parks", species_at)
scatter(surface["grass"].difference(parks).difference(play), 12, 0.6, "lawns", species_at)
port = box(-780, -1665, 900, -980)
gardens = surface["land"].difference(port)
scatter(gardens.intersection(box(1200, -400, 2220, 1335)), 12, 0.7, "gardens", species_at)
scatter(gardens.difference(box(1200, -400, 2220, 1335)), 15, 0.42, "gardens", species_at)
scatter(union([parks, surface["grass"].difference(play)]), 11, 0.4, "shrubs", lambda *_: BUSH)

# Seema Malaka stands clear of our own planting (mapped trees, which come first in the list, stay) except for its Bodhi tree.
temple, before = box(1034, 1090, 1092, 1156), len(trees)
trees = [t for i, t in enumerate(trees) if i < source["mapped"] or not temple.contains(Point(t[:2]))]
trees.append((1083.6, 1137.4, BROAD, 1.1, 0.3))
print(f"street life: {before - len(trees) + 1} plants cleared around Seema Malaka")

# --- Street furniture ----------------------------------------------------------------------------------------------

lamps, lamp_cells = [], defaultdict(list)
for line, _, w, e in ways:
    if e["cls"] not in ("trunk", "primary", "secondary"):
        continue
    for side in ((1,) if e["oneway"] else (1, -1)):
        for x, z, dx, dz in along(line, 29, start=0 if side == 1 else 14.5):
            px, pz = x + side * dz * (w / 2 + 0.55), z - side * dx * (w / 2 + 0.55)
            cell = int(px // 16), int(pz // 16)
            near = any(math.hypot(px - a, pz - b) < 15 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in lamp_cells[cell[0] + i, cell[1] + j])
            if near or shapely.contains_xy(no_post, px, pz) or len(junctions.query(Point(px, pz), predicate="dwithin", distance=5)):
                continue
            lamp_cells[cell].append((px, pz))
            lamps.append((px, pz, turn(heading(-side * dz, side * dx)), float(height_at(rise, px, pz))))  # the arm reaches over the carriageway

# Flyovers: lamps on the parapet, and piers that keep clear of the streets and tracks below.
piers, below = [], union([surface["road"], surface["rail"]]).buffer(0.9)
shapely.prepare(below)
for i, e in enumerate(edges):
    if not e["up"]:
        continue
    at = shapely.line_locate_point(lines[i], shapely.points(e["line"]))
    for d in np.arange(15, lines[i].length, 29):
        p, t = graph.point(i, d)
        x, z = p + np.array([t[1], -t[0]]) * (e["half"] + 0.42)
        if (h := float(np.interp(d, at, e["heights"]))) > 0.8 and not any(o["up"] and o is not e and lines[k].distance(Point(x, z)) < o["half"] + 1 for k, o in enumerate(edges)):
            lamps.append((x, z, turn(heading(-t[1], t[0])), h + 0.8))
    for d in np.arange(4, lines[i].length, 21):
        for slide in (0, 2, -2, 4, -4, 6, -6, 8, -8):
            p, t = graph.point(i, d + slide)
            h = float(np.interp(d + slide, at, e["heights"]))
            if 0 < d + slide < lines[i].length and h > 3.2 and not shapely.contains_xy(below, *p) and all(math.dist(p, o[:2]) > 9 for o in piers):
                piers.append((*p, turn(heading(*t)), h, e["half"]))
                break

main = [(g, w) for g, _, w, e in ways if e["cls"] in CLEAR_WAYS | {"unclassified", "residential"}]
main_tree = shapely.STRtree([g for g, _ in main])
stops = []
for s in layers["bus_stops"]:
    p = s["geom"]
    line, w = main[main_tree.nearest(p)]
    d = line.project(p)
    a, b = line.interpolate(max(d - 0.5, 0)), line.interpolate(min(d + 0.5, line.length))
    l = math.hypot(b.x - a.x, b.y - a.y)
    dx, dz = (b.x - a.x) / l, (b.y - a.y) / l
    side = 1 if (p.x - a.x) * dz - (p.y - a.y) * dx > 0 else -1
    out = w / 2 + 1.35
    x, z = (a.x + b.x) / 2 + side * dz * out, (a.y + b.y) / 2 - side * dx * out
    plot = shapely.Polygon([(x + dx * i + dz * j, z + dz * i - dx * j) for i, j in ((-2.3, -0.8), (2.3, -0.8), (2.3, 0.8), (-2.3, 0.8))])
    roomy = not plot.intersects(footprints) and plot.intersection(union([surface["road"], surface["water"]])).area < 0.4
    stops.append((x, z, turn(heading(-side * dz, side * dx)), int(roomy)))  # without room it is only the pole and sign

bollards = [(x, z) for x, z, *_ in along(surface["road"].buffer(0.55).boundary.intersection(galle_face.buffer(9)), 2.4)
            if not shapely.contains_xy(surface["road"], x, z) and not shapely.contains_xy(surface["water"], x, z)]

rocks = []
for x, z, dx, dz in along(union(list(ground["shore"]["seawall"].geoms)), 1.15):
    key = f"{x:.1f},{z:.1f}"
    for side in (-1, 1):
        for row, reach in enumerate((0.6, 1.9, 3.1)):
            r = unit(key, f"rock{row}{side}")
            px, pz = x + side * dz * (reach + r * 0.7), z - side * dx * (reach + r * 0.7)
            if shapely.contains_xy(surface["water"], px, pz) and unit(key, f"keep{row}") < 0.86:
                rocks.append((px, pz, row, r))

# --- Traffic -------------------------------------------------------------------------------------------------------

inside = [graph.driven[i] and all(shapely.contains_xy(EXTENT, *p) for p in e["line"]) for i, e in enumerate(edges)]
# Keep the largest mutually reachable network, so nothing can drive into a corner it cannot leave.
out, back = defaultdict(set), defaultdict(set)
for i, e in enumerate(edges):
    if inside[i]:
        out[e["a"]].add(e["b"]), back[e["b"]].add(e["a"])
        if not e["oneway"]:
            out[e["b"]].add(e["a"]), back[e["a"]].add(e["b"])


def reach(start, links):
    seen, todo = {start}, [start]
    while todo:
        for n in links[todo.pop()] - seen:
            seen.add(n), todo.append(n)
    return seen


hub = max(out, key=lambda n: len(out[n]))
core = max((reach(h, out) & reach(h, back) for h in [hub, *list(out)[::97]]), key=len)
roads, nodes = [], {}
for i, e in enumerate(edges):
    if not inside[i] or e["a"] not in core or e["b"] not in core:
        continue
    if e["up"]:  # near enough together for the ramps to be round
        corner = [0, *(k for k in range(1, len(e["line"]) - 1) if lines[i].project(Point(e["line"][k])) // 4 > lines[i].project(Point(e["line"][k - 1])) // 4), len(e["line"]) - 1]
        points, heights = e["line"][corner], e["heights"][corner]
    else:
        points, heights = np.asarray(lines[i].simplify(0.06).coords), None
    name = [nodes.setdefault(n, len(nodes)) for n in (e["a"], e["b"])]
    rank = 2 if RANK[e["cls"]] <= RANK["primary"] else 1 if RANK[e["cls"]] <= RANK["tertiary"] else 0
    roads.append({"edge": i, "head": [*name, 2 if e["ring"] else int(e["oneway"]), rank], "width": 2 * e["half"], "points": points, "heights": heights,
                  "lanes": (1, 0) if e["ring"] else lane_plan(e)})
index = {r["edge"]: k for k, r in enumerate(roads)}

# --- Minimap: areas only, a few hundred points in all. The roads on it are the traffic graph. ---------------------


def outline(geom, tolerance, smallest):
    """Rings as flat lists of whole metres; holes follow the ring they cut and are left to the even-odd rule."""
    return [[int(round(v)) for p in r.coords[:-1] for v in p] for a in polygons(geom.intersection(EXTENT).simplify(tolerance))
            if a.area > smallest for r in (a.exterior, *a.interiors)]


chart = {
    "sea": outline(layers["ocean"], 5, 2000),
    "lake": outline(layers["lakes"].difference(layers["ocean"]), 4, 1500),
    "green": outline(union([p for c, p in green_areas if c in ("park", "garden", "recreation_ground", "pitch", "golf_course", "grass")]).buffer(3).buffer(-3), 6, 5000),
}

dm = lambda v: int(round(v * 10))
flat = lambda rows: [int(v) for row in rows for v in row]
scene = {
    "trees": flat((dm(x), dm(z), s, round(k * 100), int(r * 256)) for x, z, s, k, r in trees),
    "lamps": flat((dm(x), dm(z), r, round(h * 100)) for x, z, r, h in lamps),
    "stops": flat((dm(x), dm(z), r, k) for x, z, r, k in stops),
    "bollards": flat((dm(x), dm(z)) for x, z in bollards),
    "rocks": flat((dm(x), dm(z), row, int(r * 255)) for x, z, row, r in rocks),
    "roads": [[*r["head"], dm(r["width"]), *flat((dm(x), dm(z)) for x, z in r["points"])] for r in roads],
    "lanes": flat(r["lanes"] for r in roads),
    "raised": [[k, *(round(h * 100) for h in r["heights"])] for k, r in enumerate(roads) if r["heights"] is not None],
    "piers": flat((dm(x), dm(z), r, round(h * 100), dm(half)) for x, z, r, h, half in piers),
    "banned": [[index[i] for i in run] for run in streets["banned"] if all(i in index for i in run)],
    "lights": [[phases, *flat((index[i], end, dm(at), phase) for i, end, at, phase in stops if i in index)] for phases, stops in lights],
    "poles": flat((dm(x), dm(z), r, k, phase, dm(arm)) for x, z, r, k, phase, arm in poles),
    "signs": flat((dm(x), dm(z), r, kind) for x, z, r, kind in signs),
    "map": chart,
}
(WORK / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
names = {PALM: "palm", RAIN: "rain tree", BROAD: "broadleaf", BUSH: "shrub"}
print(f"street life: {len(trees)} plants from {dict(source)}; {dict(Counter(names[t[2]] for t in trees))}; {moved} mapped trees moved off roads, walls or water")
print(f"street life: {len(lamps)} lamps, {len(stops)} bus halts ({sum(s[3] for s in stops)} with shelters), {len(bollards)} bollards, "
      f"{len(rocks)} rocks, {len(poles)} poles for {len(lights)} sets of lights, {len(signs)} one-way and no-entry signs, {len(piers)} piers under flyovers, "
      f"traffic graph {len(roads)} edges / {sum(lines[r['edge']].length for r in roads) / 1000:.1f} km ({sum(lines[r['edge']].length for r in roads if r['head'][2]) / 1000:.1f} km one-way), "
      f"scene.json {(WORK / 'scene.json').stat().st_size / 1e3:.0f} kB")
