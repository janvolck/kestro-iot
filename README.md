Initial

## Updating a target

The dashboard offers Light, Dark, and Follow system themes. Your selection is
saved in this browser; Follow system tracks the device's color-scheme setting.

Run `./14_update_target.sh user@target-host` from the development host to build
the frontend and Python package, then install the package and apply the target
system setup over SSH. The target SSH user must be the same account that runs
`kestro-iot.service`; sudo access is needed for initial or incomplete system
setup.

Alternatively, run `./14_update_target.sh` on the target from the repository
mounted at `$HOME/host`. This builds the Angular frontend, installs the updated
Python package, applies system setup if needed, and restarts the service.
The target-side build requires Node.js/npm and the Angular dependencies in
`angular/node_modules`. Dependencies are restored from the lockfile when they
are missing or for a different CPU architecture; the native build binary is
staged outside the repository to support no-exec mounts. If Node.js/npm are
unavailable, run the SSH form from the development host instead.
Each successful `02_build.sh` run increments `build/build-number.txt`; the
dashboard shows the deployed build number next to the application version.

When the existing system setup is healthy, the update installs into the user's
home-directory Python environment and signals the running service process.
systemd then restarts the application without a sudo prompt.
System setup is versioned in `11_setup_target.sh`; increment
`system_setup_version` when adding or changing privileged system dependencies.
The installed version is recorded under `~/.kestro/`.

## Network connection administration

The dashboard always shows a read-only overview of saved NetworkManager
connections, marking each as active or available. Use the user icon to sign in
with the Linux account that runs `kestro-iot.service` and that account's sudo
password. After login, the account menu provides restart and logout actions,
and network configuration, application logs, and other administrative controls
are enabled. The service remains unprivileged; PolicyKit grants it the
NetworkManager system-connection modification and network-control actions.
Passwordless sudo is not accepted for dashboard login. An HTTP-only signed
session cookie keeps the dashboard login across page reloads and expires after
30 minutes.

In admin mode, use Add connection to create a Wi-Fi or Ethernet profile.
Wi-Fi profiles accept an SSID and an optional password (leave it blank for an
open network). New profiles can use automatic, manual, link-local, disabled, or
shared IPv4. Manual settings accept an IPv4 address, prefix length or subnet
mask, and optional gateway. Shared mode starts NetworkManager's DHCP service;
you can optionally configure the interface address/subnet and a custom DHCP
range within that subnet. Select a saved connection to edit its SSID, password,
IPv4 settings, interface, and autoconnect behavior; the editor expands within
that connection's row, and selecting it again collapses the editor. Add
connection places its editor in a new row at the bottom of the list. When
editing Wi-Fi, leave the password blank to keep the saved password unchanged.
Inactive connections can be activated in user or admin mode using the button
beside the interface name. The loopback (`lo`) connection is labeled read-only
and cannot be edited or deleted. Collapse or expand the Network connections
table from its heading.

In admin mode, the Monitored interfaces panel can add interface-bound Ethernet
or wireless connections to monitoring, rename them, or remove them. Monitors
are stored under `[network] interfaces` and their sections use IDs such as
`<hostname>.network.ethernet` or `<hostname>.network.wireless`. Monitored
interfaces are highlighted in the connections overview.

The HTTP dashboard is advertised as a `_http._tcp.local` mDNS service on
active, non-loopback interfaces. The systemd/Waitress service advertises port
8080; the development entrypoints advertise port 5000. The advertisement is
refreshed when active interface addresses change.

The login and Wi-Fi passwords are sent to the service. They are not encrypted
over HTTP, so use a trusted network or place the service behind HTTPS or a VPN.

## Peripheral configuration

GPIO, sensor, and display devices appear in separate full-width, collapsible
tables in both user and admin modes. Rows show whether a device is active or
disabled; expanding a row shows its live details. After signing in, the same
row also contains its editor, and the table heading provides an add-device
action. The editor supports board GPIO and MCP23017 channels, DHT22 / HC-SR04 /
INA260 sensors, and SSD1306 / HD44780 displays. Changes are saved to the active
INI file without rewriting unrelated sections or comments. They take effect
only after choosing Restart application from the account menu.

On the target, `11_setup_target.sh` creates `/etc/kestro` for the service user
and grants that user write access to an existing `/etc/kestro/kestro.ini`. If
the file does not exist, the configuration UI can create it. Peripheral
configuration routes are available only in the authenticated system-user
session.

If the dashboard reports a GPIO or I²C permission error, run
`./11_setup_target.sh` on the target from the repository. This installs the
GPIO and I²C udev rules, reloads them, and adds the service user to the required
groups. The setup script restarts `kestro-iot.service` so the new group
membership takes effect. The dashboard remains available while
peripheral hardware access is unavailable and displays this recovery guidance.

## Hardware overview and pinout

On Linux boards with a device-tree model, the System Overview displays the value
from `/proc/device-tree/model`. The header pinout dialog offers profiles for
ODROID-C4, ASUS Tinker Board / Tinker Board S (RK3288), the original 26-pin
Raspberry Pi 1 Model A/B, and the 40-pin Raspberry Pi 1 A+/B+ and Pi 2-5
headers. The ODROID-C4 profile uses its Linux GPIO line names; pins without a
mapping in that device-tree source are marked as unmapped. GPIO pins use 3.3V
logic and are not 5V tolerant. Verify the specific board documentation before
connecting hardware.

Configured peripheral driver names open a wiring reference mapping physical
package pin numbers or connector labels to signals and Kestro settings. The
dialog displays configured board-pin values and GPIO channel assignments. In
system mode, the Peripheral configuration panel also lists pinout references
for every supported driver, including unconfigured devices. DIP and standard
header diagrams mark pin 1 where numbering is standardized. Breakout-board
connector order and power requirements can vary; where there is no universal
pin 1, the diagram uses printed signal labels instead. Check the exact board's
silkscreen and documentation before wiring.

Configured peripheral pinout dialogs pair each peripheral pin with its mapped
SBC header pin and show the connection as a colored wire. Raspberry Pi and
ODROID-C4 aliases are mapped to header positions; when a profile's alias mapping
is not verified, no physical pin is guessed. VCC and ground are shown as
suggestions (3.3V for most modules; 5V for common HC-SR04 and HD44780 modules),
not saved wiring. Always verify the exact module's supply rating before use.
