#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
target_mount="${HOME%/}/host"
target_port=""
usage="Usage:
  $0 [-p port] user@target-host   Build, install, and apply target setup as needed over SSH.
  $0                              On the target, build and update from the repo at \$HOME/host."

if [[ ${1:-} == "--help" || ${1:-} == "-h" ]]; then
  echo "$usage"
  exit 0
fi

while [[ $# -gt 0 ]]; do
  case $1 in
    -p|--port)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "$1 requires a port number." >&2
        exit 2
      fi
      target_port=$2
      shift 2
      ;;
    -p=*|--port=*)
      target_port=${1#*=}
      shift
      ;;
    *)
      break
      ;;
  esac
done

ssh_opts=(-p 22)
scp_opts=(-P 22)
if [[ -n "$target_port" ]]; then
  if [[ ! "$target_port" =~ ^[0-9]+$ ]] || (( target_port < 1 || target_port > 65535 )); then
    echo "Invalid port: $target_port" >&2
    exit 2
  fi
  ssh_opts=(-p "$target_port")
  scp_opts=(-P "$target_port")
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

  remote_dir=$(ssh "${ssh_opts[@]}" -- "$target" 'mktemp -d /tmp/kestro-iot-update.XXXXXX')
  if [[ ! "$remote_dir" =~ ^/tmp/kestro-iot-update\.[a-zA-Z0-9]+$ ]]; then
    echo "Could not create a safe temporary directory on the target." >&2
    exit 1
  fi

  ssh "${ssh_opts[@]}" -- "$target" "mkdir -- '$remote_dir/udev'"
  scp "${scp_opts[@]}" -- "${wheels[0]}" "$target:$remote_dir/$wheel_name"
  scp "${scp_opts[@]}" -- "$script_dir/11_setup_target.sh" "$script_dir/12_install_systemd_unit.sh" \
    "$target:$remote_dir/"
  scp "${scp_opts[@]}" -- "$script_dir/udev/kestro.rules" "$target:$remote_dir/udev/"
  ssh -tt "${ssh_opts[@]}" -- "$target" "set -eu
remote_dir='$remote_dir'
trap 'rm -f -- \"\$remote_dir/$wheel_name\" \"\$remote_dir/11_setup_target.sh\" \"\$remote_dir/12_install_systemd_unit.sh\" \"\$remote_dir/udev/kestro.rules\"; rmdir -- \"\$remote_dir/udev\"; rmdir -- \"\$remote_dir\"' EXIT
bash \"\$remote_dir/11_setup_target.sh\" \"\$remote_dir/$wheel_name\"
"
fi

echo "Target application update completed. Refresh the Kestro IoT dashboard."
