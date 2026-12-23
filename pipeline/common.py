"""Shared constants, projection and file helpers for the pipeline steps."""

import csv
import pickle
import re
import zlib
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WORK = DATA / "work"
OVERRIDES = Path(__file__).resolve().parent / "overrides"

LAT0, LNG0 = 6.9270, 79.8450
TILE = 250.0
# Not a multiple of 250 from the origin: the bbox is 2984 x 2986 m, so 12 x 12 tiles only cover it
# when the grid starts at the bbox corner. Later phases extend it with negative or larger indices.
GRID_X0, GRID_Z0, GRID_N = -780.0, -1665.0, 12
EXTENT = shapely.box(GRID_X0, GRID_Z0, GRID_X0 + GRID_N * TILE, GRID_Z0 + GRID_N * TILE)

FLOOR_M = 3.2
RISE_UNITS = 200  # steps per metre in the raster of bridge heights

_to_local = Transformer.from_crs(
    4326, f"+proj=aeqd +lat_0={LAT0} +lon_0={LNG0} +units=m", always_xy=True
)


def to_local(geom):
    """WGS84 geometry to local metres: x = east, second coordinate = south (three.js z)."""

    def fn(c):
        x, y = _to_local.transform(c[:, 0], c[:, 1])
        return np.column_stack([x, -np.asarray(y)])

    return shapely.transform(shapely.force_2d(geom), fn)


def polygons(geom):
    """Flatten any geometry to its valid, non-empty polygons."""
    if geom is None or geom.is_empty:
        return []
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    return [p for p in shapely.get_parts(shapely.get_parts(geom)) if p.geom_type == "Polygon" and p.area > 0]


def num(value):
    """First number in a tag value ("15 m" -> 15.0), else None."""
    m = re.match(r"\s*(-?\d+(?:\.\d+)?)", str(value)) if value is not None else None
    return float(m.group(1)) if m else None


def unit(key, salt=""):
    """Stable pseudo-random number in [0, 1) for an id."""
    return zlib.crc32(f"{key}{salt}".encode()) / 2**32


def height_at(rise, x, z):
    """Metres that bridge decks lift the ground here: the raster from 05_roads_water.py, read the way the app does."""
    step = GRID_N * TILE / (len(rise) - 1)
    u, v = (np.clip((np.asarray(a) - o) / step, 0, len(rise) - 1.001) for a, o in ((x, GRID_X0), (z, GRID_Z0)))
    i, j = u.astype(int), v.astype(int)
    f, g = u - i, v - j
    return ((rise[j, i] * (1 - f) + rise[j, i + 1] * f) * (1 - g) + (rise[j + 1, i] * (1 - f) + rise[j + 1, i + 1] * f) * g) / RISE_UNITS


def load_overrides():
    with open(OVERRIDES / "heights.csv", newline="") as f:
        return {r["osm_id"]: r for r in csv.DictReader(f)}


def save(name, obj):
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / f"{name}.pkl").write_bytes(pickle.dumps(obj))


def load(name):
    return pickle.loads((WORK / f"{name}.pkl").read_bytes())


# Carriageway width by highway class in metres; `lanes` wins when tagged.
ROAD_WIDTH = {
    "trunk": 10, "primary": 9, "secondary": 8, "tertiary": 7, "residential": 5.5, "unclassified": 5.5,
    "living_street": 5, "busway": 4, "service": 3.5,
}
PATH_WIDTH = {"pedestrian": 5, "footway": 2.2, "path": 1.8, "cycleway": 2.2, "steps": 2.2}


def road_width(tags):
    """Width of a drivable way, or None for paths and classes we do not draw.

    Motorways here are only the Port Access Elevated Highway: a viaduct with no at-grade ramps, so
    flattening it would cut a road through the port, and nothing could reach it in the air.
    """
    cls = tags["highway"].removesuffix("_link")
    if cls not in ROAD_WIDTH:
        return None
    lanes = num(tags.get("lanes"))
    if lanes and cls != "service":
        return max(lanes * 3.2 + 0.6, 4.0)
    width = ROAD_WIDTH[cls]
    if tags["highway"].endswith("_link"):
        return min(width, 5.5)
    return min(width, 7.0) if tags.get("oneway") == "yes" else width
