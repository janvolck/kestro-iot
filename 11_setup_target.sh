#!/bin/bash

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
target_user=$(id -un)
target_home=$HOME
python_env="$target_home/.kestro/python"

# DEV system preparation
sudo apt install -y i2c-tools vim libfreetype6-dev libjpeg-dev libopenjp2-7 libsdl1.2-dev \
                   python3-dev python3-pip python3-venv build-essential \
                   apt-transport-https ca-certificates curl gnupg lsb-release nfs-common \
                   git network-manager

sudo systemctl mask systemd-networkd.socket --now
sudo systemctl mask systemd-networkd.service --now
sudo systemctl enable NetworkManager --now
sudo nmcli connection add type ethernet con-name dhcp ipv4.method auto


# Python environment
if [ ! -e "$target_home/.kestro" ]; then
  mkdir -p "$target_home/.kestro"
fi

if [ ! -x "$python_env/bin/python" ]; then
  python3 -m venv "$python_env" || exit 1
fi

"$python_env/bin/python" -m pip install --upgrade pip || exit 1
"$python_env/bin/python" -m pip install "$script_dir" || exit 1

sudo addgroup gpio
sudo addgroup kestro
sudo usermod -a -G gpio "$target_user"
sudo usermod -a -G i2c "$target_user"
sudo usermod -a -G kestro "$target_user"

service_temp=$(mktemp) || exit 1
trap 'rm -f "$service_temp"' EXIT

if ! "$python_env/bin/python" "$script_dir/systemd/render_service.py" \
    "$target_user" "$target_home" > "$service_temp"; then
  echo "Failed to render the systemd service template" >&2
  exit 1
fi

if ! sudo install -D -m 0644 "$service_temp" \
    /etc/systemd/system/kestro-iot.service; then
  echo "Failed to install the systemd service" >&2
  exit 1
fi

sudo systemctl daemon-reload || exit 1

echo "Installed kestro-iot.service. See its comments for the enable command."
