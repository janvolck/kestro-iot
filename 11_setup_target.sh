#!/bin/bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
target_user=$(id -un)
target_home=$HOME
python_env="$target_home/.kestro/python"
package_source=${1:-$script_dir}

if [[ $# -gt 1 || ! -e "$package_source" ]]; then
  echo "Usage: $0 [package-directory-or-wheel]" >&2
  exit 2
fi

# DEV system preparation
policykit_candidate=$(apt-cache policy policykit-1 2>/dev/null |
  sed -n 's/^  Candidate: //p')
if [[ -n "$policykit_candidate" && "$policykit_candidate" != "(none)" ]]; then
  polkit_packages=(policykit-1)
else
  polkit_packages=(polkitd pkexec)
fi

sudo apt install -y i2c-tools vim libfreetype6-dev libjpeg-dev libopenjp2-7 libsdl1.2-dev \
                   python3-dev python3-pip python3-venv build-essential \
                   apt-transport-https ca-certificates curl gnupg lsb-release nfs-common \
                   git network-manager "${polkit_packages[@]}"

mask_unit() {
  local unit=$1
  local state
  state=$(sudo systemctl is-enabled "$unit" 2>/dev/null || true)
  if [[ "$state" != "masked" ]]; then
    sudo systemctl mask "$unit"
  fi
  sudo systemctl stop "$unit" 2>/dev/null || true
}

mask_unit systemd-networkd.socket
mask_unit systemd-networkd.service
sudo systemctl unmask NetworkManager
sudo systemctl enable NetworkManager --now

if ! command -v nmcli >/dev/null 2>&1; then
  echo "nmcli was not found after installing network-manager" >&2
  exit 1
fi

if sudo nmcli connection show dhcp >/dev/null 2>&1; then
  sudo nmcli connection modify dhcp connection.autoconnect yes ipv4.method auto
else
  sudo nmcli connection add type ethernet con-name dhcp ipv4.method auto || exit 1
fi


# Python environment
mkdir -p "$target_home/.kestro"

if [ ! -x "$python_env/bin/python" ]; then
  python3 -m venv "$python_env" || exit 1
fi

"$python_env/bin/python" -m pip install --upgrade pip || exit 1
"$python_env/bin/python" -m pip install --upgrade "$package_source" || exit 1
"$python_env/bin/python" -m pip install --force-reinstall --no-deps "$package_source" || exit 1

ensure_group() {
  local group=$1
  if ! getent group "$group" >/dev/null; then
    sudo addgroup "$group" || return 1
  fi
}

ensure_user_group() {
  local group=$1
  local groups
  groups=$(id -nG "$target_user") || return 1
  case " $groups " in
    *" $group "*) ;;
    *) sudo usermod -a -G "$group" "$target_user" || return 1 ;;
  esac
}

for group in gpio i2c kestro; do
  ensure_group "$group" || exit 1
done

for group in gpio i2c kestro; do
  ensure_user_group "$group" || exit 1
done

sudo install -D -m 0644 "$script_dir/udev/kestro.rules" \
  /etc/udev/rules.d/99-kestro.rules || exit 1
sudo udevadm control --reload-rules || exit 1
for subsystem in meson-gpiomem gpio spidev i2c-dev; do
  sudo udevadm trigger --subsystem-match="$subsystem" || exit 1
done
sudo udevadm settle || exit 1

sudo install -d -o "$target_user" -g "$(id -gn "$target_user")" -m 0750 /etc/kestro
if [[ -f /etc/kestro/kestro.ini ]]; then
  sudo chown "$target_user:$(id -gn "$target_user")" /etc/kestro/kestro.ini
  sudo chmod u+rw /etc/kestro/kestro.ini
fi

"$script_dir/12_install_systemd_unit.sh"
