#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
angular_dir="$script_dir/angular"
webapp_dir="$script_dir/python/kestro_iot/webapp"
build_dir="$angular_dir/dist/angular"
logo_dir="$script_dir/logo"
angular_logo_dir="$angular_dir/src/assets/logo"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required to build the Angular site" >&2
  exit 1
fi

if [[ ! -f "$angular_dir/node_modules/@angular/cli/bin/ng.js" ]]; then
  echo "Angular dependencies are missing; restoring them with npm ci."
  npm --prefix "$angular_dir" ci
fi

for asset in kestro-logo-light-theme.svg kestro-logo-dark-theme.svg \
             kestro-favicon-light-theme.svg kestro-favicon-dark-theme.svg; do
  if [[ ! -f "$logo_dir/$asset" ]]; then
    echo "Required theme logo asset is missing: $logo_dir/$asset" >&2
    exit 1
  fi
  cp -- "$logo_dir/$asset" "$angular_logo_dir/$asset"
done

# The repo may be mounted noexec, so invoke Angular's CLI through Node directly.
node "$angular_dir/node_modules/@angular/cli/bin/ng.js" build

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
