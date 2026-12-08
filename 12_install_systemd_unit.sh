#!/bin/bash
set -euo pipefail

service_user=$(id -un) || exit 1
service_home=$HOME

if [ -z "$service_user" ] || [ -z "$service_home" ] || [[ "$service_home" != /* ]]; then
  echo "Could not determine the service user and an absolute home directory" >&2
  exit 1
fi

service_temp=$(mktemp) || exit 1
policy_temp=$(mktemp) || exit 1
trap 'rm -f "$service_temp" "$policy_temp"' EXIT

if [[ ! "$service_user" =~ ^[a-zA-Z0-9_.-]+$ ]]; then
  echo "Service username contains unsupported characters" >&2
  exit 1
fi

cat > "$policy_temp" <<EOF
polkit.addRule(function(action, subject) {
    if (subject.user == "$service_user" &&
        (action.id == "org.freedesktop.NetworkManager.settings.modify.system" ||
         action.id == "org.freedesktop.NetworkManager.network-control")) {
        return polkit.Result.YES;
    }
});
EOF

if ! sudo install -D -m 0644 "$policy_temp" \
    /etc/polkit-1/rules.d/49-kestro-iot-networkmanager.rules; then
  echo "Failed to install the NetworkManager PolicyKit rule" >&2
  exit 1
fi

sudo rm -f /etc/kestro/kestro-network-admin.env

cat > "$service_temp" <<EOF
# Managed by 11_setup_target.sh.

[Unit]
Description=Kestro IoT Services

[Service]
Type=simple
User=$service_user
Environment="KESTRO_CONFIG=/etc/kestro/kestro.ini"
ExecStart="$service_home/.kestro/python/bin/waitress-serve" --call kestro_iot:create_app
RestartSec=5s
Restart=always

[Install]
WantedBy=multi-user.target
EOF

if ! sudo install -D -m 0644 "$service_temp" \
    /etc/systemd/system/kestro-iot.service; then
  echo "Failed to install the systemd service" >&2
  exit 1
fi

sudo systemctl daemon-reload || exit 1
sudo systemctl restart polkit.service || exit 1

sudo systemctl enable kestro-iot.service || exit 1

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

echo "System requirements applied and kestro-iot.service is active."
