"""Who has to stop where: junction mouths, pedestrian crossings, traffic lights, give-way lines and banned turns.

Traffic lights, crossings and turn bans are the ones mapped in OSM, plus the lights in overrides/lights.csv. Right of way follows from the class of the streets.
Positions are metres along an edge's line, which runs in the direction of travel on one-way streets.
"""

import csv
import math
from collections import defaultdict

import numpy as np
import shapely

from common import OVERRIDES

RANK = {"trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "unclassified": 4, "residential": 4, "living_street": 5, "busway": 5, "service": 6}
CLUSTER = 38  # metres between the lights of one junction
STOP = 2.9  # metres from the middle of a crossing back to the stop line
SMOOTH = math.radians(42)


def rank(e):
    return RANK[e["cls"]] + 0.5 * e["link"]


class Graph:
    """The streets that carry through traffic, with service lanes left out."""

    def __init__(self, streets):
        self.edges, self.pos, self.rings = streets["edges"], streets["pos"], streets["rings"]
        self.lines = [shapely.LineString(e["line"]) for e in self.edges]
        self.driven = [e["cls"] not in ("service", "busway") for e in self.edges]
        self.at = defaultdict(list)  # node -> [(edge, 0 at its start or 1 at its end)]
        for i, e in enumerate(self.edges):
            if self.driven[i]:
                self.at[e["a"]].append((i, 0))
                self.at[e["b"]].append((i, 1))
        self.on = defaultdict(list)  # mapped vertex -> edges through it
        for i, e in enumerate(self.edges):
            for p in e["pts"]:
                self.on[p].append(i)
        self.partner = {}
        for chain in streets["chains"]:
            links = [(i, f) for i, f in chain if self.driven[i]]
            for (i, f), (j, g) in zip(links, links[1:]):
                if self.node(i, f) == self.node(j, not g):
                    self.partner[i, int(f)], self.partner[j, int(not g)] = (j, int(not g)), (i, int(f))

    def node(self, i, end):
        return self.edges[i]["b" if end else "a"]

    def arrives(self, i, end):
        """Can traffic reach the node at this end of the edge?"""
        return end == 1 or not self.edges[i]["oneway"]

    def out(self, i, end, reach=9.0):
        """Unit direction away from the node."""
        l = self.lines[i]
        p, q = (l.interpolate(0), l.interpolate(min(reach, l.length))) if end == 0 else (l.interpolate(l.length), l.interpolate(max(l.length - reach, 0)))
        d = np.array([q.x - p.x, q.y - p.y])
        return d / (np.hypot(*d) or 1)

    def cross(self, i, d, reach):
        """A line across the street at `d` metres, `reach` to either side, from left to right of the line's direction."""
        p, t = self.point(i, d)
        n = np.array([-t[1], t[0]])
        return shapely.LineString([p - n * reach, p + n * reach])

    def point(self, i, d):
        l = self.lines[i]
        d = min(max(d, 0), l.length)
        a, b = l.interpolate(max(d - 0.6, 0)), l.interpolate(min(d + 0.6, l.length))
        t = np.array([b.x - a.x, b.y - a.y])
        p = l.interpolate(d)
        return np.array([p.x, p.y]), t / (np.hypot(*t) or 1)


def measured(g):
    """Lights that OSM does not have yet, from overrides/lights.csv: crossings as mapped nodes, and the stop lines of each junction."""
    with open(OVERRIDES / "lights.csv", newline="") as f:
        rows = list(csv.DictReader(f))
    nodes, sets = [], defaultdict(list)
    middle = {name: np.mean([(float(r["x"]), float(r["z"])) for r in rows if r["junction"] == name], axis=0) for name in {r["junction"] for r in rows}}
    for k, r in enumerate(rows):
        spot = shapely.Point(float(r["x"]), float(r["z"]))
        i = min((i for i, driven in enumerate(g.driven) if driven), key=lambda i: g.lines[i].distance(spot))
        d = g.lines[i].project(spot)
        xy, t = g.point(i, d)
        if r["crossing"]:
            p = round(xy[0], 2), round(xy[1], 2)
            g.on[p], g.pos[p] = [i], np.array(p)
            nodes.append({"id": f"measured{k}", "geom": shapely.Point(p), "tags": {"highway": "crossing", "crossing": "traffic_signals"}})
        ways = [1] if g.edges[i]["oneway"] else [0, 1] if r["stops"] == "both" else [int(t @ (middle[r["junction"]] - xy) > 0)]
        for end in ways if r["stops"] else ():
            at = d - (STOP if r["crossing"] else 0) * (1 if end else -1)
            assert 1.5 < at < g.lines[i].length - 1.5, f"no room for the stop line of {r['junction']} at {r['x']},{r['z']}"
            xy, t = g.point(i, at)
            sets[r["junction"]].append({"edge": i, "end": end, "at": float(at), "xy": xy, "dir": t if end else -t, "ring": None} | ({"phase": int(r["phase"])} if r["phase"] else {}))
    return nodes, list(sets.values())


def find(streets, layers):
    g = Graph(streets)
    edges, lines = g.edges, g.lines
    bands = [l.buffer(e["half"], cap_style="flat") for l, e in zip(lines, edges)]
    extra, known = measured(g)
    lights = {n["id"]: n for n in layers["road_nodes"] if n["tags"].get("highway") == "traffic_signals" or n["tags"].get("crossing") == "traffic_signals"}
    key = lambda n: (round(n["geom"].x, 2), round(n["geom"].y, 2))
    lit = {key(n) for n in [*lights.values(), *extra]}
    ring_at = {p: r for r in g.rings for p in r["nodes"]}

    # How far markings stay away from each end of an edge, and who gives way there.
    mouth, yields = {}, []
    for node, arms in g.at.items():
        if len(arms) < 3:
            continue
        ring = ring_at.get(node)
        pairs = [(a, g.partner[a]) for a in arms if a in g.partner and g.partner[a] in arms]
        through = min(pairs, key=lambda p: (max(rank(edges[p[0][0]]), rank(edges[p[1][0]])), -edges[p[0][0]]["half"]), default=())
        for arm in arms:
            i, end = arm
            e = edges[i]
            if e["ring"]:
                merging = shapely.union_all([bands[j] for j, _ in arms if not edges[j]["ring"]])
                d = 0.0
                while d < lines[i].length and merging.intersects(g.cross(i, d if end == 0 else lines[i].length - d, e["half"] * 0.5)):
                    d += 0.5
                mouth[arm] = d
                continue
            others = [a for a in arms if a != arm and a != g.partner.get(arm)
                      and math.acos(np.clip(-g.out(*arm) @ g.out(*a), -1, 1)) > SMOOTH and math.acos(np.clip(g.out(*arm) @ g.out(*a), -1, 1)) > math.radians(20)]
            merging = [a for a in arms if a != arm and math.acos(np.clip(g.out(*arm) @ g.out(*a), -1, 1)) <= math.radians(20)]
            if ring:
                area = ring["island"].buffer(ring["lap"])
            elif arm in through and node not in lit and all(rank(edges[j]) > rank(e) for j, _ in others):
                continue
            elif not others:
                if merging:
                    mouth[arm] = min(8.0, lines[i].length / 2)
                continue
            else:
                area = shapely.union_all([bands[j] for j, _ in others])
            shapely.prepare(area)
            d = 0.0
            while d < min(26.0, lines[i].length) and area.intersects(g.cross(i, d if end == 0 else lines[i].length - d, e["half"] * 0.8)):
                d += 0.5
            mouth[arm] = d
            if g.arrives(i, end) and (ring or through and arm not in through):
                yields.append((i, end))
    clear = lambda i: lines[i].length - mouth.get((i, 0), 0) - mouth.get((i, 1), 0)

    # Pedestrian crossings run along the mapped footway, or straight across where only a point is mapped.
    crossings, tree = [], shapely.STRtree([c["geom"] for c in layers["crossings"]])
    shapely.prepare(streets["road"])
    for n in layers["road_nodes"] + extra:
        t = n["tags"]
        if t.get("highway") != "crossing" and "crossing" not in t or t.get("crossing") in ("unmarked", "no") or t.get("crossing:markings") == "no":
            continue
        here = [i for i in g.on.get(key(n), []) if g.driven[i] and not edges[i]["up"]]
        if not here or len(g.at.get(key(n), [])) > 2:
            continue
        i = here[0]
        d = lines[i].project(shapely.Point(g.pos[key(n)]))
        p, along = g.point(i, d)
        across = g.cross(i, d, 16)
        for k in tree.query(n["geom"], predicate="dwithin", distance=0.05):
            walk = layers["crossings"][k]["geom"]
            at = walk.project(n["geom"])
            a, b = walk.interpolate(max(at - 3, 0)), walk.interpolate(min(at + 3, walk.length))
            w = np.array([b.x - a.x, b.y - a.y]) / (a.distance(b) or 1)
            if a.distance(b) > 2 and abs(w @ along) < 0.72:
                across = shapely.LineString([p - w * 16, p + w * 16])
        width = [c for c in shapely.get_parts(across.intersection(streets["road"])) if c.distance(shapely.Point(p)) < 0.1]
        if width and 3 < width[0].length < 26:
            crossings.append({"edge": i, "at": d, "line": width[0], "lights": key(n) in lit})
    # Where carriageways have already merged, their crossings are one and the same.
    crossings.sort(key=lambda c: -c["line"].length)
    painted = []
    for c in crossings:
        same = [o for o in painted if c["line"].distance(o["line"]) <= 3.2]
        for o in same:
            o["lights"] |= c["lights"]
        if not same:
            painted.append(c)

    def crossroads(node):
        """More than a gap in the median."""
        return len(g.at[node]) > 3 or len(g.at[node]) == 3 and all(a in g.partner or lines[a[0]].length > 25 for a in g.at[node])

    def reach_junction(i, end):
        """Metres from an edge's end to the next junction, straight on along the street."""
        total = 0.0
        while not crossroads(g.node(i, end)) and total < 80:
            if (i, end) not in g.partner:
                return 99.0
            i, back = g.partner[i, end]
            end = 1 - back
            total += lines[i].length
        return total

    mouthed = {g.node(*arm) for arm in mouth}

    # Lights: every mapped node becomes the stop lines it stands for.
    approaches = {}
    for n in lights.values():
        p = key(n)
        here = [i for i in g.on.get(p, []) if g.driven[i]]
        if len(g.at.get(p, [])) >= 3:
            for i, end in g.at[p]:
                if clear(i) <= 6 and (i, 1 - end) in g.partner:  # too short to wait on: the line is on the street before it
                    i, end = g.partner[i, 1 - end]
                if g.arrives(i, end) and clear(i) > 6 and g.node(i, end) in mouthed:
                    approaches.setdefault((i, end), []).append(lines[i].length - mouth.get((i, end), 0) - 0.6 if end else mouth.get((i, end), 0) + 0.6)
            continue
        for i in here:
            l, d = lines[i], lines[i].project(shapely.Point(g.pos[p]))
            for end in (0, 1):
                ahead, behind = (l.length - d, d) if end else (d, l.length - d)
                if not g.arrives(i, end) or behind < 0.3 and len(here) > 1:  # at a joint, the edge before it carries the line
                    continue
                before = behind + reach_junction(i, 1 - end)
                if ahead + reach_junction(i, end) <= before + 4 or before > 22:  # lights just past a junction are only for those who walk
                    approaches.setdefault((i, end), []).append(d)

    def stop_at(i, end, d):
        """The stop line for lights mapped at `d`: clear of the junction, and in front of a crossing rather than on it."""
        toward = 1 if end else -1
        rim = mouth.get((i, end), 0) + 0.6
        d = max(d - 8, min(d, lines[i].length - rim)) if end else min(d + 8, max(d, rim))
        for c in crossings:
            if c["edge"] == i and -12 < (c["at"] - d) * toward < 9:
                d = min(d, c["at"] - STOP) if end else max(d, c["at"] + STOP)
        if not (1.5 < d if end else d < lines[i].length - 1.5):
            return []
        xy, t = g.point(i, d)
        ring = next((k for k, r in enumerate(g.rings) if np.hypot(*(xy - r["centre"])) < 47), None)
        return [{"edge": i, "end": end, "at": float(d), "xy": xy, "dir": t * toward, "ring": ring}]

    stops = [s for (i, end), at in approaches.items() for s in stop_at(i, end, min(at) if end else max(at))]
    groups = []
    for s in stops:
        # A roundabout has one set of lights.
        near = [c for c in groups if any(s["ring"] == o["ring"] and (s["ring"] is not None or np.hypot(*(s["xy"] - o["xy"])) < CLUSTER) for o in c)]
        groups = [c for c in groups if not any(c is m for m in near)] + [[s, *(o for c in near for o in c)]]

    # Only the way into a junction has a stop line. Between the carriageways inside it there is none, except on a ring.
    held = {(s["edge"], s["end"]) for s in stops}

    def inside(i, end, left, mine):
        """Has some of the traffic on this edge passed one of these lights less than `left` metres ago?"""
        before = [(j, s) for j, s in g.at[g.node(i, 1 - end)] if j != i and g.arrives(j, s)]
        return any(a in mine or lines[a[0]].length < left and inside(*a, left - lines[a[0]].length, mine) for a in before)

    for k, c in enumerate(groups):
        if len(c) > 1 and c[0]["ring"] is None:  # the arm that the map forgot has lights too
            for node in {g.node(s["edge"], s["end"]) for s in c}:
                arms = g.at[node]
                for i, end in arms if len(arms) > 2 else ():
                    while lines[i].length < 28 and (i, 1 - end) in g.partner and g.arrives(i, end):
                        i, end = g.partner[i, 1 - end]
                    if g.arrives(i, end) and (i, end) not in held and clear(i) > 12 and not inside(i, end, 42, held) and not edges[i]["link"]:
                        held.add((i, end))
                        c += stop_at(i, end, lines[i].length if end else 0)
        mine = {(s["edge"], s["end"]) for s in c}
        groups[k] = [s for s in c if s["ring"] is not None or not inside(s["edge"], s["end"], 42 - (s["at"] if s["end"] else lines[s["edge"]].length - s["at"]), mine)]
    groups = [c for c in groups if c] + known
    stops = [s for c in groups for s in c]

    signals = []
    for c in groups:
        main = min(c, key=lambda s: (rank(edges[s["edge"]]), -edges[s["edge"]]["half"]))
        for s in c:
            s.setdefault("phase", int(abs(s["dir"] @ main["dir"]) < math.cos(math.pi / 4)))
        signals.append({"xy": np.mean([s["xy"] for s in c], axis=0), "approaches": c, "phases": 1 + max(s["phase"] for s in c)})

    # A light replaces the give-way line.
    stopped = {(s["edge"], s["end"]) for s in stops}
    yields = [{"edge": i, "end": end, "at": lines[i].length - mouth[i, end] - 0.4 if end else mouth[i, end] + 0.4}
              for i, end in yields if (i, end) not in stopped and clear(i) > 5 and not edges[i]["up"]
              and (g.node(i, end) in ring_at or all(np.hypot(*(s["xy"] - g.pos[g.node(i, end)])) > 24 for s in stops))]

    # Banned turns as runs of edges that nobody may drive.
    banned = []
    for r in layers["restrictions"]:
        via = {min(g.at, key=lambda p: math.dist(p, v)) for v in r["via"]}
        into = [(i, end) for i, e in enumerate(edges) if e["id"] == r["from"] for end in (0, 1) if g.driven[i] and g.node(i, end) in via and g.arrives(i, end)]
        for i, end in into:
            start = g.node(i, end)
            runs = [[i, j] for j, _ in g.at[start] if j != i]
            runs += [[i, j, k] for j, s in g.at[start] if j != i and g.node(j, 1 - s) in via for k, _ in g.at[g.node(j, 1 - s)] if k not in (i, j)]
            if r["kind"].startswith("only_"):
                banned += [q for q in runs if len(q) == 2 and edges[q[1]]["id"] != r["to"] and any(edges[k[1]]["id"] == r["to"] for k in runs)]
            else:
                banned += [q for q in runs if edges[q[-1]]["id"] == r["to"] and (len(q) == 2) == (len(via) == 1)]
    busy = {p for p, arms in g.at.items() if any(rank(edges[i]) < 4 for i, _ in arms)}
    return {"mouth": mouth, "busy": busy, "crossings": painted, "signals": signals, "yields": yields, "banned": banned}
