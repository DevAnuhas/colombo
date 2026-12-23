"""Bridges over water: which ways get a deck, and how far it rises.

A deck carries everything that crosses side by side: both carriageways, the gap between them and the footpaths. Its height is
a smooth field over the ground plan rather than a property of each way, so whatever stands or drives there, from kerbs to
wheels, reads the same number and nothing can come apart.
"""

import math

import numpy as np
import shapely
from shapely.geometry import LineString

RISE = 1.25  # highest crown in metres
GRADE = 0.07  # steepest slope along the road
CROSSFALL = 0.09  # steepest slope that a road passing the bridgehead may see
SIDE = 7.0  # the banks fall back to street level over this distance from the deck
PIERS = 9.5  # greatest distance between piers
WALKWAY = 2.2
union = shapely.union_all


def smooth(t):
    return np.sin(np.clip(t, 0, 1) * math.pi / 2) ** 2


def closed(geom, gap):
    return geom.buffer(gap / 2, join_style="mitre").buffer(-gap / 2, join_style="mitre")


def parts_of(geom):
    return [g for g in shapely.get_parts(shapely.get_parts(geom)) if g.geom_type == "LineString" and g.length > 0]


class Deck:
    """`area` is the slab, `kind` its railing; `lift` its height above the street at any point."""

    def __init__(self, area, kind, lines, water):
        self.area, self.kind, self.lines = area, kind, lines
        wet = area.intersection(water)
        longest = max((p for l, _ in lines for p in parts_of(l.intersection(wet))), key=lambda p: p.length)
        a, b = np.array(longest.coords[0]), np.array(longest.coords[-1])
        self.axis = (b - a) / np.hypot(*(b - a))
        along = shapely.get_coordinates(wet) @ self.axis
        self.span = along.min(), along.max()
        self.crown, self.ramp, self.run = 0.0, 0.0, 1.0
        self.corridor = None

    def shape(self, crown, ramp):
        """Rise by `crown` metres, starting `ramp` metres before the water."""
        self.crown, self.ramp = crown, ramp
        self.run = min((self.span[1] - self.span[0]) / 2 + ramp, 24.0)
        # The road leading up stays level across its width too.
        self.corridor = union([self.area, *(l.buffer(w, cap_style="flat") for l, w in self.lines)])
        shapely.prepare(self.corridor)

    def lift(self, xz):
        if not self.crown:
            return np.zeros(len(xz))
        t = xz @ self.axis
        out = smooth((t - self.span[0] + self.ramp) / self.run) * smooth((self.span[1] + self.ramp - t) / self.run) * self.crown
        near = out > 0
        out[near] *= 1 - smooth((shapely.distance(self.corridor, shapely.points(xz[near])) - 0.6) / SIDE)
        return out


def find(roads, paths, rails, water):
    """Decks for everything tagged as a bridge that has water below. Each input is a list of (geometry, tags, width)."""
    near = water.buffer(9)
    ribbons = {"road": [], "rail": []}
    for group, rows in (("road", roads), ("road", paths), ("rail", rails)):
        for line, tags, width in rows:
            if tags.get("bridge", "no") == "no" or line.intersection(water).length < 3:
                continue
            drivable = rows is roads
            half = width / 2 + (0.35 if not drivable else 0.6 if tags["highway"] == "service" else WALKWAY)
            for piece in parts_of(line.intersection(near)):
                if piece.intersects(water):
                    ribbons[group].append((piece, half, drivable))
    decks = []
    for group, rows in ribbons.items():
        whole = closed(union([l.buffer(h, cap_style="flat") for l, h, _ in rows]), 5.2)
        for area in shapely.get_parts(whole):
            mine = [r for r in rows if r[0].intersection(area).length > 0.5 * r[0].length]
            if mine and area.intersection(water).area > 6:
                kind = "parapet" if any(d for *_, d in mine) else "guard"
                decks.append(Deck(area, kind, [(l, h) for l, h, _ in mine], water))
    return decks


def slope(line, field):
    """Steepest grade met when travelling along a line."""
    n = max(2, int(line.length))
    xz = shapely.get_coordinates(line.interpolate(np.linspace(0, line.length, n + 1)))
    return np.abs(np.diff(field(xz))).max() / (line.length / n)


def raise_decks(decks, roads, rails):
    """Give every road deck the highest crown that keeps all streets around it gentle and the railway level."""
    ways, tree = [g for g, *_ in roads], shapely.STRtree([g for g, *_ in roads])
    for deck in decks:
        if deck.kind != "parapet":
            continue
        around = deck.area.buffer(45)
        local = [p for i in tree.query(around, predicate="intersects") for p in parts_of(ways[i].intersection(around)) if p.length > 2]
        tracks = [p for g, *_ in rails for p in parts_of(g.intersection(around)) if p.length > 2]
        # Side streets leave the crossing within the corridor, so only the bridge itself is held level across.
        best = 0.0, 0.0
        for ramp in (18, 15, 12, 9, 6, 3):
            run = min((deck.span[1] - deck.span[0]) / 2 + ramp, 24.0)
            crown = min(RISE, GRADE * 2 * run / math.pi)
            while crown > max(best[0], 0.15):
                deck.shape(crown, ramp)
                level = all(deck.lift(shapely.get_coordinates(shapely.segmentize(t, 2))).max() < 0.03 for t in tracks)
                if level and max(slope(l, deck.lift) for l in local) <= CROSSFALL:
                    best = crown, ramp
                    break
                crown -= 0.05
        deck.shape(*best)


def piers(deck, water):
    """Lines across the deck where a pier stands in the water below it."""
    out = []
    for line, half in deck.lines:
        for wet in parts_of(line.intersection(water)):
            n = math.ceil(wet.length / PIERS)
            for k in range(1, n):
                a, b = (wet.interpolate(wet.length * k / n + d) for d in (-0.2, 0.2))
                l = math.hypot(b.x - a.x, b.y - a.y) or 1
                dx, dz, x, z, h = (b.x - a.x) / l, (b.y - a.y) / l, (a.x + b.x) / 2, (a.y + b.y) / 2, half - 0.45
                out.append(LineString([(x - dz * h, z + dx * h), (x + dz * h, z - dx * h)]))
    return out
