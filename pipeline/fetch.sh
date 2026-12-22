#!/usr/bin/env bash
# Download the raw inputs once: Geofabrik Sri Lanka clipped to the core bbox, plus Overture layers.
# Delete data/ to refresh.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data
BBOX=79.838,6.915,79.865,6.942 # west,south,east,north

if [ ! -f data/lk.osm.pbf ]; then
  curl -fL -o data/lk.osm.pbf.part https://download.geofabrik.de/asia/sri-lanka-latest.osm.pbf
  mv data/lk.osm.pbf.part data/lk.osm.pbf
fi
# "smart" keeps multipolygons whole, otherwise Beira Lake arrives with missing members.
osmium extract -s smart -b "$BBOX" data/lk.osm.pbf -o data/core.osm.pbf --overwrite
osmium export data/core.osm.pbf -f geojsonseq -x print_record_separator=false \
  --add-unique-id=type_id -o data/core.geojsonseq --overwrite
# The wider city, for what lies beyond the tile grid.
osmium extract -s smart -b 79.805,6.882,79.898,6.975 data/lk.osm.pbf -o data/around.osm.pbf --overwrite
osmium export data/around.osm.pbf -f geojsonseq -x print_record_separator=false \
  --add-unique-id=type_id -o data/around.geojsonseq --overwrite

for type in building building_part segment water land_use; do
  out="data/overture_$type.parquet"
  [ -f "$out" ] || uv run --project pipeline overturemaps download --bbox="$BBOX" -f geoparquet -t "$type" -o "$out"
done
