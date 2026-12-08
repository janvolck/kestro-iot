#!/bin/bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
target_user=$(id -un)
target_home=$HOME
python_env="$target_home/.kestro/python"
# Bump when privileged system dependencies or setup steps change.
system_setup_version=2
# Existing deployments without a marker already have the original setup.
legacy_system_setup_version=1
system_setup_version_file="$target_home/.kestro/system-setup-version"
package_source=${1:-$script_dir}

if [[ $# -gt 1 || ! -e "$package_source" ]]; then
  echo "Usage: $0 [package-directory-or-wheel]" >&2
  exit 2
fi

install_python_package() {
  "$python_env/bin/python" -m pip install --upgrade "$package_source" || exit 1
  "$python_env/bin/python" -m pip install --force-reinstall --no-deps "$package_source" || exit 1
}

system_setup_is_current() {
  local installed_version

  [[ -x "$python_env/bin/python" && -f /etc/systemd/system/kestro-iot.service ]] || return 1
  grep -Fqx "User=$target_user" /etc/systemd/system/kestro-iot.service || return 1
  grep -Fqx "Restart=always" /etc/systemd/system/kestro-iot.service || return 1

  if [[ -f "$system_setup_version_file" ]]; then
    installed_version=$(<"$system_setup_version_file")
    [[ "$installed_version" == "$system_setup_version" ]] || return 1
  else
    [[ "$legacy_system_setup_version" == "$system_setup_version" ]] || return 1
    # Adopt existing installations without prompting for an initial marker.
    mkdir -p "$target_home/.kestro"
    printf '%s\n' "$system_setup_version" > "$system_setup_version_file" || return 1
  fi

  return 0
}

service_can_be_restarted_as_user() {
  local restart_policy
  local service_pid
  local process_uid

  systemctl is-active --quiet kestro-iot.service || return 1
  service_pid=$(systemctl show --property=MainPID --value kestro-iot.service) || return 1
  [[ "$service_pid" =~ ^[0-9]+$ ]] && (( service_pid > 1 )) || return 1
  process_uid=$(ps -o uid= -p "$service_pid" | tr -d '[:space:]') || return 1
  [[ "$process_uid" == "$EUID" ]] || return 1
  restart_policy=$(systemctl show --property=Restart --value kestro-iot.service) || return 1
  [[ "$restart_policy" == "always" ]]
}

restart_service_as_user() {
  local previous_pid
  local current_pid
  local process_uid
  local attempt

  previous_pid=$(systemctl show --property=MainPID --value kestro-iot.service)
  if [[ ! "$previous_pid" =~ ^[0-9]+$ ]] || (( previous_pid <= 1 )); then
    echo "Could not read the running Kestro service process; rerun setup with sudo." >&2
    exit 1
  fi

  process_uid=$(ps -o uid= -p "$previous_pid" | tr -d '[:space:]')
  if [[ "$process_uid" != "$EUID" ]]; then
    echo "The Kestro service is not owned by this user; rerun setup with sudo." >&2
    exit 1
  fi

  current_pid=$(systemctl show --property=MainPID --value kestro-iot.service)
  if [[ "$current_pid" != "$previous_pid" ]] || ! kill -0 "$previous_pid" 2>/dev/null; then
    echo "The Kestro service changed while updating; rerun the update." >&2
    exit 1
  fi

  # A direct signal triggers Restart=always; systemctl stop would suppress it.
  if ! kill -TERM "$previous_pid"; then
    echo "Could not signal the Kestro service process; rerun setup with sudo." >&2
    exit 1
  fi

  for ((attempt = 0; attempt < 30; attempt++)); do
    current_pid=$(systemctl show --property=MainPID --value kestro-iot.service)
    if [[ "$current_pid" =~ ^[0-9]+$ ]] &&
        (( current_pid > 1 )) &&
        [[ "$current_pid" != "$previous_pid" ]] &&
        kill -0 "$current_pid" 2>/dev/null &&
        systemctl is-active --quiet kestro-iot.service; then
      return
    fi
    sleep 1
  done

  echo "Kestro did not restart after the update; check the service logs." >&2
  exit 1
}

if system_setup_is_current; then
  if ! service_can_be_restarted_as_user; then
    echo "The existing service cannot be safely restarted as this user; no sudo was attempted." >&2
    exit 1
  fi

  install_python_package
  restart_service_as_user
  echo "Kestro IoT updated; systemd restarted the application without sudo."
  exit 0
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

# Python environment
mkdir -p "$target_home/.kestro"

if [ ! -x "$python_env/bin/python" ]; then
  python3 -m venv "$python_env" || exit 1
fi

"$python_env/bin/python" -m pip install --upgrade pip || exit 1
install_python_package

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
printf '%s\n' "$system_setup_version" > "$system_setup_version_file"
