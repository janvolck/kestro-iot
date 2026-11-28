#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)

if (( EUID == 0 )); then
  echo "Run this installer as the target login user, without sudo." >&2
  exit 1
fi

target_mount="${HOME%/}/host"
if [[ ! -d "$target_mount" ]]; then
  echo "Expected the mounted repository at $target_mount" >&2
  exit 1
fi

target_mount=$(cd -- "$target_mount" && pwd -P)
if [[ "$script_dir" != "$target_mount" ]] || ! mountpoint -q "$target_mount"; then
  echo "Run this installer from the repository mounted at $HOME/host." >&2
  exit 1
fi

webapp_dir="$script_dir/python/kestro_iot/webapp"
if [[ ! -f "$webapp_dir/templates/index.html" ]] ||
    ! compgen -G "$webapp_dir/static/main.*.js" > /dev/null; then
  echo "The Angular site has not been built. Run 02_build.sh on the development host first." >&2
  exit 1
fi

"$script_dir/11_setup_target.sh"

if ! sudo systemctl restart kestro-iot.service; then
  sudo journalctl -u kestro-iot.service --no-pager -n 40 || true
  echo "Failed to restart kestro-iot.service" >&2
  exit 1
fi

if ! sudo systemctl is-active --quiet kestro-iot.service; then
  sudo journalctl -u kestro-iot.service --no-pager -n 40 || true
  echo "kestro-iot.service is not active after restart" >&2
  exit 1
fi

echo "Kestro IoT is installed and kestro-iot.service is active."
