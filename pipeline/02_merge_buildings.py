"""Merge footprints: every OSM building, plus Overture ML footprints where OSM has nothing."""

from collections import Counter

import numpy as np
import shapely

from common import load, polygons, road_width, save

MIN_AREA, MAX_IOU, MAX_OSM_COVER, MAX_INSIDE = 12.0, 0.1, 0.3, 0.3

layers = load("layers")
osm, ml = layers["buildings"], layers["ml"]
for b in osm + ml + layers["parts"]:
    b["polys"] = polygons(b["geom"])

osm_geoms = np.array([shapely.union_all(b["polys"]) for b in osm])
osm_tree = shapely.STRtree(osm_geoms)
osm_area = shapely.area(osm_geoms)
ribbons = np.array([r["geom"].buffer(w / 2) for r in layers["roads"] if (w := road_width(r["tags"]))])
road_tree = shapely.STRtree(ribbons)

why, kept = Counter(), []
for b in ml:
    geom = shapely.union_all(b["polys"])
    if geom.area < MIN_AREA:
        why["under 12 m2"] += 1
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
    # Trim what is left of the overlap so walls never coincide, and pull ML noise off the carriageway.
    cut = list(shapely.buffer(osm_geoms[hits], 0.2)) + list(ribbons[road_tree.query(geom, predicate="intersects")])
    pieces = polygons(geom.difference(shapely.union_all(cut)).simplify(0.1)) if cut else b["polys"]
    b["polys"] = [p for p in pieces if p.area >= MIN_AREA]
    if not b["polys"]:
        why["only on a road"] += 1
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
print(f"merge: {len(osm)} OSM + {len(kept)} Overture ML = {len(merged)} buildings "
      f"({dict(Counter(b['src'] for b in kept))}), {len(parts)} parts; "
      f"{with_parts} outlines split into parts; ML dropped: {dict(why)}")
