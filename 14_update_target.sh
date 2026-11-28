#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
target_mount="${HOME%/}/host"
usage="Usage:
  $0 user@target-host   Build on this host and install on the target over SSH.
  $0                    On the target, run from the repository mounted at \$HOME/host."

if [[ ${1:-} == "--help" || ${1:-} == "-h" ]]; then
  echo "$usage"
  exit 0
fi

check_frontend_build() {
  local webapp_dir="$1/python/kestro_iot/webapp"
  if [[ ! -f "$webapp_dir/templates/index.html" ]] ||
      ! compgen -G "$webapp_dir/static/main.*.js" > /dev/null ||
      [[ ! -f "$webapp_dir/static/assets/logo/kestro-logo.svg" ]] ||
      [[ ! -f "$webapp_dir/static/assets/logo/kestro-favicon.svg" ]]; then
    echo "The frontend build or logo assets are missing." >&2
    echo "Run 02_build.sh on the development host first." >&2
    exit 1
  fi
}

if [[ $# -eq 0 ]]; then
  if [[ ! -d "$target_mount" ]] || ! mountpoint -q "$target_mount"; then
    echo "$usage" >&2
    exit 2
  fi

  target_mount=$(cd -- "$target_mount" && pwd -P)
  if [[ "$script_dir" != "$target_mount" ]]; then
    echo "On the target, run this script from the repository mounted at \$HOME/host." >&2
    exit 1
  fi

  check_frontend_build "$script_dir"
  python_env="$HOME/.kestro/python"
  if [[ ! -x "$python_env/bin/python" ]]; then
    echo "Kestro's Python environment was not found at $python_env." >&2
    exit 1
  fi

  "$python_env/bin/python" -m pip install --force-reinstall --no-deps "$script_dir"
else
  if [[ $# -ne 1 || "$1" == -* || "$1" == *" "* ]]; then
    echo "$usage" >&2
    exit 2
  fi

  target=$1
  if [[ ! -f "$script_dir/02_build.sh" || ! -f "$script_dir/pyproject.toml" ]]; then
    echo "Run this script from the Kestro IoT repository on the development host." >&2
    exit 1
  fi

  "$script_dir/02_build.sh"
  check_frontend_build "$script_dir"

  temp_dir=$(mktemp -d)
  trap 'rm -rf -- "$temp_dir"' EXIT
  python3 -m pip wheel --no-deps --no-build-isolation \
    --wheel-dir "$temp_dir" "$script_dir"

  wheels=("$temp_dir"/*.whl)
  if [[ ${#wheels[@]} -ne 1 ]]; then
    echo "Expected exactly one Kestro IoT wheel in $temp_dir." >&2
    exit 1
  fi

  remote_wheel="/tmp/kestro-iot-update-$$.whl"
  scp -- "${wheels[0]}" "$target:$remote_wheel"
  ssh -- "$target" "set -eu
wheel='$remote_wheel'
trap 'rm -f -- \"\$wheel\"' EXIT
\"\$HOME/.kestro/python/bin/python\" -m pip install --force-reinstall --no-deps \"\$wheel\"
"
fi

echo "Target updated. Press the restart button in the Kestro IoT dashboard to load the new version."
