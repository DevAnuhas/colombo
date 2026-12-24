#!/usr/bin/env bash
# Full pipeline: raw data -> web/public/tiles
set -euo pipefail
cd "$(dirname "$0")/.."
./pipeline/fetch.sh
for step in 01_extract 02_streets 03_merge_buildings 04_heights 05_roads_water 06_street_life 07_outskirts; do
  uv run --project pipeline python "pipeline/$step.py"
done
node pipeline/08_tile.mjs
