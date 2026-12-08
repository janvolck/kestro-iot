import uuid
import logging
from configparser import ConfigParser
from typing import Any, Dict, List, Optional, Tuple

import sdbus
from sdbus_async.networkmanager import (
    ActiveConnection,
    IPv4Config,
    NetworkDeviceGeneric,
    NetworkManager,
    NetworkManagerBaseError,
    NetworkConnectionSettings,
    NetworkManagerSettings,
)


NetworkManagerAddressData = List[Dict[str, Tuple[str, Any]]]


class NetworkService:

    def __init__(self):
        self.__log = logging.getLogger(__name__)
        self.__log.debug("NetworkService instance created")

        self._dbus = sdbus.sd_bus_open_system()
        self._address = None
        self._addresses: List[Dict[str, Any]] = []
        self._ifaces: dict[str, str] = {}
        self._iface_names: dict[str, str] = {}

    def __del__(self):
        if self._dbus:
            self._dbus.close()

        self.__log.debug("NetworkService instance destroyed")

    def load_config(self, config: ConfigParser):
        interfaces = []
        if config.has_option("network", "interfaces"):
            interface_ids = config.get("network", "interfaces")
            for interface_id in interface_ids.split():
                iface = None
                name = None

                if config.has_option(interface_id, "interface"):
                    iface = config.get(interface_id, "interface")
                    name = iface

                if config.has_option(interface_id, "name"):
                    name = config.get(interface_id, "name")

                if iface:
                    interfaces.append({
                        "id": interface_id,
                        "interface": iface,
                        "name": name or iface,
                    })
        self.set_monitored_interfaces(interfaces)

    def set_monitored_interfaces(self, interfaces: List[Dict[str, str]]) -> None:
        self._ifaces = {
            entry["id"]: entry["interface"]
            for entry in interfaces
            if entry.get("interface")
        }
        self._iface_names = {
            entry["id"]: entry["name"]
            for entry in interfaces
            if entry.get("interface") and entry.get("name")
        }

    def monitored_interface(self, interface_name: str) -> Optional[Dict[str, str]]:
        for monitor_id, monitored_interface in self._ifaces.items():
            if monitored_interface == interface_name:
                return {
                    "id": monitor_id,
                    "name": self._iface_names.get(monitor_id, monitored_interface),
                }
        return None

    @staticmethod
    def _plain_value(value: Any) -> Any:
        if isinstance(value, tuple) and len(value) == 2 and isinstance(value[0], str):
            value = value[1]

        if isinstance(value, bytes):
            return value.decode("utf-8", errors="replace")
        if isinstance(value, (list, tuple)):
            return [NetworkService._plain_value(item) for item in value]
        if isinstance(value, dict):
            return {key: NetworkService._plain_value(item) for key, item in value.items()}
        return value

    def _connection_details(self, path: str, raw: Dict[str, Any]) -> Dict[str, Any]:
        connection_data = self._plain_value(raw.get("connection", {}))
        ipv4_data = self._plain_value(raw.get("ipv4", {}))
        wireless_data = self._plain_value(raw.get("802-11-wireless", {}))
        address_data = ipv4_data.get("address-data", [])
        ipv4_address = ""
        ipv4_prefix = ""
        if address_data and isinstance(address_data[0], dict):
            ipv4_address = str(address_data[0].get("address", ""))
            prefix = address_data[0].get("prefix")
            ipv4_prefix = "" if prefix is None else str(prefix)

        shared_dhcp_range = ipv4_data.get("shared-dhcp-range", "")
        range_start = ""
        range_end = ""
        if isinstance(shared_dhcp_range, str) and "," in shared_dhcp_range:
            range_start, range_end = shared_dhcp_range.split(",", 1)

        return {
            "path": path,
            "active": False,
            "ip_addresses": [],
            "id": connection_data.get("id", ""),
            "uuid": connection_data.get("uuid", ""),
            "type": connection_data.get("type", ""),
            "interface_name": connection_data.get("interface-name", ""),
            "autoconnect": connection_data.get("autoconnect", True),
            "ssid": wireless_data.get("ssid", ""),
            "ipv4_method": ipv4_data.get("method", "auto"),
            "ipv4_address": ipv4_address,
            "ipv4_prefix": ipv4_prefix,
            "ipv4_gateway": ipv4_data.get("gateway", ""),
            "shared_dhcp_range_start": range_start,
            "shared_dhcp_range_end": range_end,
        }

    def addresses(self) -> List[Dict[str, Any]]:
        return self._addresses

    @staticmethod
    def _variant(signature: str, value: Any) -> Tuple[str, Any]:
        if signature == "b":
            value = bool(value)
        elif signature in ("i", "u", "n", "q", "x", "t"):
            value = int(value)
        elif signature == "s" and not isinstance(value, str):
            value = str(value)
        return (signature, value)

    async def _active_connection_ip_addresses(
        self,
        active: ActiveConnection,
        dbus: Any,
    ) -> List[str]:
        addresses: List[str] = []
        config_path = await active.ip4_config
        if config_path == "/":
            return addresses

        config = IPv4Config(config_path, dbus)
        for entry in await config.address_data:
            address = self._plain_value(entry.get("address", ""))
            if address and address not in addresses:
                addresses.append(address)
        return addresses

    async def connections(self) -> List[Dict[str, Any]]:
        self.__log.debug("Reading NetworkManager connections")
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            network_manager = NetworkManager(dbus)
            active_paths = await network_manager.active_connections
            active_connection_addresses: Dict[str, List[str]] = {}
            for active_path in active_paths:
                active = ActiveConnection(active_path, dbus)
                connection_path = await active.connection
                addresses = await self._active_connection_ip_addresses(active, dbus)
                active_addresses = active_connection_addresses.setdefault(
                    connection_path,
                    [],
                )
                active_addresses.extend(
                    address for address in addresses if address not in active_addresses
                )

            connections = []
            for path in await settings.connections:
                connection = NetworkConnectionSettings(path, dbus)
                raw = await connection.get_settings()
                details = self._connection_details(path, raw)
                details["active"] = path in active_connection_addresses
                details["ip_addresses"] = active_connection_addresses.get(path, [])
                connections.append(details)
            return connections
        finally:
            dbus.close()

    async def connection(self, uuid: str) -> Dict[str, Any]:
        self.__log.debug("Reading NetworkManager connection %s", uuid)
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            path = await settings.get_connection_by_uuid(uuid)
            connection = NetworkConnectionSettings(path, dbus)
            raw = await connection.get_settings()
            plain = self._plain_value(raw)
            plain["path"] = path
            return plain
        finally:
            dbus.close()

    async def update_connection(self, uuid: str, changes: Dict[str, Any]) -> Dict[str, Any]:
        self.__log.debug(
            "Updating NetworkManager connection %s fields %s",
            uuid,
            sorted(changes),
        )
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            path = await settings.get_connection_by_uuid(uuid)
            connection = NetworkConnectionSettings(path, dbus)
            raw = await connection.get_settings()

            connection_data = raw.setdefault("connection", {})
            profile_type = self._plain_value(connection_data.get("type", ("s", "")))
            if "802-11-wireless-security" in raw:
                secrets = await connection.get_secrets("802-11-wireless-security")
                for setting_name, values in secrets.items():
                    raw.setdefault(setting_name, {}).update(values)
            if "id" in changes:
                connection_data["id"] = ("s", str(changes["id"]))
            if "interface_name" in changes:
                connection_data["interface-name"] = ("s", str(changes["interface_name"]))
            if "autoconnect" in changes:
                connection_data["autoconnect"] = ("b", bool(changes["autoconnect"]))

            if "ssid" in changes or "password" in changes:
                if profile_type != "802-11-wireless":
                    raise ValueError("SSID and password can only be changed on Wi-Fi connections")
                if "ssid" in changes:
                    ssid = str(changes["ssid"])
                    if not ssid:
                        raise ValueError("Wi-Fi SSID is required")
                    raw.setdefault("802-11-wireless", {})["ssid"] = ("ay", ssid.encode("utf-8"))
                password = str(changes.get("password", ""))
                if password:
                    security = raw.setdefault("802-11-wireless-security", {})
                    key_mgmt = self._plain_value(security.get("key-mgmt", ""))
                    if key_mgmt not in ("", "wpa-psk"):
                        raise ValueError(
                            "Password updates are only supported for WPA-PSK Wi-Fi profiles"
                        )
                    connection_data["security"] = ("s", "802-11-wireless-security")
                    security["key-mgmt"] = ("s", "wpa-psk")
                    security["psk"] = ("s", password)

            ipv4_data = raw.setdefault("ipv4", {})
            if "ipv4_method" in changes:
                ipv4_data["method"] = ("s", str(changes["ipv4_method"]))
            ipv4_method = self._plain_value(
                ipv4_data.get("method", ("s", "auto"))
            )
            if "ipv4_address" in changes or "ipv4_prefix" in changes:
                address = str(changes.get("ipv4_address", ""))
                prefix = changes.get("ipv4_prefix")
                if address and prefix is not None:
                    ipv4_data["address-data"] = (
                        "aa{sv}",
                        [{
                            "address": ("s", address),
                            "prefix": ("u", int(prefix)),
                        }],
                    )
                    ipv4_data.pop("addresses", None)
                else:
                    ipv4_data.pop("address-data", None)
                    ipv4_data.pop("addresses", None)
            if "ipv4_gateway" in changes:
                gateway = str(changes["ipv4_gateway"])
                if gateway:
                    ipv4_data["gateway"] = ("s", gateway)
                else:
                    ipv4_data.pop("gateway", None)
            if "shared_dhcp_range_start" in changes or "shared_dhcp_range_end" in changes:
                range_start = str(changes.get("shared_dhcp_range_start", ""))
                range_end = str(changes.get("shared_dhcp_range_end", ""))
                if range_start and range_end and ipv4_method == "shared":
                    ipv4_data["shared-dhcp-range"] = (
                        "s",
                        f"{range_start},{range_end}",
                    )
                else:
                    ipv4_data.pop("shared-dhcp-range", None)
            if ipv4_method != "shared":
                ipv4_data.pop("shared-dhcp-range", None)
            if ipv4_method not in ("manual", "shared"):
                ipv4_data.pop("address-data", None)
                ipv4_data.pop("addresses", None)
                ipv4_data.pop("gateway", None)

            await connection.update(raw)
            self.__log.info("Updated NetworkManager connection %s", uuid)
            raw = await connection.get_settings()
            return self._connection_details(path, raw)
        finally:
            dbus.close()

    async def delete_connection(self, uuid: str) -> None:
        self.__log.debug("Deleting NetworkManager connection %s", uuid)
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            path = await settings.get_connection_by_uuid(uuid)
            connection = NetworkConnectionSettings(path, dbus)
            await connection.delete()
            self.__log.info("Deleted NetworkManager connection %s", uuid)
        finally:
            dbus.close()

    async def activate_connection(self, uuid: str) -> str:
        self.__log.debug("Activating NetworkManager connection %s", uuid)
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            path = await settings.get_connection_by_uuid(uuid)
            network_manager = NetworkManager(dbus)
            active_path = await network_manager.activate_connection(path)
            self.__log.info("Activated NetworkManager connection %s", uuid)
            return active_path
        finally:
            dbus.close()

    async def create_connection(
        self,
        connection_type: str,
        connection_name: str,
        interface_name: str,
        autoconnect: bool,
        ssid: str = "",
        password: str = "",
        ipv4_method: str = "auto",
        ipv4_address: str = "",
        ipv4_prefix: Optional[int] = None,
        ipv4_gateway: str = "",
        shared_dhcp_range_start: str = "",
        shared_dhcp_range_end: str = "",
    ) -> Dict[str, Any]:
        if connection_type not in ("wifi", "ethernet"):
            raise ValueError("Connection type must be Wi-Fi or Ethernet")
        if connection_type == "wifi" and not ssid:
            raise ValueError("Wi-Fi SSID is required")

        self.__log.debug("Creating NetworkManager %s connection", connection_type)
        profile_uuid = str(uuid.uuid4())
        network_type = "802-11-wireless" if connection_type == "wifi" else "802-3-ethernet"
        name = connection_name or ssid or "Wired connection"
        connection_settings: Dict[str, Tuple[str, Any]] = {
            "id": ("s", name),
            "uuid": ("s", profile_uuid),
            "type": ("s", network_type),
            "autoconnect": ("b", autoconnect),
        }
        if interface_name:
            connection_settings["interface-name"] = ("s", interface_name)

        profile: Dict[str, Dict[str, Tuple[str, Any]]] = {
            "connection": connection_settings,
            "ipv4": {"method": ("s", ipv4_method)},
            "ipv6": {"method": ("s", "auto")},
        }
        if ipv4_address and ipv4_prefix is not None:
            profile["ipv4"]["address-data"] = (
                "aa{sv}",
                [{
                    "address": ("s", ipv4_address),
                    "prefix": ("u", ipv4_prefix),
                }],
            )
        if ipv4_gateway:
            profile["ipv4"]["gateway"] = ("s", ipv4_gateway)
        if shared_dhcp_range_start and shared_dhcp_range_end:
            profile["ipv4"]["shared-dhcp-range"] = (
                "s",
                f"{shared_dhcp_range_start},{shared_dhcp_range_end}",
            )
        if connection_type == "wifi":
            profile["802-11-wireless"] = {
                "ssid": ("ay", ssid.encode("utf-8")),
                "mode": ("s", "infrastructure"),
            }
            if password:
                connection_settings["security"] = ("s", "802-11-wireless-security")
                profile["802-11-wireless-security"] = {
                    "key-mgmt": ("s", "wpa-psk"),
                    "psk": ("s", password),
                }
        else:
            profile["802-3-ethernet"] = {}

        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            path = await settings.add_connection(profile)
            self.__log.info("Created NetworkManager connection %s", profile_uuid)
            return self._connection_details(path, profile)
        finally:
            dbus.close()

    async def refresh(self):
        self.__log.debug("Refreshing configured network interfaces")
        previous_addresses = self._addresses
        address = None
        addresses = []

        for key, iface in self._ifaces.items():
            try:
                nm = NetworkManager(self._dbus)
                device_path = await nm.get_device_by_ip_iface(iface)
                if device_path:
                    generic_device = NetworkDeviceGeneric(device_path, self._dbus)
                    device_ip4_conf_path: str = await generic_device.ip4_config
                    if device_ip4_conf_path == "/":
                        continue
                    if not generic_device.managed:
                        continue

                    ip4_conf = IPv4Config(device_ip4_conf_path, self._dbus)
                    address_data: NetworkManagerAddressData = (
                        await ip4_conf.address_data
                    )
                    for inetaddr in address_data:
                        iface_address = inetaddr["address"][1]
                        self.__log.debug(
                            f"Network address {iface_address} on iface {iface}"
                        )

                        iface_name = iface
                        if key in self._iface_names:
                            iface_name = self._iface_names[key]

                        address_info = {
                            "id": key,
                            "interface": iface,
                            "name": iface_name,
                            "address": iface_address,
                        }
                        addresses.append(address_info)

                        if not address:
                            address = iface_address

            except NetworkManagerBaseError as e:
                self.__log.warning(
                    "Failed to get interface %s: %s",
                    iface,
                    e,
                    exc_info=True,
                )
            except Exception as e:
                self.__log.warning(
                    "Failed to get interface %s: %s",
                    iface,
                    e,
                    exc_info=True,
                )

        if address is None:
            address = "No Connection"

        self._address = address
        self._addresses = addresses
        if addresses != previous_addresses:
            self.__log.info("Network address state changed: %r", addresses)
