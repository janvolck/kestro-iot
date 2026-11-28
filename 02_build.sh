#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
angular_dir="$script_dir/angular"
webapp_dir="$script_dir/python/kestro_iot/webapp"
build_dir="$angular_dir/dist/angular"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required to build the Angular site" >&2
  exit 1
fi

if [[ ! -x "$angular_dir/node_modules/.bin/ng" ]]; then
  echo "Angular dependencies are missing; run 'npm ci' in $angular_dir first" >&2
  exit 1
fi

npm --prefix "$angular_dir" run build

if [[ ! -f "$build_dir/index.html" ]]; then
  echo "Angular build did not produce $build_dir/index.html" >&2
  exit 1
fi

mkdir -p "$webapp_dir/templates" "$webapp_dir/static"
cp -- "$build_dir/index.html" "$webapp_dir/templates/index.html"
for asset in "$build_dir"/*; do
  [[ -e "$asset" ]] || continue
  [[ ${asset##*/} == index.html ]] && continue
  cp -a -- "$asset" "$webapp_dir/static/"
done

echo "Angular frontend built and copied into the Python web application."
