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

if ! command -v nmcli >/dev/null 2>&1; then
  echo "nmcli was not found after installing network-manager" >&2
  exit 1
fi

if ! sudo nmcli connection show dhcp >/dev/null 2>&1; then
  sudo nmcli connection add type ethernet con-name dhcp ipv4.method auto || exit 1
fi


# Python environment
if [ ! -e "$target_home/.kestro" ]; then
  mkdir -p "$target_home/.kestro"
fi

if [ ! -x "$python_env/bin/python" ]; then
  python3 -m venv "$python_env" || exit 1
fi

"$python_env/bin/python" -m pip install --upgrade pip || exit 1
"$python_env/bin/python" -m pip install "$script_dir" || exit 1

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

for group in gpio kestro; do
  ensure_group "$group" || exit 1
done

for group in gpio i2c kestro; do
  ensure_user_group "$group" || exit 1
done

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

if ! sudo systemctl is-enabled --quiet kestro-iot.service; then
  sudo systemctl enable kestro-iot.service || exit 1
fi

if ! sudo systemctl is-active --quiet kestro-iot.service; then
  sudo systemctl start kestro-iot.service || exit 1
fi

echo "Installed, enabled, and started kestro-iot.service."
