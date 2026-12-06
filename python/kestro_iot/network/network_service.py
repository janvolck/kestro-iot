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
import logging

from typing import Any, Dict, List, Tuple
from configparser import ConfigParser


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
        if config.has_option("network", "interfaces"):
            interfaces = config.get("network", "interfaces")
            for interface in interfaces.split(" "):
                iface = None
                name = None

                if config.has_option(interface, "interface"):
                    iface = config.get(interface, "interface")
                    name = config.get(interface, "interface")

                if config.has_option(interface, "name"):
                    name = config.get(interface, "name")

                if iface:
                    self._ifaces[interface] = iface

                if name:
                    self._iface_names[interface] = name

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

    async def connections(self) -> List[Dict[str, Any]]:
        self.__log.debug("Reading NetworkManager connections")
        dbus = sdbus.sd_bus_open_system()
        try:
            settings = NetworkManagerSettings(dbus)
            network_manager = NetworkManager(dbus)
            active_paths = await network_manager.active_connections
            active_connection_paths = set()
            for active_path in active_paths:
                active = ActiveConnection(active_path, dbus)
                active_connection_paths.add(await active.connection)

            connections = []
            for path in await settings.connections:
                connection = NetworkConnectionSettings(path, dbus)
                raw = await connection.get_settings()
                connection_data = raw.get("connection", {})
                ipv4_data = raw.get("ipv4", {})
                connections.append({
                    "path": path,
                    "active": path in active_connection_paths,
                    "id": self._plain_value(connection_data.get("id", ("s", ""))),
                    "uuid": self._plain_value(connection_data.get("uuid", ("s", ""))),
                    "type": self._plain_value(connection_data.get("type", ("s", ""))),
                    "interface_name": self._plain_value(connection_data.get("interface-name", ("s", ""))),
                    "autoconnect": self._plain_value(connection_data.get("autoconnect", ("b", True))),
                    "ipv4_method": self._plain_value(ipv4_data.get("method", ("s", "auto"))),
                })
            return sorted(connections, key=lambda item: str(item["id"]).lower())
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

            if "id" in changes:
                raw.setdefault("connection", {})["id"] = ("s", str(changes["id"]))
            if "interface_name" in changes:
                raw.setdefault("connection", {})["interface-name"] = (
                    "s",
                    str(changes["interface_name"]),
                )
            if "autoconnect" in changes:
                raw.setdefault("connection", {})["autoconnect"] = (
                    "b",
                    bool(changes["autoconnect"]),
                )
            if "ipv4_method" in changes:
                raw.setdefault("ipv4", {})["method"] = (
                    "s",
                    str(changes["ipv4_method"]),
                )

            await connection.update(raw)
            self.__log.info("Updated NetworkManager connection %s", uuid)
            raw = await connection.get_settings()
            connection_data = raw.get("connection", {})
            ipv4_data = raw.get("ipv4", {})
            return {
                "path": path,
                "active": False,
                "id": self._plain_value(connection_data.get("id", ("s", ""))),
                "uuid": self._plain_value(connection_data.get("uuid", ("s", ""))),
                "type": self._plain_value(connection_data.get("type", ("s", ""))),
                "interface_name": self._plain_value(connection_data.get("interface-name", ("s", ""))),
                "autoconnect": self._plain_value(connection_data.get("autoconnect", ("b", True))),
                "ipv4_method": self._plain_value(ipv4_data.get("method", ("s", "auto"))),
            }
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
