"""Heights of the flyovers. The map says which streets are bridges but not how high, so they get the usual shape: level at the
height that lets a train pass, and a ramp down to the street at each end, as long as overrides/flyovers.csv says.
"""

from collections import defaultdict
from heapq import heappop, heappush

import numpy as np
import shapely
from shapely.ops import substring

TOP = 5.8  # metres from the street below to the deck
EASE = 15.0  # metres over which a slope begins and ends
LEAD = 12.0  # metres of ramp that still lie on the ground


def climb(d, ramp):
    """Height at `d` metres from the foot of a ramp."""
    g = TOP / (ramp - EASE)
    return np.select([d < EASE, d < ramp - EASE, d < ramp], [g * d * d / (2 * EASE), g * (d - EASE / 2), TOP - g * (ramp - d) ** 2 / (2 * EASE)], TOP)


def shape(edges):
    """Give every raised edge its heights. Returns the feet of the ramps as (edge, part of its line on the ground)."""
    up = [e for e in edges if e["up"]]
    links, feet = defaultdict(list), {}
    ground = {n for e in edges if not e["up"] for n in (e["a"], e["b"])}
    for e in up:
        line = shapely.segmentize(shapely.LineString(e["line"]), 3.0)
        e["line"] = np.asarray(line.coords)
        links[e["a"]].append((e["b"], line.length))
        links[e["b"]].append((e["a"], line.length))
        for n in {e["a"], e["b"]} & ground:
            feet[n] = e["way"]["ramp"]

    along = [shapely.line_locate_point(shapely.LineString(e["line"]), shapely.points(e["line"])) for e in up]
    for e in up:
        e["heights"] = np.full(len(e["line"]), TOP)
    for foot, ramp in feet.items():
        away, queue = {}, [(0.0, foot)]
        while queue:
            d, n = heappop(queue)
            if n not in away:
                away[n] = d
                for m, l in links[n]:
                    heappush(queue, (d + l, m))
        for e, s in zip(up, along):
            d = np.minimum(away.get(e["a"], np.inf) + s, away.get(e["b"], np.inf) + s[-1] - s)
            e["heights"] = np.minimum(e["heights"], climb(d, ramp))

    # Where a ramp leaves the main deck, both are one slab until there is a gap between them.
    for f, s in zip(up, along):
        for m in up:
            if m is f or m["a"] != f["a"] or m["way"]["half"] <= f["way"]["half"]:
                continue
            main = shapely.LineString(m["line"])
            shared = shapely.distance(main, shapely.points(f["line"])) < m["way"]["half"] + f["way"]["half"] + 0.6
            last = len(shared) if shared.all() else int(np.argmin(shared))
            level = np.interp(shapely.line_locate_point(main, shapely.points(f["line"])), shapely.line_locate_point(main, shapely.points(m["line"])), m["heights"])
            h = np.concatenate([level[:last], np.minimum(f["heights"][last:], level[last - 1])])
            grid = np.arange(0, s[-1], 1.0)
            even = np.convolve(np.pad(np.interp(grid, s, h), 8, mode="reflect", reflect_type="odd"), np.ones(17) / 17, mode="valid")
            f["heights"] = np.where(np.arange(len(h)) < last, h, np.interp(s, grid, even))

    out = []
    for e in up:
        line = shapely.LineString(e["line"])
        for n, end in ((e["a"], 0), (e["b"], 1)):
            if n in feet:
                out.append((e, substring(line, *((0, LEAD) if end == 0 else (line.length - LEAD, line.length)))))
    return out
