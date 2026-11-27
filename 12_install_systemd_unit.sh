#!/bin/bash

service_user=$(id -un) || exit 1
service_home=$HOME

if [ -z "$service_user" ] || [ -z "$service_home" ] || [[ "$service_home" != /* ]]; then
  echo "Could not determine the service user and an absolute home directory" >&2
  exit 1
fi

service_temp=$(mktemp) || exit 1
trap 'rm -f "$service_temp"' EXIT

cat > "$service_temp" <<EOF
# Enabled and started by install_service.sh.

[Unit]
Description=Kestro IoT Services

[Service]
Type=simple
User=$service_user
Environment="KESTRO_CONFIG=/etc/kestro/kestro.ini"
ExecStart="$service_home/.kestro/python/bin/waitress-serve" --call kestro_iot:create_app
RestartSec=5s
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF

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
