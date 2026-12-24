"""Read clipped OSM + Overture, project to local metres, split into the layers later steps need."""

import json
import subprocess

import pyarrow.parquet as pq
import shapely
from shapely.geometry import shape

from common import DATA, EXTENT, load_overrides, polygons, save, to_local


def osm_id(feature_id):
    """osmium area ids encode the source object: even = way, odd = relation."""
    kind, n = feature_id[0], int(feature_id[1:])
    if kind != "a":
        return feature_id
    return f"r{(n - 1) // 2}" if n % 2 else f"w{n // 2}"


def overture(layer):
    for row in pq.read_table(DATA / f"overture_{layer}.parquet").to_pylist():
        yield row, shapely.from_wkb(row["geometry"])


forced = load_overrides()  # e.g. Galle Face Hotel is mapped as tourism=hotel with no building tag
buildings, parts, roads, rails, crossings, areas, osm_water = [], [], [], [], [], [], []
trees, tree_rows, bus_stops, road_nodes = [], [], [], []

with open(DATA / "core.geojsonseq") as f:
    for line in f:
        feat = json.loads(line)
        tags, kind = feat["properties"], feat["geometry"]["type"]
        fid = osm_id(feat["id"])
        if kind.endswith("Polygon"):
            is_building = tags.get("building", "no") != "no" or fid in forced
            is_part = tags.get("building:part", "no") != "no" and not is_building
            if not (is_building or is_part or tags.get("natural") or tags.get("highway") == "pedestrian"):
                continue
            geom = to_local(shape(feat["geometry"]))
            if is_building:
                buildings.append({"id": fid, "geom": geom, "tags": tags, "src": "osm"})
            elif is_part:
                parts.append({"id": fid, "geom": geom, "tags": tags, "src": "osm"})
            elif tags.get("natural") == "water":
                osm_water += polygons(geom)
            else:
                areas.append({"class": tags.get("natural") or "pedestrian", "geom": geom})
        elif kind == "Point" and (tags.get("natural") == "tree" or tags.get("highway") == "bus_stop"):
            p = to_local(shape(feat["geometry"]))
            if EXTENT.contains(p):
                (trees if tags.get("natural") == "tree" else bus_stops).append({"id": fid, "geom": p, "tags": tags})
        elif kind == "Point" and tags.get("highway") in ("traffic_signals", "crossing"):
            p = to_local(shape(feat["geometry"]))
            if EXTENT.contains(p):
                road_nodes.append({"id": fid, "geom": p, "tags": tags})
        elif kind == "LineString" and tags.get("natural") == "tree_row":
            tree_rows.append(to_local(shape(feat["geometry"])))
        elif kind == "LineString" and ("highway" in tags or "railway" in tags):
            underground = tags.get("tunnel", "no") != "no" or (tags.get("layer") or "0").startswith("-")
            if underground or tags.get("area") == "yes":
                continue
            geom = to_local(shape(feat["geometry"]))
            if not geom.intersects(EXTENT):
                continue
            rec = {"id": fid, "geom": geom, "tags": tags}
            if tags.get("railway") in ("rail", "light_rail"):
                rails.append(rec)
            elif tags.get("footway") == "crossing":
                crossings.append(rec)
            elif "highway" in tags:
                roads.append(rec)

# Turn restrictions are relations, which the export above leaves out. The filter adds the ways and nodes they refer to.
restrictions, relations, at, chains = [], [], {}, {}
opl = subprocess.run(["osmium", "tags-filter", "-f", "opl", str(DATA / "core.osm.pbf"), "r/type=restriction"], check=True, capture_output=True, text=True).stdout
for line in opl.splitlines():
    field = {f[0]: f[1:] for f in line.split(" ")[1:]}
    ref = line.split(" ")[0]
    if ref[0] == "n" and field.get("x"):
        at[ref] = to_local(shapely.Point(float(field["x"]), float(field["y"]))).coords[0]
    elif ref[0] == "w":
        chains[ref] = field["N"].split(",") if field.get("N") else []
    elif ref[0] == "r":
        relations.append((dict(t.split("=") for t in field["T"].split(",")), [m.split("@") for m in field["M"].split(",")]))
for tags, members in relations:
    role = {r: m for m, r in members}
    if role.keys() >= {"from", "via", "to"}:
        via = [role["via"]] if role["via"][0] == "n" else [n.split("x")[0] for n in chains.get(role["via"], [])]
        restrictions.append({"kind": tags["restriction"], "from": role["from"], "to": role["to"], "via": [at[n] for n in via if n in at]})

ml, attrs = [], {}
for row, geom in overture("building"):
    source = row["sources"][0]
    info = {"height": row["height"], "num_floors": row["num_floors"]}
    if source["dataset"] == "OpenStreetMap":
        attrs[source["record_id"].split("@")[0]] = info
    else:
        ml.append({"id": row["id"], "geom": to_local(geom), "tags": {}, "src": source["dataset"].split()[0].lower(), **info})
for row, _ in overture("building_part"):
    attrs[row["sources"][0]["record_id"].split("@")[0]] = {"height": row["height"], "num_floors": row["num_floors"]}
for b in buildings + parts:
    b.update(attrs.get(b["id"], {"height": None, "num_floors": None}))

# The ocean polygon is OSM coastline already assembled by Overture; it spans a whole degree, so it also
# gives the coarse coastline drawn beyond the tile grid.
far = EXTENT.buffer(9000, join_style="mitre")
ocean = shapely.union_all([
    to_local(shapely.clip_by_rect(geom, 79.70, 6.80, 80.00, 7.00)) for row, geom in overture("water") if row["class"] == "ocean"
]).intersection(far)
lakes = shapely.union_all(osm_water + [
    to_local(g) for row, g in overture("water")
    if g.geom_type.endswith("Polygon") and row["subtype"] in ("lake", "river", "canal", "pond", "water")
]).intersection(EXTENT)

for row, geom in overture("land_use"):
    if geom.geom_type.endswith("Polygon"):
        areas.append({"class": row["class"], "geom": to_local(geom)})

segments = [to_local(g) for row, g in overture("segment") if row["subtype"] == "road" and row["class"] in (
    "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service")]

save("layers", {
    "buildings": buildings, "parts": parts, "ml": ml, "roads": roads, "rails": rails, "crossings": crossings,
    "areas": areas, "ocean": ocean, "far": far, "lakes": lakes, "segments": segments,
    "trees": trees, "tree_rows": tree_rows, "bus_stops": bus_stops,
    "road_nodes": road_nodes, "restrictions": restrictions,
})
print(f"extract: {len(buildings)} OSM buildings, {len(parts)} parts, {len(ml)} Overture ML footprints, "
      f"{len(roads)} road/path ways, {len(rails)} rail ways, lakes {lakes.area / 1e4:.1f} ha, "
      f"{len(trees)} trees, {len(tree_rows)} tree rows, {len(bus_stops)} bus stops, "
      f"{len(road_nodes)} signal and crossing nodes, {len(restrictions)} turn restrictions")
