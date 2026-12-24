#!/bin/bash
# Vehicles and people, from their sources in data/models to web/public/assets. Needs Blender 5 and `pnpm install`.
#   pipeline/models/build.sh [name...]
set -euo pipefail
cd "$(dirname "$0")/../.."
blender=${BLENDER:-blender}
pack="pnpm dlx @gltf-transform/cli@4.2.1"
all=(tuktuk hatch sedan police van ctb-bus scooter office casual polo sarong player officer saree frock kurta abaya motion)
[ $# -gt 0 ] && all=("$@")

node pipeline/models/fetch.mjs
[ -f data/models/decals/board.png ] || node pipeline/models/decals.mjs
mkdir -p data/models/built web/public/assets/{vehicles,people}
$pack --version >/dev/null

one() {
  local script=$1 folder=vehicles args=()
  case $1 in
    motion) node pipeline/models/motion.mjs | grep SHIP; return ;;
    ctb-bus) script=bus ;;
    tuktuk | hatch | sedan | police | van | scooter) ;;
    *) script=people folder=people args=(-- "$1") ;;
  esac
  "$blender" --factory-startup -b --python-exit-code 1 -P "pipeline/models/$script.py" ${args[@]+"${args[@]}"} | { grep -E '^SHIP|Error' || true; }
  $pack webp "data/models/built/$1.glb" "data/models/built/$1.webp.glb" --quality 85 >/dev/null 2>&1
  $pack meshopt "data/models/built/$1.webp.glb" "web/public/assets/$folder/$1.glb" --level high >/dev/null 2>&1
  rm "data/models/built/$1.webp.glb"
}
export -f one
export blender pack
printf '%s\n' "${all[@]}" | xargs -P 4 -I{} bash -euo pipefail -c 'one {}'
du -ch web/public/assets/{vehicles,people}/*.glb
