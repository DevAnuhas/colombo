"""Streets as they are built: carriageways with kerbs, corner radii, medians and round islands -> data/work/streets.pkl.

OSM draws a street as a line. Widening each line on its own gives ribbons that jump in width, drift apart and end in
half circles, and every one of those becomes a wavy kerb. So lines are first joined into the streets that a driver would
call one, straightened and given one width that changes gradually. Only then are they merged, corners are rounded the way
kerbs are laid, and what is left enclosed between two carriageways becomes a median or an island.

Everything downstream reads this file: the ground is paved with it, buildings are cut back to it, and traffic drives on its lines.
"""

import csv
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import shapely
import shapely.affinity

import controls
import flyovers
from common import EXTENT, OVERRIDES, load, num, polygons, road_width, save

SLACK = 0.7  # metres a mapped line may be off, and so may move to become straight
TAPER = 9.0  # metres over which a street changes width by one lane
TURN = math.radians(42)  # streets that bend less than this at a junction carry on through it
CORNER = {"major": 7.0, "street": 4.5, "service": 2.5}  # kerb radius
SLIM = 13.0  # an island is narrower than this; anything wider is a block of its own
TIGHT = {"residential": 2.3, "unclassified": 2.3, "living_street": 1.9, "service": 1.4, "tertiary": 2.8, "secondary": 3.0}  # least half width between houses
MAJOR = {"trunk", "primary", "secondary"}
FINE = 0.015  # metres of detail that no kerb needs
union = shapely.union_all

layers = load("layers")
with open(OVERRIDES / "roads.csv", newline="") as f:
    measured = defaultdict(list)  # a street whose width changes has a row for each stretch, with the vertex `until` which it holds
    for r in csv.DictReader(f):
        measured[r["street"]].append(r)
with open(OVERRIDES / "roundabouts.csv", newline="") as f:
    circles = list(csv.DictReader(f))
round_ways = {w for c in circles for w in c["ways"].split()}  # roundabouts that OSM has as plain one-way streets
with open(OVERRIDES / "islands.csv", newline="") as f:
    corrections = list(csv.DictReader(f))
with open(OVERRIDES / "flyovers.csv", newline="") as f:
    raised = {r["way"]: float(r["ramp"]) for r in csv.DictReader(f)}


def key(p):
    return round(p[0], 2), round(p[1], 2)


def unit_vector(v):
    return v / (np.hypot(*v) or 1)


# --- Ways, with every one-way street running in the direction it is driven ------------------------------------------------

ways = []
for r in layers["roads"]:
    tags = r["tags"]
    width = road_width(tags)
    if not width or not r["geom"].intersects(EXTENT) or tags.get("area") == "yes":
        continue
    pts = [key(p) for p in r["geom"].coords]
    pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
    if len(pts) < 2:
        continue
    ring = tags.get("junction") in ("roundabout", "circular") or r["id"] in round_ways
    rows = [] if ring or tags["highway"].endswith("_link") else measured.get(r["id"]) or measured.get(tags.get("name", "")) or []
    cuts = [min(range(len(pts)), key=lambda i: math.dist(pts[i], [float(v) for v in row["until"].split()])) for row in rows[:-1]]
    for row, i, j in zip(rows or [None], [0, *cuts], [*cuts, len(pts) - 1]):
        part, left, right = pts[i:j + 1], float(row["left"]) if row else width / 2, float(row["right"]) if row else width / 2
        if tags.get("oneway") == "-1":
            part.reverse()
            left, right = right, left
        lanes = num(row["lanes"]) if row and row["lanes"] else num(tags.get("lanes"))
        ways.append({
            "id": r["id"], "tags": tags, "cls": tags["highway"].removesuffix("_link"), "link": tags["highway"].endswith("_link"), "pts": part,
            "oneway": ring or tags.get("oneway") in ("yes", "-1"), "ring": ring, "half": (left + right) / 2, "shift": (right - left) / 2, "known": bool(row),
            "lanes": int(lanes) if lanes else None, "ramp": raised.get(r["id"]), "covered": tags.get("covered") == "yes" or tags.get("tunnel") == "building_passage",
        })

# --- Rings become true circles, or an oval where the island is one ---------------------------------------------------------

pos = {p: np.array(p) for w in ways for p in w["pts"]}  # where each mapped vertex ends up
fixed, rings = set(), []
loose = [w for w in ways if w["ring"]]
while loose:
    group, grown = [loose.pop()], True
    while grown:
        seen = {p for w in group for p in w["pts"]}
        more = [w for w in loose if seen & set(w["pts"])]
        loose = [w for w in loose if not any(w is m for m in more)]
        group += more
        grown = bool(more)
    nodes = {p for w in group for p in w["pts"]}
    centre = shapely.convex_hull(shapely.MultiPoint(sorted(nodes))).centroid
    row = next((c for c in circles if math.dist(centre.coords[0], (float(c["x"]), float(c["z"]))) < 12), None)
    if row and row["ways"]:
        centre = shapely.Point(float(row["x"]), float(row["z"]))
    if row:
        short, long = float(row["island"]), float(row["long"] or row["island"])
        island = shapely.affinity.rotate(shapely.affinity.scale(centre.buffer(1, quad_segs=48), long, short), float(row["turn"] or 0), origin=centre)
    else:
        island = centre.buffer(np.mean([centre.distance(shapely.Point(p)) for p in nodes]) - min(w["half"] for w in group), quad_segs=48)
    half = float(np.mean([island.distance(shapely.Point(p)) for p in nodes]))
    path = island.buffer(half, quad_segs=48).exterior
    for w in group:
        w["half"] = half
    for p in nodes:
        pos[p] = np.array(path.interpolate(path.project(shapely.Point(p))).coords[0])
    fixed |= nodes
    lap = float(row["outer"]) - short if row and row["outer"] else 2 * half
    rings.append({"centre": np.array(centre.coords[0]), "nodes": nodes, "island": island, "lap": lap, "surface": row["surface"] if row else "grass", "name": row["name"] if row else None})

# --- Edges between junctions, joined into streets -------------------------------------------------------------------------

degree = defaultdict(int)
for w in ways:
    for i, p in enumerate(w["pts"]):
        degree[p] += 1 if i in (0, len(w["pts"]) - 1) else 2
edges = []
for w in ways:
    cut = [0] + [i for i in range(1, len(w["pts"]) - 1) if degree[w["pts"][i]] > 2] + [len(w["pts"]) - 1]
    for i, j in zip(cut, cut[1:]):
        edges.append({"way": w, "pts": w["pts"][i:j + 1], "a": w["pts"][i], "b": w["pts"][j]})

ends = defaultdict(list)  # node -> [(edge, 0 at its start or 1 at its end)]
for i, e in enumerate(edges):
    ends[e["a"]].append((i, 0))
    ends[e["b"]].append((i, 1))
grounded = {p for p, here in ends.items() if any(not edges[i]["way"]["ramp"] for i, _ in here)}
for e in edges:  # a flyover mapped as part of a longer way starts after the last junction on the ground
    e["up"] = bool(e["way"]["ramp"]) and (e["way"]["tags"].get("bridge") == "yes" or not {e["a"], e["b"]} <= grounded)


def leaving(i, end, reach=9.0):
    """Unit direction away from the node at one end of an edge."""
    pts = edges[i]["pts"] if end == 0 else edges[i]["pts"][::-1]
    a, travelled = np.array(pts[0]), 0.0
    for p, q in zip(pts, pts[1:]):
        travelled += math.dist(p, q)
        if travelled >= reach:
            break
    return unit_vector(np.array(q) - a)


partner = {}
for node, here in ends.items():
    options = []
    for x in range(len(here)):
        for y in range(x):
            (i, s), (j, t) = here[x], here[y]
            w, v = edges[i]["way"], edges[j]["way"]
            if w["ring"] != v["ring"] or edges[i]["up"] != edges[j]["up"] and len(here) > 2 and w["id"] != v["id"]:
                continue
            if w["oneway"] and v["oneway"] and s == t:  # two streets that both leave, or both arrive
                continue
            bend = math.acos(np.clip(-leaving(i, s) @ leaving(j, t), -1, 1))
            if bend > (TURN if len(here) > 2 else math.radians(100)) and not w["ring"]:
                continue
            same = w["id"] == v["id"] or bool(w["tags"].get("name")) and w["tags"].get("name") == v["tags"].get("name")
            options.append((bend - 0.35 * same + 0.25 * (w["cls"] != v["cls"]) + 0.2 * (w["oneway"] != v["oneway"]), (i, s), (j, t)))
    for _, p, q in sorted(options):
        if p not in partner and q not in partner and p != q:
            partner[p], partner[q] = q, p

chains, used = [], set()


def follow(i, end):
    """The street that leaves edge i through `end`, as (edge, runs forward)."""
    out = []
    while (i, end) in partner:
        j, t = partner[i, end]
        if j in used:
            break
        used.add(j)
        out.append((j, t == 0))
        i, end = j, 1 - t
    return out


for i in range(len(edges)):
    if i not in used:
        used.add(i)
        chains.append([(j, not forward) for j, forward in reversed(follow(i, 0))] + [(i, True)] + follow(i, 1))

# --- Straighten: the kerb follows the line, so a hand-drawn wobble would show ---------------------------------------------

for w in ways:  # the carriageway is rarely centred on the mapped line
    if w["shift"] and not w["ring"]:
        w["ribbon"] = np.array(w["pts"])
moves = defaultdict(list)
for w in ways:
    if "ribbon" not in w:
        continue
    c = w["ribbon"]
    d = np.gradient(c, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    for p, (dx, dz) in zip(w["pts"], d):
        moves[p].append(np.array([-dz, dx]) * w["shift"])  # to the right of travel, with z running south
for p, all_moves in moves.items():
    if p not in fixed:
        pos[p] = pos[p] + np.mean(all_moves, axis=0)

RANK = {"trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "unclassified": 4, "residential": 4, "living_street": 5, "busway": 5, "service": 6}


def chain_points(chain):
    pts = []
    for i, forward in chain:
        p = edges[i]["pts"] if forward else edges[i]["pts"][::-1]
        pts += p if not pts else p[1:]
    return pts


def straighten(pts):
    """Relax a chain of vertices like a taut string that may leave its mapped place by no more than SLACK."""
    home = np.array([pos[p] for p in pts])
    gap = np.hypot(*np.diff(home, axis=0).T)
    # Work on evenly spaced points, so that close vertices do not hold on to each other's noise.
    n = max(2, int(gap.sum() / 3) + 1)
    s = np.concatenate([[0], np.cumsum(gap)])
    t = np.unique(np.concatenate([np.linspace(0, s[-1], n), s]))
    line = np.column_stack([np.interp(t, s, home[:, k]) for k in (0, 1)])
    start = line.copy()
    pin = np.zeros(len(t), bool)
    where = np.searchsorted(t, s)
    pin[[0, -1]] = True
    for p, k in zip(pts, where):
        pin[k] |= p in fixed
    step = np.maximum(np.diff(t), 1e-6)
    wa, wb = step[1:] / (step[:-1] + step[1:]), step[:-1] / (step[:-1] + step[1:])
    for _ in range(150):
        ideal = line[:-2] * wa[:, None] + line[2:] * wb[:, None]
        line[1:-1] += 0.5 * (ideal - line[1:-1])
        off = line - start
        far = np.maximum(np.hypot(*off.T) / SLACK, 1)
        line = start + off / far[:, None]
        line[pin] = start[pin]
    return t, line, where


order = sorted(range(len(chains)), key=lambda c: (min(RANK[edges[i]["way"]["cls"]] + edges[i]["way"]["link"] * 0.5 for i, _ in chains[c]),
                                                   -sum(math.dist(p, q) for i, _ in chains[c] for p, q in zip(edges[i]["pts"], edges[i]["pts"][1:]))))
lines = {}
for c in order:
    pts = chain_points(chains[c])
    if edges[chains[c][0][0]]["way"]["ring"]:
        continue
    t, line, where = straighten(pts)
    for p, k in zip(pts, where):
        if p not in fixed:
            pos[p] = line[k]
            fixed.add(p)
    lines[c] = t, line, where

# --- Widths ----------------------------------------------------------------------------------------------------------------

houses = [p for b in layers["buildings"] if b["tags"].get("building") not in ("roof", None) for p in polygons(b["geom"])]
house_tree = shapely.STRtree(houses)


def clearance(line):
    """Typical distance from a street's middle to the houses beside it. Houses drawn across the line do not count."""
    xy = shapely.points(line)
    (i, k), d = house_tree.query_nearest(xy, max_distance=12, return_distance=True, all_matches=False)
    d = d[d > 0.5]
    return float(np.quantile(d, 0.12)) if len(d) > 3 else math.inf


squeezed = 0
for c, chain in enumerate(chains):
    if c not in lines:
        continue
    room = None
    for i, _ in chain:
        w = edges[i]["way"]
        if w["known"] or w["cls"] not in TIGHT or "limit" in edges[i]:
            continue
        room = clearance(lines[c][1]) if room is None else room
        if w["half"] > max(TIGHT[w["cls"]], room - 0.4):
            edges[i]["limit"] = max(TIGHT[w["cls"]], room - 0.4)
            squeezed += 1


def half_of(i):
    return edges[i].get("limit", edges[i]["way"]["half"])


def ribbon(line, half):
    """A band that is `half` wide on either side of the line at each of its points."""
    if np.ptp(half) < 0.02:
        return shapely.LineString(line).buffer(float(half[0]), cap_style="flat", quad_segs=6)
    d = np.gradient(line, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    n = np.column_stack([-d[:, 1], d[:, 0]]) * half[:, None]
    right, left = line + n, line - n
    quads = shapely.polygons(np.stack([left[:-1], left[1:], right[1:], right[:-1]], axis=1))
    return union([*shapely.make_valid(quads), *shapely.buffer(shapely.points(line[1:-1]), half[1:-1], quad_segs=6)]).simplify(FINE)


bands = defaultdict(list)  # class -> ribbons at street level
high, under = [], []  # those in the air, and those that run through a building
for c, chain in enumerate(chains):
    first = edges[chain[0][0]]["way"]
    if first["ring"]:
        continue
    t, line, where = lines[c]
    k, at = 0, []  # range of points on each edge
    for i, forward in chain:
        n = len(edges[i]["pts"]) - 1
        at.append((where[k], where[k + n]))
        k += n
    half = np.zeros(len(t))
    for (i, _), (lo, hi) in zip(chain, at):
        half[lo:hi + 1] = np.maximum(half[lo:hi + 1], half_of(i))
    if np.ptp(half) > 0.02:  # ease from one width to the next
        fine = np.arange(0, t[-1] + 1.0, 1.0)
        wide = np.interp(fine, t, half)
        reach = int(TAPER)
        wide = np.convolve(np.pad(wide, reach, mode="edge"), np.ones(2 * reach + 1) / (2 * reach + 1), mode="valid")
        t2 = np.unique(np.concatenate([t, fine[fine < t[-1]]]))
        line = np.column_stack([np.interp(t2, t, line[:, k]) for k in (0, 1)])
        half = np.interp(t2, fine, wide)
        at = [(int(np.searchsorted(t2, t[lo])), int(np.searchsorted(t2, t[hi]))) for lo, hi in at]
    for (i, forward), (lo, hi) in zip(chain, at):
        e, piece = edges[i], line[lo:hi + 1]
        e["line"], e["half"] = (piece if forward else piece[::-1]), float(np.median(half[lo:hi + 1]))
        band = ribbon(piece, half[lo:hi + 1])
        w = e["way"]
        if e["up"]:
            high.append((i, band))
        else:
            kind = "service" if w["cls"] in ("service", "busway") else "major" if w["cls"] in MAJOR else "street"
            bands[kind].append(band)
            if w["covered"]:
                under.append((i, band))
        for end, lap in ((lo, half[lo]), (hi, half[hi])):  # joints between the edges of one street
            if end not in (0, len(line) - 1) and not e["up"]:
                bands[kind].append(shapely.Point(line[end]).buffer(float(lap), quad_segs=8))
for e in edges:
    if e["way"]["ring"]:
        e["line"], e["half"] = np.array([pos[p] for p in e["pts"]]), e["way"]["half"]
for e, foot in flyovers.shape(edges):
    bands["major"].append(foot.buffer(e["half"], cap_style="flat"))
for r in rings:
    bands["major"].append(r["island"].buffer(r["lap"], quad_segs=24).difference(r["island"]))
for node, here in ends.items():  # streets that end on each other at an angle need the outside of the corner
    h = sorted((edges[i]["half"] for i, _ in here if not edges[i]["up"] and not edges[i]["way"]["ring"]), reverse=True)
    if len(h) > 1:
        kind = "major" if any(edges[i]["way"]["cls"] in MAJOR for i, _ in here) else "street" if any(edges[i]["way"]["cls"] != "service" for i, _ in here) else "service"
        bands[kind].append(shapely.Point(pos[node]).buffer(h[1], quad_segs=8))

# --- Corners, medians and islands -----------------------------------------------------------------------------------------


PLOTS = [shapely.box(x, z, x + 300, z + 300) for x in np.arange(-900, 2400, 300) for z in np.arange(-1800, 1500, 300)]


def gaps_of(geom, r):
    """Nooks that a wheel of radius r cannot reach into. Worked out plot by plot, which is far quicker than all at once."""
    shapely.prepare(geom)

    def nooks(plot):
        here = geom.intersection(plot.buffer(60, join_style="mitre"))
        filled = here.buffer(r, quad_segs=8).simplify(FINE).buffer(-r, quad_segs=8)
        return [g for g in polygons(filled.difference(here)) if plot.contains(g.centroid)]

    with ThreadPoolExecutor(6) as pool:
        return [g for found in pool.map(nooks, PLOTS) for g in found]


level = {k: union(v).simplify(FINE) for k, v in bands.items()}
road = union(list(level.values()))
holes = [shapely.Polygon(h) for p in polygons(road) for h in p.interiors]
islands = [h for h in holes if h.buffer(-SLIM / 2).is_empty or any(shapely.Point(r["centre"]).within(h) for r in rings)]
solid = union([road, *islands])  # corners are rounded as if islands were road, so that a median keeps its own shape

pavement = [level["major"], level["street"]]  # what pedestrians get a pavement along
for r, ground in ((CORNER["major"], level["major"]), (CORNER["street"], union([level["major"], level["street"]])), (CORNER["service"], solid), (1.2, solid), (0.6, solid)):
    base = union([ground, *(i for i in islands if i.buffer(0.1).intersects(ground))])
    limit = {2.5: 1.3, 1.2: 2.5, 0.6: math.inf}.get(r, 0.7)  # a sharp corner between merging streets has a tight nose instead
    nooks = [g.buffer(0.02, quad_segs=1) for g in gaps_of(base, r) if g.area < limit * r * r]
    solid = union([solid, *nooks]).simplify(FINE)
    if r > CORNER["service"]:
        pavement += nooks
solid = solid.buffer(-0.9, quad_segs=8).buffer(0.9, quad_segs=8)  # no spurs

kept, hatched = [], []
for h in islands:
    ring = next((r for r in rings if shapely.Point(r["centre"]).within(h)), None)
    if ring:
        kept.append((ring["island"].simplify(FINE), ring["surface"]))
        continue
    fix = next((c for c in corrections if h.distance(shapely.Point(float(c["x"]), float(c["z"]))) < 1), {"do": ""})
    if fix["do"] == "open":
        continue
    if fix["do"] == "paint":
        hatched.append(h)
        continue
    if fix["do"] == "shrink":
        h = h.buffer(-float(fix["metres"]))
    if fix["do"] == "thin":  # the strip goes on where the mapped gap flares out into open road
        h = h.difference(h.buffer(-float(fix["metres"]) / 2).buffer(float(fix["metres"]) / 2 + 0.05))
    r = 0.45  # noses are round, and a strip under a metre is only paint
    for p in polygons(h.buffer(-r).buffer(r, quad_segs=6)):
        if p.area > 5:
            kept.append((p, "grass" if not p.buffer(-1.6).is_empty else "paved"))
carriageway = solid.difference(union([p for p, _ in kept])) if kept else solid
flyover = union([b for _, b in high])
causeway = union([shapely.LineString(e["line"][e["heights"] < 3]).buffer(e["half"] + 0.8, cap_style="flat") for e in edges  # where a ramp is a bank, not a bridge
                  if e["up"] and (e["heights"] < 3).sum() > 1])

streets = {
    "edges": [{**{k: v for k, v in e.items() if k != "way"}, **{k: v for k, v in e["way"].items() if k not in ("pts", "ribbon", "half", "shift")}} for e in edges],
    "chains": chains, "pos": pos, "rings": rings, "road": carriageway, "islands": kept, "hatched": hatched, "flyover": flyover, "causeway": causeway,
    "walked": union(pavement), "covered": union([b for i, b in under]),
}
streets |= controls.find(streets, layers)
save("streets", streets)
print(f"streets: {len(ways)} ways in {len(edges)} edges and {len(chains)} streets, {squeezed} edges narrowed between houses; "
      f"{carriageway.area / 1e4:.1f} ha of carriageway, {len(kept)} islands and medians ({sum(p.area for p, _ in kept) / 1e4:.2f} ha), {len(rings)} roundabouts, "
      f"{sum(e['up'] for e in edges)} raised edges")
print(f"controls: {len(streets['signals'])} sets of traffic lights with {sum(len(c['approaches']) for c in streets['signals'])} stop lines, {len(streets['crossings'])} crossings, "
      f"{len(streets['yields'])} give-way lines, {len(streets['banned'])} banned turns")
