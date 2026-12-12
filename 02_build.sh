#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
angular_dir="$script_dir/angular"
webapp_dir="$script_dir/python/kestro_iot/webapp"
build_dir="$angular_dir/dist/angular"
build_state_dir="$script_dir/build"
build_number_file="$build_state_dir/build-number.txt"
logo_dir="$script_dir/logo"
angular_logo_dir="$angular_dir/src/assets/logo"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required to build the Angular site" >&2
  exit 1
fi

case "$(node -p '`${process.platform}:${process.arch}`')" in
  linux:x64)
    esbuild_package="@esbuild/linux-x64"
    esbuild_legacy_package="esbuild-linux-64"
    ;;
  linux:arm64)
    esbuild_package="@esbuild/linux-arm64"
    esbuild_legacy_package="esbuild-linux-arm64"
    ;;
  *)
    esbuild_package=""
    esbuild_legacy_package=""
    ;;
esac

esbuild_binary=""
if [[ -n "$esbuild_package" ]]; then
  if [[ -f "$angular_dir/node_modules/$esbuild_package/bin/esbuild" ]]; then
    esbuild_binary="$angular_dir/node_modules/$esbuild_package/bin/esbuild"
  elif [[ -n "$esbuild_legacy_package" && -f "$angular_dir/node_modules/$esbuild_legacy_package/bin/esbuild" ]]; then
    esbuild_binary="$angular_dir/node_modules/$esbuild_legacy_package/bin/esbuild"
  fi
fi

if [[ ! -f "$angular_dir/node_modules/@angular/cli/bin/ng.js" ]] ||
    [[ -n "$esbuild_package" && -z "$esbuild_binary" ]]; then
  echo "Angular dependencies are missing or for another platform; restoring them with npm ci."
  npm --prefix "$angular_dir" ci --include=optional --ignore-scripts
fi

for asset in kestro-logo-light-theme.svg kestro-logo-dark-theme.svg \
             kestro-favicon-light-theme.svg kestro-favicon-dark-theme.svg; do
  if [[ ! -f "$logo_dir/$asset" ]]; then
    echo "Required theme logo asset is missing: $logo_dir/$asset" >&2
    exit 1
  fi
  cp -- "$logo_dir/$asset" "$angular_logo_dir/$asset"
done

build_temp_dir=$(mktemp -d)
trap 'rm -rf -- "$build_temp_dir"' EXIT
if [[ -n "$esbuild_package" ]]; then
  if [[ ! -f "$esbuild_binary" ]]; then
    echo "The platform-specific Angular build binary is missing: $angular_dir/node_modules/$esbuild_package/bin/esbuild" >&2
    exit 1
  fi
  cp -- "$esbuild_binary" "$build_temp_dir/esbuild"
  chmod +x "$build_temp_dir/esbuild"
  export ESBUILD_BINARY_PATH="$build_temp_dir/esbuild"
fi

# The repo may be mounted noexec, so invoke Angular's CLI through Node directly.
node "$angular_dir/node_modules/@angular/cli/bin/ng.js" build

if [[ ! -f "$build_dir/index.html" ]]; then
  echo "Angular build did not produce $build_dir/index.html" >&2
  exit 1
fi

previous_build_number=0
if [[ -f "$build_number_file" ]]; then
  read -r previous_build_number < "$build_number_file"
  if [[ ! "$previous_build_number" =~ ^[0-9]+$ ]]; then
    echo "The build number file is not a non-negative integer: $build_number_file" >&2
    exit 1
  fi
  previous_build_number=$((10#$previous_build_number))
fi
build_number=$((previous_build_number + 1))
mkdir -p "$build_state_dir"
printf '%s\n' "$build_number" > "$build_number_file"
printf '%s\n' "$build_number" > "$build_dir/build-number.txt"

mkdir -p "$webapp_dir/templates" "$webapp_dir/static"
cp -- "$build_dir/index.html" "$webapp_dir/templates/index.html"
for asset in "$build_dir"/*; do
  [[ -e "$asset" ]] || continue
  [[ ${asset##*/} == index.html ]] && continue
  cp -a -- "$asset" "$webapp_dir/static/"
done

echo "Angular frontend built and copied into the Python web application."
