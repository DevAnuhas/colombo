"""Merge footprints: every OSM building, plus Overture ML footprints where OSM has nothing."""

import json
from collections import Counter

import numpy as np
import shapely

from common import OVERRIDES, load, polygons, save

MIN_AREA, MAX_IOU, MAX_OSM_COVER, MAX_INSIDE = 12.0, 0.1, 0.3, 0.3
SETBACK = 0.3  # metres between a kerb and the wall behind it

layers, streets = load("layers"), load("streets")
osm, ml = layers["buildings"], layers["ml"]

# Nothing stands on a carriageway or under a flyover. Only two kinds of lane run on under a building: those mapped as covered, and driveways
# drawn right through one, which 04_heights.py opens at street level.
driveways = [shapely.LineString(e["line"]) for e in streets["edges"] if e["cls"] == "service" and not e["up"]]
driveway_tree = shapely.STRtree(driveways)
# Where a driveway meets a proper street the opening is the street's, with its corners.
avenues = shapely.union_all([shapely.LineString(e["line"]).buffer(e["half"] + 5) for e in streets["edges"] if e["cls"] != "service" and not e["up"]])
shapely.prepare(avenues)
cells = shapely.box(*(g.ravel() for g in np.meshgrid(np.arange(-800, 2300, 100), np.arange(-1700, 1400, 100))), *(g.ravel() for g in np.meshgrid(np.arange(-700, 2400, 100), np.arange(-1600, 1500, 100))))
kerbs = shapely.intersection(shapely.union_all([streets["road"].difference(streets["covered"]), streets["flyover"]]).buffer(SETBACK, join_style="mitre"), cells)
kerbs = kerbs[~shapely.is_empty(kerbs)]
kerb_tree = shapely.STRtree(kerbs)


def off_road(geom):
    """A footprint without what sticks out into the street, as its pieces that are still buildings."""
    near = kerb_tree.query(geom, predicate="intersects")
    if not len(near):
        return polygons(geom)
    through = [driveways[i].buffer(3.4, cap_style="flat") for i in driveway_tree.query(geom, predicate="intersects") if driveways[i].intersection(geom).length > 6]
    left = geom.difference(shapely.union_all(kerbs[near]).difference(shapely.union_all(through).difference(avenues.intersection(geom.envelope))))
    return [p for p in polygons(left) if p.area >= 8 and not p.buffer(-0.7).is_empty]


heroes = json.loads((OVERRIDES / "heroes.json").read_text()).values()
landmarks = {i for h in heroes for i in [h["at"], *h.get("parts", {}).values(), *h.get("replaces", [])]}
trimmed = gone = 0
for b in osm + ml + layers["parts"]:
    b["polys"] = polygons(b["geom"])
    if b["id"] in landmarks and shapely.area(shapely.intersection(b["geom"], kerbs)).sum() < 5:
        continue  # their models are fitted to the plan as it is mapped
    before = sum(p.area for p in b["polys"])
    b["polys"] = [q for p in b["polys"] for q in off_road(p)]
    trimmed += sum(p.area for p in b["polys"]) < before - 0.5
    gone += not b["polys"]

osm_geoms = np.array([shapely.union_all(b["polys"]) for b in osm])
osm_tree = shapely.STRtree(osm_geoms)
osm_area = shapely.area(osm_geoms)
why, kept = Counter(), []
for b in ml:
    geom = shapely.union_all(b["polys"])
    if geom.area < MIN_AREA:
        why["only on a road" if b["geom"].area >= MIN_AREA else "under 12 m2"] += 1
        continue
    hits = osm_tree.query(geom, predicate="intersects")
    inter = shapely.area(shapely.intersection(osm_geoms[hits], geom))
    if (inter / (osm_area[hits] + geom.area - inter) >= MAX_IOU).any():
        why["IoU >= 0.1 with OSM"] += 1
        continue
    # IoU alone lets a 60 m2 shed through when it sits inside a 2,000 m2 OSM block (IoU 0.03).
    if (inter / osm_area[hits] >= MAX_OSM_COVER).any() or inter.sum() / geom.area >= MAX_INSIDE:
        why["contained in / covering OSM"] += 1
        continue
    if len(hits):  # trim what is left of the overlap so walls never coincide
        b["polys"] = [p for p in polygons(geom.difference(shapely.union_all(shapely.buffer(osm_geoms[hits], 0.2))).simplify(0.1)) if p.area >= MIN_AREA]
    if not b["polys"]:
        why["contained in / covering OSM"] += 1
        continue
    kept.append(b)

# Simple 3D Buildings: parts replace their outline; what they leave uncovered stays as a podium.
parts = layers["parts"]
part_geoms = np.array([shapely.union_all(p["polys"]) for p in parts])
part_tree = shapely.STRtree(part_geoms)
with_parts = 0
for b, geom in zip(osm, osm_geoms):
    inside = [i for i in part_tree.query(geom, predicate="intersects")
              if part_geoms[i].intersection(geom).area > 0.5 * part_geoms[i].area]
    if not inside:
        continue
    with_parts += 1
    for i in inside:
        parts[i]["parent"] = b
    # Opening by 1 m drops the slivers left where part and outline edges almost coincide.
    rest = geom.difference(shapely.union_all(part_geoms[inside])).buffer(-1).buffer(1, join_style="mitre")
    b["polys"], b["podium"] = [p for p in polygons(rest) if p.area >= 25], True

merged = osm + kept
save("buildings", {"buildings": merged, "parts": parts})
print(f"merge: {trimmed} footprints cut back to the kerb, {gone} of them dropped because nothing usable was left")
print(f"merge: {len(osm)} OSM + {len(kept)} Overture ML = {len(merged)} buildings "
      f"({dict(Counter(b['src'] for b in kept))}), {len(parts)} parts; "
      f"{with_parts} outlines split into parts; ML dropped: {dict(why)}")
