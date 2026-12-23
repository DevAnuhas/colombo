"""Resolve heights and facade style, then emit extrusion-ready solids: data/work/buildings.json."""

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

PLASTER = ["#e9e2d0", "#efe9dc", "#e3d6b8", "#dccfae", "#e8dcc4", "#d9d4c8", "#cfc8b8", "#e6cfa8"]
SHOP = ["#e8dcc4", "#d6bd8c", "#c79a86", "#a3b8ae", "#bcc6cb", "#dfcda2", "#d3b1aa", "#bcc4a8", "#efe6d2", "#cfd4ce"]
CONCRETE = ["#c9c6be", "#bdbab2", "#d6d2c8", "#b3b1ab", "#cfc9bb"]
GLASS = ["#6f8794", "#5f7a86", "#7d929b", "#66808c", "#8a9aa0", "#54707c"]
SHED = ["#a9adac", "#8f9b9e", "#b7b2a6", "#7f9095", "#9c8f80"]
TILE_ROOF = ["#9a5b43", "#8a4f3b", "#a8664a", "#7d4a3a", "#93604c"]
SHEET_ROOF = ["#8d9496", "#a3684f", "#6f8590", "#9a9c98", "#7a8f7f", "#b0aca2"]
SLAB_ROOF = ["#b5b1a7", "#a5a29a", "#c0bbb0", "#98968f"]
NAMED = {"silver": "#b8bcc0", "white": "#eeeeea", "fuchsia": "#a8407c", "green": "#5d8a5f", "gold": "#c9a13b", "blue": "#4a6f9c"}
STYLE = {"plaster": 1, "glass": 2, "ribbon": 3, "shop": 4, "blank": 5}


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


def style_of(b, zone, top, area):
    kind, r = b["tags"].get("building") or "yes", unit(b["id"], "style")
    if kind in ("warehouse", "industrial", "roof") or zone == "port":
        return "blank"
    if top >= 45:
        return "glass" if r < 0.6 else "ribbon"
    if zone == "pettah" and top < 18:
        return "shop"
    if top >= 20:
        return "ribbon" if r < 0.6 else "glass" if r < 0.75 else "plaster"
    return "shop" if zone == "slave_island" and r < 0.35 else "plaster"


layers, merged = load("layers"), load("buildings")
overrides = load_overrides()
lathes = json.loads((OVERRIDES / "lathes.json").read_text())
replaced = {part for l in lathes.values() for part in l["replaces"]}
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

out, how, passages = [], Counter(), 0
for b in merged["buildings"]:
    if b["id"] in lathes:
        c = shapely.centroid(b["geom"])
        rows = [[y, r, *rgb(band["color"])] for band in lathes[b["id"]]["profile"] for y, r in band["points"]]
        out.append({"id": b["id"], "src": "osm", "name": lathes[b["id"]]["name"], "x": c.x, "z": c.y, "style": 0, "seed": 0,
                    "canopy": False, "passage": False, "solids": [], "lathe": rows})
for b in merged["buildings"] + merged["parts"]:
    shape = shapely.union_all(b["polys"]) if b["polys"] else b["geom"]
    center = shapely.centroid(shape)
    if not EXTENT.contains(center):
        center = shapely.centroid(shape.intersection(EXTENT)) if shape.intersects(EXTENT) else None
    zone = zone_of(center.x, center.y) if center else "coast"
    top, source = resolve_height(b, zone, shape.area)
    how[source] += 1
    if not b["polys"] or center is None or b["id"] in replaced:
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
    style = style_of(b, zone, top, shape.area)
    low = top < 14 and shape.area < 500
    roof = rgb(tags.get("roof:colour", "")) or rgb(pick(
        SHEET_ROOF if style == "blank" else TILE_ROOF if low and unit(b["id"], "tile") < 0.45 else SHEET_ROOF if low else SLAB_ROOF, b["id"], "roof"))
    wall = rgb(tags.get("building:colour", "")) or rgb(pick(
        {"plaster": PLASTER, "glass": GLASS, "ribbon": CONCRETE, "shop": SHOP, "blank": SHED}[style], b["id"], "wall"))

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
                "style": STYLE[style], "seed": int(unit(b["id"], "seed") * 255), "wall": wall, "roof": roof,
                "canopy": tags.get("building") == "roof", "solids": solids, "passage": len(solids) != len(b["polys"])})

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

shapely.prepare(water)
for b in out:
    solids = []
    for poly, lo, hi in b["solids"]:
        poly = shapely.orient_polygons(shapely.set_precision(poly, 0.02))
        for p in polygons(poly):
            # Buildings standing in the lake need walls down to the lake bed.
            foot = -2.5 if lo == 0 and water.intersects(p) else lo
            solids.append({"base": round(foot, 2), "top": round(hi + b["seed"] / 255 * 0.1, 2), "rings": [
                np.round(np.asarray(r.coords)[:-1], 2).tolist() for r in (p.exterior, *p.interiors)]})
    b["solids"] = solids
    del b["passage"]

(WORK / "buildings.json").write_text(json.dumps({
    "merged": len(merged["buildings"]), "sources": dict(Counter(b["src"] for b in merged["buildings"])),
    "heights": dict(how), "buildings": out}))
print(f"heights: {dict(how)}; {len(out)} extruded records, {passages} road passages, {dropped} unsupported bases dropped to ground, "
      f"{grown} podiums grown clear of their towers")
