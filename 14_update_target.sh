#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
target_mount="${HOME%/}/host"
usage="Usage:
  $0 user@target-host   Build, install, and apply target setup as needed over SSH.
  $0                    On the target, build and update from the repo at \$HOME/host."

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
    echo "The frontend build did not produce the required application assets." >&2
    exit 1
  fi
}

if [[ $# -eq 0 ]]; then
  if [[ ! -d "$target_mount" ]] || ! mountpoint -q "$target_mount"; then
    echo "$usage" >&2
    exit 2
  fi

  if (( EUID == 0 )); then
    echo "Run this installer as the target login user, without sudo." >&2
    exit 1
  fi

  target_mount=$(cd -- "$target_mount" && pwd -P)
  if [[ "$script_dir" != "$target_mount" ]]; then
    echo "On the target, run this script from the repository mounted at \$HOME/host." >&2
    exit 1
  fi

  "$script_dir/02_build.sh"
  check_frontend_build "$script_dir"
  "$script_dir/11_setup_target.sh"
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

  python3_command=$(command -v python3 || true)
  build_python=""
  if [[ -n "$python3_command" ]] &&
      "$python3_command" -m pip --version >/dev/null 2>&1; then
    build_python=$python3_command
  fi

  if [[ -z "$build_python" ]]; then
    for candidate in /usr/bin/python3 /usr/local/bin/python3; do
      if [[ -x "$candidate" ]] && "$candidate" -m pip --version >/dev/null 2>&1; then
        build_python=$candidate
        break
      fi
    done
  fi

  if [[ -z "$build_python" && -n "$python3_command" ]] &&
      "$python3_command" -m ensurepip --upgrade >/dev/null 2>&1 &&
      "$python3_command" -m pip --version >/dev/null 2>&1; then
    build_python=$python3_command
  fi

  if [[ -z "$build_python" ]]; then
    echo "Could not find a Python interpreter with pip to build the package wheel." >&2
    exit 1
  fi

  "$build_python" -m pip wheel --no-deps \
    --wheel-dir "$temp_dir" "$script_dir"

  wheels=("$temp_dir"/*.whl)
  if [[ ${#wheels[@]} -ne 1 ]]; then
    echo "Expected exactly one Kestro IoT wheel in $temp_dir." >&2
    exit 1
  fi

  wheel_name=$(basename -- "${wheels[0]}")
  if [[ "$wheel_name" == *[!a-zA-Z0-9._-]* || "$wheel_name" != *.whl ]]; then
    echo "Unexpected wheel filename: $wheel_name" >&2
    exit 1
  fi

  remote_dir=$(ssh -- "$target" 'mktemp -d /tmp/kestro-iot-update.XXXXXX')
  if [[ ! "$remote_dir" =~ ^/tmp/kestro-iot-update\.[a-zA-Z0-9]+$ ]]; then
    echo "Could not create a safe temporary directory on the target." >&2
    exit 1
  fi

  ssh -- "$target" "mkdir -- '$remote_dir/udev'"
  scp -- "${wheels[0]}" "$target:$remote_dir/$wheel_name"
  scp -- "$script_dir/11_setup_target.sh" "$script_dir/12_install_systemd_unit.sh" \
    "$target:$remote_dir/"
  scp -- "$script_dir/udev/kestro.rules" "$target:$remote_dir/udev/"
  ssh -tt -- "$target" "set -eu
remote_dir='$remote_dir'
trap 'rm -f -- \"\$remote_dir/$wheel_name\" \"\$remote_dir/11_setup_target.sh\" \"\$remote_dir/12_install_systemd_unit.sh\" \"\$remote_dir/udev/kestro.rules\"; rmdir -- \"\$remote_dir/udev\"; rmdir -- \"\$remote_dir\"' EXIT
bash \"\$remote_dir/11_setup_target.sh\" \"\$remote_dir/$wheel_name\"
"
fi

echo "Target application update completed. Refresh the Kestro IoT dashboard."
