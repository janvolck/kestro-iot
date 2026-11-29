Initial

## Updating a target

The dashboard offers Light, Dark, and Follow system themes. Your selection is
saved in this browser; Follow system tracks the device's color-scheme setting.

Run `./14_update_target.sh user@target-host` from the development host to build
the frontend and Python package, then install the package and apply the target
system setup over SSH. The target SSH user must be the same account that runs
`kestro-iot.service` and must have sudo access. The service is restarted after
the update completes.

Alternatively, run `./14_update_target.sh` on the target from the repository
mounted at `$HOME/host`. This builds the Angular frontend, installs the updated
Python package, reapplies the target system setup, and restarts the service.
The target-side build requires Node.js/npm and the Angular dependencies in
`angular/node_modules`. Dependencies are restored from the lockfile when they
are missing or for a different CPU architecture; the native build binary is
staged outside the repository to support no-exec mounts. If Node.js/npm are
unavailable, run the SSH form from the development host instead.

## Network connection administration

The dashboard always shows a read-only overview of saved NetworkManager
connections, marking each as active or available. Use the user icon to sign in
with the Linux account that runs `kestro-iot.service` and that account's sudo
password. After login, the account menu provides restart and logout actions,
and network configuration, application logs, and other administrative controls
are enabled. The service remains unprivileged; PolicyKit grants it only the
NetworkManager system-connection modification action. Passwordless sudo is not
accepted for dashboard login. The signed login session expires after 30
minutes.

The login sends the system password to the service. It is not encrypted over
HTTP, so use a trusted network or place the service behind HTTPS or a VPN.