"""White paint, to the Sri Lankan marking rules (Gazette Extraordinary 1940/21 of 2015).

Everything is a stroke (x0, z0, x1, z1, width) or a polygon as a list of points. Lines stop at junction mouths and at
crossings, stripes are as wide as the regulation says, and nothing is drawn on streets that carry no markings.
"""

import math

import numpy as np
import shapely
from shapely.ops import substring

from controls import Graph

MARKED = {"trunk", "primary", "secondary", "tertiary"}
LANE = 3.4  # metres; one more lane is marked for each of these
THIN, STOP_W, YIELD_W = 0.12, 0.3, 0.2
EDGE = 0.4  # metres from the kerb to the middle of the edge line


def lane_plan(e):
    """Lanes with and against the direction of the line, and the lane count."""
    wide = 2 * e["half"]
    if e["oneway"]:
        n = min(e["lanes"] or 9, max(1, int(wide / 2.7))) if e["lanes"] else max(1, round(wide / 3.9))
        return n, 0
    n = min(e["lanes"] or (4 if wide > 12 else 2), max(2, int(wide / 2.7)))
    return n - n // 2, n // 2


def pieces(line):
    c = np.asarray(line.coords)
    return [(*a, *b) for a, b in zip(c, c[1:]) if math.dist(a, b) > 0.02]


def paint(streets):
    g = Graph(streets)
    edges, lines, mouth = g.edges, g.lines, streets["mouth"]
    strokes, shapes = [], []
    keep_off = [c["line"].buffer(2.3, cap_style="flat") for c in streets["crossings"]]
    keep_off += [shapely.Point(a["xy"]).buffer(0.5) for s in streets["signals"] for a in s["approaches"]]
    blocked = shapely.STRtree(keep_off)
    halts = {}  # edge -> positions where drivers must be ready to stop
    for c in streets["crossings"]:
        halts.setdefault(c["edge"], []).append(c["at"])
    for a in [*streets["yields"], *(a for s in streets["signals"] for a in s["approaches"])]:
        halts.setdefault(a["edge"], []).append(a["at"])

    def marked(i):
        e = edges[i]
        return e["cls"] in MARKED and not e["ring"] and not e["up"] and e["half"] > 2.6 and e["tags"].get("lane_markings") != "no"

    def free(a, b):
        return not len(blocked.query(shapely.LineString([a, b]), predicate="intersects"))

    def beside(i, d, off):
        p, t = g.point(i, d)
        return p + np.array([-t[1], t[0]]) * off

    def dashes(i, off, on, gap, lo, hi, start, w, solid=()):
        """A broken line at `off` metres to the right of the middle. It runs on through `solid` stretches without a break."""
        period = on + gap
        d = lo - (lo + start) % period
        while d < hi:
            a, b = max(d, lo), min(d + on, hi)
            whole = any(s <= a and d + period <= t for s, t in solid)
            b = min(d + period, hi) if whole else b
            if b - a > 0.4:
                p, q = beside(i, a, off), beside(i, b, off)
                if free(p, q):
                    strokes.append((*p, *q, w))
            d += period

    lined = []
    for chain in streets["chains"]:
        run = 0.0
        for i, forward in chain:
            e, length = edges[i], lines[i].length
            if marked(i):
                lo, hi = mouth.get((i, 0), 0), length - mouth.get((i, 1), 0)
                if hi - lo > 5:
                    start = run if forward else -(run + length)
                    lined.append(substring(lines[i], lo, hi).buffer(e["half"] + 0.25, cap_style="flat"))
                    ahead, against = lane_plan(e)
                    n = ahead + against
                    near = [(max(d - 18, lo), min(d + 18, hi)) for d in halts.get(i, [])]
                    for k in range(1, n):
                        off = -e["half"] + 2 * e["half"] * k / n  # traffic keeps left, so the lanes ahead come first
                        if against and k == ahead:
                            if n >= 4:
                                for side in (-0.16, 0.16):
                                    dashes(i, off + side, 3, 0, lo, hi, start, THIN)
                            else:
                                dashes(i, off, 3, 3, lo, hi, start, THIN, near)
                        else:
                            dashes(i, off, 1.5, 3, lo, hi, start, THIN)
            run += length

    # Edge lines follow the kerb of marked streets, but not into the side roads.
    inner = shapely.MultiLineString([r for p in shapely.get_parts(streets["road"].buffer(-EDGE)) for r in (p.exterior, *p.interiors)]).simplify(0.03)
    lined += [r["island"].buffer(0.9) for r in streets["rings"] if r["island"].area > 30]
    band = shapely.union_all(lined).difference(shapely.union_all([c["line"].buffer(1.9, cap_style="flat") for c in streets["crossings"]]))
    shapely.prepare(band)
    cells = shapely.box(*np.stack([a.ravel() for a in np.meshgrid(np.arange(-800, 2300, 100), np.arange(-1700, 1400, 100))]), *np.stack([a.ravel() for a in np.meshgrid(np.arange(-700, 2400, 100), np.arange(-1600, 1500, 100))]))
    for part in shapely.get_parts(shapely.get_parts(shapely.intersection(shapely.intersection(inner, cells), shapely.intersection(band, cells)))):
        if part.geom_type == "LineString" and part.length > 0.05:
            strokes += [(*s, THIN) for s in pieces(part)]

    # Lanes round a wide roundabout.
    for r in streets["rings"]:
        if r["lap"] > 7.5:
            mid = r["island"].buffer(r["lap"] * 0.45).exterior
            n = int(mid.length / 4.5)
            for k in range(n):
                a, b = (mid.interpolate(t / n, normalized=True) for t in (k, k + 0.36))
                strokes.append((a.x, a.y, b.x, b.y, THIN))

    # Crossings: zebra stripes, or a pair of lines where there are lights.
    for c in streets["crossings"]:
        l = c["line"]
        a, b = (np.array(p) for p in (l.coords[0], l.coords[-1]))
        t = (b - a) / l.length
        _, along = g.point(c["edge"], c["at"])
        if c["lights"]:
            for side in (-1.3, 1.3):
                strokes.append((*(a + along * side + t * 0.2), *(b + along * side - t * 0.2), STOP_W))
            continue
        n = int((l.length - 0.4) / 1.1)
        first = (l.length - (n - 1) * 1.1) / 2
        for k in range(n):
            m = a + t * (first + k * 1.1)
            strokes.append((*(m - along * 1.35), *(m + along * 1.35), 0.55))

    def across(i, d, end):
        """The part of the carriageway that traffic towards `end` uses, as two points from kerb to middle."""
        e = edges[i]
        whole = [c for c in shapely.get_parts(g.cross(i, d, e["half"] + 3).intersection(streets["road"])) if c.distance(shapely.Point(g.point(i, d)[0])) < 0.2]
        if not whole:
            return None
        a, b = (np.array(p) for p in (whole[0].coords[0], whole[0].coords[-1]))  # left to right of the line
        mid = g.point(i, d)[0]
        if e["oneway"]:
            reach = e["half"] + 0.6  # not out into the road beside it
            return tuple(mid + (q - mid) * min(1, reach / max(np.hypot(*(q - mid)), 0.1)) for q in (a, b))
        ahead, against = lane_plan(e)
        split = beside(i, d, -e["half"] + 2 * e["half"] * ahead / (ahead + against))
        return (a, split) if end else (split, b)

    for s in streets["signals"]:
        for a in s["approaches"]:
            if ends := across(a["edge"], a["at"], a["end"]):
                strokes.append((*ends[0], *ends[1], STOP_W))
    for y in streets["yields"]:
        e = edges[y["edge"]]
        if (e["cls"] in MARKED or g.node(y["edge"], y["end"]) in streets["busy"]) and (ends := across(y["edge"], y["at"], y["end"])):
            p, q = ends
            n = max(1, round(math.dist(p, q) / 0.9))
            for k in range(n):
                strokes.append((*(p + (q - p) * (k + 0.17) / n), *(p + (q - p) * (k + 0.83) / n), YIELD_W))

    # Hatching where the carriageways part around open asphalt.
    for h in streets["hatched"]:
        core = h.buffer(-0.35)
        for p in shapely.get_parts(core):
            if p.is_empty or p.area < 6:
                continue
            strokes += [(*s, 0.15) for s in pieces(p.exterior.simplify(0.05))]
            box = np.array(p.minimum_rotated_rectangle.exterior.coords)
            u = box[1] - box[0] if math.dist(box[0], box[1]) > math.dist(box[1], box[2]) else box[2] - box[1]
            u = u / np.hypot(*u)
            slant = np.array([u[0] - u[1], u[0] + u[1]]) / math.sqrt(2)
            c = np.array(p.centroid.coords[0])
            for k in np.arange(-60, 60, 2.2):
                m = c + u * k
                bar = shapely.LineString([m - slant * 40, m + slant * 40]).buffer(0.28, cap_style="flat").intersection(p)
                shapes += [np.asarray(q.exterior.coords)[:-1] for q in shapely.get_parts(bar) if q.geom_type == "Polygon" and q.area > 0.1]

    # Turn arrows, only on the streets where the lanes are mapped.
    for i, e in enumerate(edges):
        if not g.driven[i] or e["up"] or e["ring"]:
            continue
        for end, name in ((1, "turn:lanes" if e["oneway"] else "turn:lanes:forward"), (0, "turn:lanes:backward")):
            turns = [t.split(";") for t in e["tags"].get(name, "").split("|")]
            if turns == [[""]] or not g.arrives(i, end) or len(g.at[g.node(i, end)]) < 3:
                continue
            ahead, against = lane_plan(e)
            lanes = (ahead if end else against)
            if len(turns) != lanes:
                continue
            stop = next((h for h in halts.get(i, []) if abs((lines[i].length - h if end else h) - mouth.get((i, end), 0)) < 12), lines[i].length - mouth.get((i, end), 0) if end else mouth.get((i, end), 0))
            for back in (7, 27):
                d = stop - back if end else stop + back
                if not 3 < d < lines[i].length - 3:
                    continue
                p, t = g.point(i, d)
                t = t if end else -t
                left = np.array([t[1], -t[0]])
                width = 2 * e["half"] / (ahead + against)
                for k, turn in enumerate(turns):
                    at = p + left * (e["half"] - width * (k + 0.5))
                    shapes += arrow(at, t, left, turn)
    return strokes, shapes


def arrow(at, t, left, turns):
    """Shaft of 4 m with a head for every direction."""
    P = lambda f, s: at + t * f + left * s
    out = [np.array([P(-2, -0.08), P(-2, 0.08), P(0.9, 0.08), P(0.9, -0.08)])]
    if not {"left", "right", "slight_left", "slight_right"} & set(turns) or "through" in turns:
        out += [np.array([P(0.9, -0.08), P(0.9, 0.08), P(1.4, 0.08), P(1.4, -0.08)]), np.array([P(1.3, 0.3), P(2.4, 0), P(1.3, -0.3)])]
    for name, s in (("left", 1), ("right", -1)):
        if name in turns or f"slight_{name}" in turns:
            out += [np.array([P(0.55, 0.05 * s), P(0.9, 0.05 * s), P(0.9, 0.55 * s), P(0.55, 0.55 * s)]), np.array([P(0.3, 0.5 * s), P(1.15, 0.5 * s), P(0.72, 1.1 * s)])]
    return out
