"""Resolve heights and facade style, then emit extrusion-ready solids: data/work/buildings.json."""

import csv
import json
from collections import Counter

import numpy as np
import shapely

from common import EXTENT, FLOOR_M, OVERRIDES, WORK, load, load_overrides, num, polygons, road_width, unit


def zone_of(x, z):
    """Zone boxes from the spec, in metres: lng 79.8475 = 276, 79.8585 = 1492; lat 6.919 = 885, 6.9305 = -387."""
    if port.contains(shapely.Point(x, z)):
        return "port"
    if x >= 1492:
        return "east"
    if x < 276:
        return "fort" if z < 885 else "coast"
    return "pettah" if z < -387 else "slave_island"


ZONE_FLOORS = {  # (small, large, area that counts as large)
    "fort": ((3, 5), (8, 15), 600),
    "pettah": ((2, 3), (2, 3), 0),
    "slave_island": ((2, 2), (3, 6), 80),
    "east": ((4, 8), (4, 8), 0),
    "coast": ((2, 3), (2, 3), 0),
    "port": ((1, 2), (2, 3), 600),
}
# A zone default is a guess about ordinary buildings. These types are never ordinary.
CLASS_HEIGHT = {
    "roof": 5.0, "mosque": 12.0, "church": 12.0, "chapel": 9.0, "temple": 9.0, "shrine": 6.0, "train_station": 8.0,
    "warehouse": 9.0, "industrial": 9.0, "school": 10.0, "college": 13.0, "house": 7.0,
}

# Wall paint by zone: warm colonial cream in Fort, sun-faded house paint in Pettah, pale plaster elsewhere.
CREAM = ["#efe3c4", "#f2ead6", "#e9d8b0", "#e6cfa0", "#f4eee0", "#dcbd8e", "#ead9bd", "#d8c3a0"]
PLASTER = ["#e9e2d0", "#efe9dc", "#e3d6b8", "#dfd2b4", "#e8dcc4", "#dcd8cc", "#cfcabd", "#e6cfa8", "#d3dbd8", "#e5cdbb"]
FADED = ["#d9b36c", "#86aaa5", "#c9896a", "#8fb0c4", "#dccfa8", "#b6c08c", "#cf9d97", "#e6dab9", "#9caabb", "#d6a251", "#c4d1c6",
         "#e2c4a0", "#b98f7c", "#efe4c8"]
CONCRETE = ["#c9c6be", "#bdbab2", "#d6d2c8", "#b9b6ae", "#d8cfbd", "#e0ddd4"]
GLASS = ["#5f8296", "#5b8791", "#7e8a90", "#6b7f8c", "#8a8f8c", "#4f7480", "#74838a"]
BALCONY = ["#e2e2dd", "#d9dcdb", "#e6dfd0", "#cfd3d2", "#ddd3c2"]
SHED = ["#a9adac", "#8f9b9e", "#b7b2a6", "#7f9095", "#9c8f80", "#6f8c98"]
TILE_ROOF = ["#a5593c", "#94502f", "#b0673f", "#85472f", "#9c6040", "#7b4a37"]
SHEET_ROOF = ["#8d9496", "#a3684f", "#6f8590", "#9a9c98", "#7a8f7f", "#b0aca2", "#8a5a48"]
SLAB_ROOF = ["#b5b1a7", "#a5a29a", "#c0bbb0", "#98968f"]
NAMED = {"silver": "#b8bcc0", "white": "#eeeeea", "fuchsia": "#a8407c", "green": "#5d8a5f", "gold": "#c9a13b", "blue": "#4a6f9c"}
# Keep in sync with web/src/kit/styles.ts.
# 0 is a footprint that only collides: its model is drawn by the app.
STYLE = {"plaster": 1, "glass": 2, "ribbon": 3, "shop": 4, "shed": 5, "colonial": 6, "balcony": 7, "brick": 8}
WALL = {"plaster": PLASTER, "glass": GLASS, "ribbon": CONCRETE, "shop": FADED, "shed": SHED, "colonial": CREAM, "balcony": BALCONY,
        "brick": ["#b23a36"]}
FLAT, TILED, SHEETED, BARE = 0, 1, 2, 3  # roof kinds: slab with parapet, pitched tile, pitched sheet, slab without parapet
STREET, PARTY = 1, 2  # edge flags; the upper 6 bits hold the clear depth in front of the wall in 25 cm steps


KIOSK = ["#2f8fb5", "#e0a02f", "#3f9a68", "#c8503c", "#efe6d0", "#d27a98", "#efe6d0", "#4c7fc0"]  # food stalls on the Green are painted to be seen
STALL_ROOF = ["#c9d2d4", "#a83e32", "#2f6f9c", "#3b7f56"]


def pick(palette, key, salt):
    return palette[int(unit(key, salt) * len(palette))]


def rgb(color):
    color = NAMED.get(color, color)
    return [int(color[i:i + 2], 16) for i in (1, 3, 5)] if color.startswith("#") and len(color) == 7 else None


def resolve_height(b, zone, area):
    """Returns (height, source). Order: override, height tag, floors, building type, kiosk, zone default."""
    if (row := overrides.get(b["id"])) is not None:
        return float(row["height"]), "override"
    tags, parent = b["tags"], b.get("parent")
    height = num(tags.get("height")) or b["height"]
    floors = num(tags.get("building:levels")) or b["num_floors"]
    if height:
        return height, "height tag"
    if floors:
        return floors * FLOOR_M + 0.5, "floors tag"
    if parent is not None:
        return resolve_height(parent, zone, area)
    if (h := CLASS_HEIGHT.get(tags.get("building"))) is not None:
        return h, "building type"
    if area < 150 and open_ground.distance(shapely.centroid(b["geom"])) < 15:
        return FLOOR_M + 0.5, "kiosk"  # food stalls on Galle Face Green, not 4 storey blocks
    small, large, limit = ZONE_FLOORS[zone]
    lo, hi = large if area > limit else small
    floors = lo + int(unit(b["id"], "floors") * (hi - lo + 1))
    # An 8 floor guess on a 30 m2 footprint is a pencil. Keep guesses no taller than twice their width.
    floors = max(1, min(floors, int(2 * area**0.5 / FLOOR_M)))
    # Real rooflines are uneven, and equal guesses on overlapping footprints would z-fight.
    return floors * FLOOR_M + 0.5 + (unit(b["id"], "jitter") - 0.5) * 0.9, "zone default"


def style_of(b, zone, top, area, on_main_road):
    kind, r = b["tags"].get("building") or "yes", unit(b["id"], "style")
    if b["id"] in facades:
        return facades[b["id"]]["style"]
    if kind in ("warehouse", "industrial", "roof") or zone == "port":
        return "shed"
    if kind in ("church", "chapel", "mosque", "temple", "train_station", "government"):
        return "colonial"
    if top >= 45:
        return "glass" if r < 0.4 else "balcony" if r < 0.78 else "ribbon"
    if zone == "pettah" and top < 18:
        return "shop"
    if zone == "fort":
        if top < 26:
            return "colonial" if r < 0.7 else "ribbon" if r < 0.85 else "plaster"
        return "ribbon" if r < 0.5 else "glass" if r < 0.68 else "colonial" if r < 0.85 else "balcony"
    if top >= 20:
        return "ribbon" if r < 0.4 else "balcony" if r < 0.72 else "glass" if r < 0.84 else "plaster"
    if on_main_road and top < 18 and area > 40:
        return "shop" if r < 0.75 else "ribbon"
    return "shop" if zone == "slave_island" and r < 0.4 else "colonial" if zone == "east" and r < 0.2 else "plaster"


def quad(poly):
    """The footprint as a clean four-sided shape, or None: only those get a pitched roof."""
    if poly.interiors:
        return None
    q = shapely.simplify(poly, 0.6)
    if len(q.exterior.coords) != 5 or abs(q.area - poly.area) > 0.05 * poly.area:
        return None
    side = np.diff(np.asarray(q.exterior.coords), axis=0)
    side /= np.hypot(*side.T)[:, None]
    return q if np.abs((side * np.roll(side, 1, axis=0)).sum(axis=1)).max() < 0.36 else None  # corners within 21 degrees of square


layers, merged = load("layers"), load("buildings")
overrides = load_overrides()
with open(OVERRIDES / "facades.csv", newline="") as f:
    facades = {r["osm_id"]: r for r in csv.DictReader(f)}
heroes = json.loads((OVERRIDES / "heroes.json").read_text())
replaced = {part for h in heroes.values() for part in h["replaces"]}
water = shapely.union_all([layers["ocean"].intersection(EXTENT), layers["lakes"]])
# Port land: mapped industrial/military areas north of Fort, plus the quay warehouses OSM leaves untagged.
port = shapely.union_all(
    [a["geom"] for a in layers["areas"] if a["class"] in ("industrial", "military")] + [shapely.box(-780, -1665, 860, -1310)]
)
open_ground = shapely.union_all([a["geom"] for a in layers["areas"]
                                 if a["class"] in ("park", "beach", "pitch", "recreation_ground") and a["geom"].area > 1e4])
shapely.prepare(open_ground)
roads = [(r["geom"], w) for r in layers["roads"] if (w := road_width(r["tags"]))]
road_tree = shapely.STRtree([g for g, _ in roads])
main_roads = shapely.union_all([r["geom"] for r in layers["roads"] if r["tags"]["highway"] in ("trunk", "primary", "secondary")])
shapely.prepare(main_roads)

out, how, passages, hero_at = [], Counter(), 0, {}
for b in merged["buildings"] + merged["parts"]:
    shape = shapely.union_all(b["polys"]) if b["polys"] else b["geom"]
    center = shapely.centroid(shape)
    if not EXTENT.contains(center):
        center = shapely.centroid(shape.intersection(EXTENT)) if shape.intersects(EXTENT) else None
    zone = zone_of(center.x, center.y) if center else "coast"
    top, source = resolve_height(b, zone, shape.area)
    how[source] += 1
    hero_at |= {name: [round(center.x, 2), round(center.y, 2)] for name, h in heroes.items() if h["at"] == b["id"]}
    if not b["polys"] or center is None:
        continue
    if b.get("podium"):
        # A tag on the outline is the podium only when it is lower than the towers standing on it.
        tallest = max((num(p["tags"].get("height")) or 0 for p in merged["parts"] if p.get("parent") is b), default=0)
        if top >= tallest and b["id"] not in overrides:
            top = 16.0
    if top <= 0:
        continue
    tags = b["tags"]
    base = num(tags.get("min_height")) or (num(tags.get("building:min_level")) or 0) * FLOOR_M
    if tags.get("building") == "roof":
        base = max(top - 0.6, 0)
    elif base >= top:
        base = 0.0
    style = style_of(b, zone, top, shape.area, shapely.dwithin(main_roads, shape, 14))
    canopy = tags.get("building") == "roof"
    r = unit(b["id"], "tile")
    if canopy:
        kind = BARE
    elif style == "shed" and top < 20 and shape.area < 9000:
        kind = SHEETED
    elif source == "kiosk":
        kind = SHEETED
    elif top < 17 and shape.area < 900 and style != "glass":
        # Old Pettah and Fort roofs are mostly clay tile or sheet; newer walk-ups end in a slab.
        kind = TILED if r < {"colonial": 0.75, "shop": 0.42}.get(style, 0.4) else SHEETED if r < {"shop": 0.68}.get(style, 0.5) else FLAT
    else:
        kind = FLAT
    roof = rgb(tags.get("roof:colour", "")) or rgb(pick({FLAT: SLAB_ROOF, TILED: TILE_ROOF}.get(kind, SHEET_ROOF), b["id"], "roof"))
    wall = rgb(facades[b["id"]]["wall"]) if b["id"] in facades else rgb(tags.get("building:colour", "")) or rgb(pick(WALL[style], b["id"], "wall"))

    if source == "kiosk":
        wall, roof = rgb(pick(KIOSK, b["id"], "wall")), rgb(pick(STALL_ROOF, b["id"], "roof"))

    solids = []
    for poly in b["polys"]:
        crossing = [g.buffer(w / 2, cap_style="flat") for g, w in (roads[i] for i in road_tree.query(poly, predicate="intersects"))
                    if g.intersection(poly).length > 1] if base < 5 else []
        if crossing and tags.get("building") != "roof":
            # A mapped road runs through the footprint: open a 5 m passage instead of walling it off.
            tunnel = shapely.union_all(crossing)
            passages += 1
            solids += [(p, base, top) for p in polygons(poly.difference(tunnel)) if p.area > 4]
            if top > 6.5:
                solids += [(p, 5.0, top) for p in polygons(poly.intersection(tunnel)) if p.area > 4]
        else:
            solids.append((poly, base, top))
    out.append({"id": b["id"], "src": b["src"], "name": tags.get("name:en") or tags.get("name"), "x": center.x, "z": center.y,
                "style": 0 if b["id"] in replaced else STYLE[style], "seed": int(unit(b["id"], "seed") * 255), "wall": wall, "roof": roof,
                "canopy": canopy, "roof_kind": kind, "solids": solids, "passage": len(solids) != len(b["polys"])})

# Nothing may float: a raised solid keeps its base only if something underneath reaches it.
flat = [(p, lo, hi) for b in out for p, lo, hi in b["solids"]]
tree = shapely.STRtree([p for p, _, _ in flat])
dropped = 0
for b in out:
    for k, (poly, lo, hi) in enumerate(b["solids"]):
        if lo <= 2 or b["canopy"] or b["passage"]:
            continue
        under = [i for i in tree.query(poly, predicate="intersects") if flat[i][1] < lo and flat[i][2] >= lo - 1
                 and flat[i][0].intersection(poly).area > 0.05 * poly.area]
        if not under:
            b["solids"][k] = (poly, 0.0, hi)
            dropped += 1

# Towers and the podiums they stand on are often mapped with the same outer edge. Growing the lower one
# by 20 cm keeps their walls from sharing a plane and z-fighting.
grown = 0
for b in out:
    for k, (poly, lo, hi) in enumerate(b["solids"]):
        taller = any(flat[i][2] > hi + 2 and flat[i][1] < hi and flat[i][0].intersection(poly).area > 1
                     for i in tree.query(poly, predicate="intersects"))
        if taller:
            b["solids"][k] = (poly.buffer(0.2, join_style="mitre"), lo, hi)
            grown += 1

def ring(coords, ccw):
    """Rounded open ring; exteriors run counter-clockwise in (x, z), which makes walls face outwards."""
    c = np.round(np.asarray(coords)[:-1], 2)
    area = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
    return c if (area > 0) == ccw else c[::-1]


shapely.prepare(water)
for b in out:
    solids = []
    for poly, lo, hi in b["solids"]:
        for p in polygons(shapely.set_precision(poly, 0.02)):
            kind = b["roof_kind"]
            if kind in (TILED, SHEETED):
                p, kind = (q, kind) if (q := quad(p)) else (p, FLAT)
            # Buildings standing in the lake need walls down to the lake bed.
            foot = -2.5 if lo == 0 and water.intersects(p) else lo
            solids.append({"base": round(foot, 2), "top": round(hi + b["seed"] / 255 * 0.1, 2), "roof_kind": kind,
                           "rings": [ring(p.exterior.coords, True), *(ring(h.coords, False) for h in p.interiors)]})
    b["solids"] = solids
    del b["passage"]

# What each wall looks at decides how it is dressed: a street front gets shopfronts, awnings and arcades,
# a wall buried in the neighbour gets nothing.
solid_list = [s for b in out for s in b["solids"]]
shapes = np.array([shapely.Polygon(s["rings"][0]) for s in solid_list])
tops, bases = np.array([s["top"] for s in solid_list]), np.array([s["base"] for s in solid_list])
tree = shapely.STRtree(shapes)
a = np.concatenate([r for s in solid_list for r in s["rings"]])
z = np.concatenate([np.roll(r, -1, axis=0) for s in solid_list for r in s["rings"]])
owner = np.concatenate([np.full(sum(len(r) for r in s["rings"]), k) for k, s in enumerate(solid_list)])
d = z - a
length = np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6)
normal, mid = np.column_stack([d[:, 1], -d[:, 0]]) / length[:, None], (a + z) / 2


def rays(start, end):
    return shapely.linestrings(np.stack([mid + normal * start, mid + normal * end], axis=1))


party = np.zeros(len(a), bool)
for i, k in tree.query(shapely.points(mid + normal * 0.45), predicate="intersects").T:
    if k != owner[i] and bases[k] < 3 and tops[k] >= tops[owner[i]] - 1.5:
        party[i] = True
clear = np.full(len(a), 15.0)
ahead = rays(0.3, 15)
for i, k in tree.query(ahead, predicate="intersects").T:
    if k != owner[i] and bases[k] < 4:
        clear[i] = min(clear[i], shapely.distance(shapes[k], shapely.points(*mid[i])))
streets = [(r["geom"], w) for r in layers["roads"] if (w := road_width(r["tags"])) and r["tags"]["highway"] != "service"]
street_tree = shapely.STRtree([g for g, _ in streets])
street = np.zeros(len(a), bool)
for i, k in street_tree.query(rays(0.0, 18), predicate="intersects").T:
    gap = shapely.distance(streets[k][0], shapely.points(*mid[i])) - streets[k][1] / 2
    if gap < clear[i] + 1:
        street[i] = True
        clear[i] = min(clear[i], max(gap, 0))
for i, k in road_tree.query(rays(0.0, 6), predicate="intersects").T:  # arcades must not stand on service lanes either
    clear[i] = min(clear[i], max(shapely.distance(roads[k][0], shapely.points(*mid[i])) - roads[k][1] / 2, 0))
flags = street * STREET + party * PARTY + (np.clip(clear / 0.25, 0, 63).astype(int) << 2)
at = 0
for s in solid_list:
    s["edges"] = []
    for r in s["rings"]:
        s["edges"].append(flags[at:at + len(r)].tolist())
        at += len(r)
    s["rings"] = [r.tolist() for r in s["rings"]]

(WORK / "buildings.json").write_text(json.dumps({
    "merged": len(merged["buildings"]), "sources": dict(Counter(b["src"] for b in merged["buildings"])),
    "heights": dict(how), "heroes": hero_at, "buildings": out}))
print(f"heights: {dict(how)}; {len(out)} extruded records, {passages} road passages, {dropped} unsupported bases dropped to ground, "
      f"{grown} podiums grown clear of their towers")
print(f"facades: {dict(Counter(b['style'] for b in out))} (style: count), roofs {dict(Counter(s['roof_kind'] for s in solid_list))}, "
      f"{len(a)} walls of which {int(street.sum())} face a street and {int(party.sum())} are party walls")
