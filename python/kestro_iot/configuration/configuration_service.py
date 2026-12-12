import configparser
import logging
import os
import re
import socket
import stat
import tempfile
from pathlib import Path
from typing import Any, Optional, Union

from configupdater import ConfigUpdater


class ConfigurationValidationError(ValueError):
    pass


class ConfigurationFileError(Exception):
    pass


_CATEGORIES = ("gpio", "sensors", "displays")
_DEVICE_TYPES = {
    "gpio": {"board", "mcp23017"},
    "sensors": {"dht22", "hc-sr04", "ina260"},
    "displays": {"ssd1306", "hd44780"},
}
_SETTING_NAMES = {
    ("gpio", "board"): set(),
    ("gpio", "mcp23017"): {"address"},
    ("sensors", "dht22"): {"pin"},
    ("sensors", "hc-sr04"): {"trigger_pin", "echo_pin"},
    ("sensors", "ina260"): {"address"},
    ("displays", "ssd1306"): {
        "connection", "address", "width", "height", "brightness", "text_format",
        "pin_cs", "pin_dc", "pin_reset",
    },
    ("displays", "hd44780"): {
        "db0", "db1", "db2", "db3", "db4", "db5", "db6", "db7",
        "rs", "enable", "cols", "rows", "text_format",
    },
}
_PIN_OPTIONS = {"mode", "state", "value", "invert_value"}
_IDENTIFIER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
_PIN_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,31}$")
_BOARD_PIN = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")
_BOARD_PIN_NAME = re.compile(r"^d[0-9]+$")
_GPIO_PIN_SETTINGS = {"address"}
_NETWORK_INTERFACE_TYPES = {
    "802-3-ethernet": "ethernet",
    "802-11-wireless": "wireless",
    "ethernet": "ethernet",
    "wireless": "wireless",
}
_NETWORK_INTERFACE_NAME = re.compile(r"^[A-Za-z0-9_.:-]{1,15}$")
_MCP23017_PINS = {
    *(f"gpa{pin}" for pin in range(8)),
    *(f"gpb{pin}" for pin in range(8)),
}
_MAX_DEVICES = 64
_MAX_PINS_PER_DEVICE = 128
_MAX_NETWORK_INTERFACES = 32

logger = logging.getLogger(__name__)

DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS = 10
MIN_DASHBOARD_REFRESH_INTERVAL_SECONDS = 1
MAX_DASHBOARD_REFRESH_INTERVAL_SECONDS = 60


class ConfigurationService:
    def __init__(self, config_path: Union[str, Path]):
        self._config_path = Path(config_path)

    def get_configuration(self) -> dict[str, list[dict[str, Any]]]:
        parser = self._read_parser()
        return {
            category: self._get_devices(parser, category)
            for category in _CATEGORIES
        }

    def get_public_summary(self) -> dict[str, list[dict[str, Any]]]:
        configuration = self.get_configuration()
        return {
            category: [
                {
                    key: device[key]
                    for key in ("id", "type", "settings", "pins")
                    if key in device
                }
                for device in devices
                if device["enabled"]
            ]
            for category, devices in configuration.items()
        }

    def get_network_interfaces(self) -> list[dict[str, str]]:
        return self._network_interfaces_from_parser(self._read_parser())

    def get_dashboard_refresh_interval_seconds(self) -> int:
        try:
            parser = self._read_parser()
        except ConfigurationFileError:
            return DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS
        if not parser.has_section("kestro"):
            return DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS
        raw = parser.get("kestro", "dashboard_refresh_interval_seconds", fallback=None)
        if raw is None:
            return DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS
        try:
            value = int(raw.strip())
        except ValueError:
            logger.warning(
                "Invalid dashboard_refresh_interval_seconds in %s: %r; using default %d",
                self._config_path, raw, DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS,
            )
            return DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS
        return max(
            MIN_DASHBOARD_REFRESH_INTERVAL_SECONDS,
            min(MAX_DASHBOARD_REFRESH_INTERVAL_SECONDS, value),
        )

    def save_configuration(self, payload: Any) -> None:
        try:
            parser = self._read_parser()
            configuration = self._validate_payload(payload, parser)
            updater = ConfigUpdater()
            if self._config_path.exists():
                updater.read(str(self._config_path), encoding="utf-8")
            self._update_configuration(updater, parser, configuration)
            self._write_atomically(updater)
        except ConfigurationValidationError:
            raise
        except (OSError, configparser.Error, UnicodeError) as error:
            raise ConfigurationFileError(
                f"Could not update configuration file {self._config_path}"
            ) from error

    def add_network_interface(self, payload: Any) -> list[dict[str, str]]:
        try:
            parser = self._read_parser()
            interface = self._validate_network_interface(payload)
            interface_ids = self._network_interface_ids(parser)
            monitors = self._network_interfaces_from_parser(parser)
            if len(monitors) >= _MAX_NETWORK_INTERFACES:
                raise ConfigurationValidationError(
                    f"At most {_MAX_NETWORK_INTERFACES} network interfaces can be monitored."
                )
            if any(item["interface"] == interface["interface"] for item in monitors):
                raise ConfigurationValidationError(
                    f"Interface {interface['interface']} is already monitored."
                )

            monitor_id = self._new_network_interface_id(
                parser,
                interface_ids,
                interface["type"],
                interface["interface"],
            )
            updater = self._read_updater()
            interface_ids.append(monitor_id)
            self._set_option(updater, "network", "interfaces", " ".join(interface_ids))
            self._set_option(updater, monitor_id, "name", interface["name"])
            self._set_option(updater, monitor_id, "interface", interface["interface"])
            self._write_atomically(updater)
            return self.get_network_interfaces()
        except ConfigurationValidationError:
            raise
        except (OSError, configparser.Error, UnicodeError) as error:
            raise ConfigurationFileError(
                f"Could not update configuration file {self._config_path}"
            ) from error

    def rename_network_interface(
        self, interface_id: str, payload: Any
    ) -> list[dict[str, str]]:
        try:
            parser = self._read_parser()
            self._validate_network_interface_id(parser, interface_id)
            if not isinstance(payload, dict) or set(payload) != {"name"}:
                raise ConfigurationValidationError(
                    "A network interface name is required."
                )
            name = self._validate_network_interface_label(payload["name"])

            updater = self._read_updater()
            self._set_option(updater, interface_id, "name", name)
            self._write_atomically(updater)
            return self.get_network_interfaces()
        except ConfigurationValidationError:
            raise
        except (OSError, configparser.Error, UnicodeError) as error:
            raise ConfigurationFileError(
                f"Could not update configuration file {self._config_path}"
            ) from error

    def remove_network_interface(self, interface_id: str) -> list[dict[str, str]]:
        try:
            parser = self._read_parser()
            interface_ids = self._network_interface_ids(parser)
            self._validate_network_interface_id(parser, interface_id)

            updater = self._read_updater()
            remaining_ids = [item for item in interface_ids if item != interface_id]
            network_section = updater["network"]
            if remaining_ids:
                self._set_option(
                    updater,
                    "network",
                    "interfaces",
                    " ".join(remaining_ids),
                )
            elif "interfaces" in network_section:
                del network_section["interfaces"]
            if updater.has_section(interface_id):
                del updater[interface_id]
            self._write_atomically(updater)
            return self.get_network_interfaces()
        except ConfigurationValidationError:
            raise
        except (OSError, configparser.Error, UnicodeError) as error:
            raise ConfigurationFileError(
                f"Could not update configuration file {self._config_path}"
            ) from error

    def _read_parser(self) -> configparser.ConfigParser:
        parser = configparser.ConfigParser(interpolation=None)
        try:
            if self._config_path.exists():
                with self._config_path.open(encoding="utf-8") as config_file:
                    parser.read_file(config_file)
        except (OSError, configparser.Error, UnicodeError) as error:
            raise ConfigurationFileError(
                f"Could not read configuration file {self._config_path}"
            ) from error
        return parser

    def _read_updater(self) -> ConfigUpdater:
        updater = ConfigUpdater()
        if self._config_path.exists():
            updater.read(str(self._config_path), encoding="utf-8")
        return updater

    def _network_interfaces_from_parser(
        self, parser: configparser.ConfigParser
    ) -> list[dict[str, str]]:
        interfaces = []
        for interface_id in dict.fromkeys(self._network_interface_ids(parser)):
            interface_name = parser.get(
                interface_id,
                "interface",
                fallback="",
            ).strip()
            name = parser.get(
                interface_id,
                "name",
                fallback=interface_name,
            ).strip() or interface_name
            interfaces.append({
                "id": interface_id,
                "interface": interface_name,
                "name": name,
            })
        return interfaces

    def _validate_network_interface(self, payload: Any) -> dict[str, str]:
        if (
            not isinstance(payload, dict)
            or set(payload) != {"interface", "name", "type"}
            or not all(isinstance(value, str) for value in payload.values())
        ):
            raise ConfigurationValidationError(
                "An interface, display name, and NetworkManager type are required."
            )

        interface_name = payload["interface"].strip()
        if (
            not _NETWORK_INTERFACE_NAME.fullmatch(interface_name)
            or interface_name.lower() == "lo"
        ):
            raise ConfigurationValidationError(
                "A valid non-loopback network interface name is required."
            )

        name = self._validate_network_interface_label(payload["name"])
        network_type = _NETWORK_INTERFACE_TYPES.get(payload["type"])
        if network_type is None:
            raise ConfigurationValidationError(
                "Only Ethernet and wireless interfaces can be monitored."
            )
        return {
            "interface": interface_name,
            "name": name,
            "type": network_type,
        }

    @staticmethod
    def _validate_network_interface_label(value: Any) -> str:
        if not isinstance(value, str):
            raise ConfigurationValidationError(
                "The network interface name must be text."
            )
        name = value.strip()
        if (
            not name
            or len(name) > 64
            or any(ord(character) < 32 or ord(character) == 127 for character in name)
        ):
            raise ConfigurationValidationError(
                "The network interface name must contain 1 to 64 printable characters."
            )
        return name

    @staticmethod
    def _validate_network_interface_id(
        parser: configparser.ConfigParser,
        interface_id: str,
    ) -> None:
        if (
            not _IDENTIFIER.fullmatch(interface_id)
            or interface_id not in ConfigurationService._network_interface_ids(parser)
        ):
            raise ConfigurationValidationError(
                "The monitored network interface does not exist."
            )

    @staticmethod
    def _new_network_interface_id(
        parser: configparser.ConfigParser,
        interface_ids: list[str],
        network_type: str,
        interface_name: str,
    ) -> str:
        hostname = re.sub(
            r"[^A-Za-z0-9_.-]+",
            "-",
            socket.gethostname().split(".", 1)[0],
        ).strip(".-")[:64] or "host"
        base_id = f"{hostname}.network.{network_type}"
        if base_id not in interface_ids and not parser.has_section(base_id):
            return base_id

        interface_id = f"{base_id}.{interface_name}"
        suffix = 2
        while interface_id in interface_ids or parser.has_section(interface_id):
            interface_id = f"{base_id}.{interface_name}.{suffix}"
            suffix += 1
        return interface_id

    def _get_devices(
        self, parser: configparser.ConfigParser, category: str
    ) -> list[dict[str, Any]]:
        active_ids = self._active_device_ids(parser, category)
        ids = list(active_ids)
        for section_name in parser.sections():
            device_type = parser.get(section_name, "type", fallback="").lower()
            if (
                device_type in _DEVICE_TYPES[category]
                and section_name not in ids
            ):
                ids.append(section_name)

        devices = []
        for device_id in ids:
            device_type = parser.get(device_id, "type", fallback="").lower()
            if device_type not in _DEVICE_TYPES[category]:
                continue
            setting_names = _SETTING_NAMES[(category, device_type)]
            settings = {
                name: parser.get(device_id, name)
                for name in setting_names
                if parser.has_option(device_id, name)
            }
            device: dict[str, Any] = {
                "id": device_id,
                "type": device_type,
                "enabled": device_id in active_ids,
                "settings": settings,
            }
            if category == "gpio":
                device["pins"] = self._get_gpio_pins(parser, device_id)
            devices.append(device)
        return devices

    def _get_gpio_pins(
        self, parser: configparser.ConfigParser, device_id: str
    ) -> list[dict[str, Any]]:
        pins = []
        for pin_name, signal_id in parser.items(device_id):
            if pin_name in _GPIO_PIN_SETTINGS or pin_name == "type":
                continue
            signal_settings = {
                name: parser.get(signal_id, name)
                for name in _PIN_OPTIONS
                if parser.has_option(signal_id, name)
            }
            pins.append({
                "pin": pin_name,
                "id": signal_id,
                "settings": signal_settings,
            })
        return pins

    def _validate_payload(
        self, payload: Any, parser: configparser.ConfigParser
    ) -> dict[str, list[dict[str, Any]]]:
        if not isinstance(payload, dict) or set(payload) != set(_CATEGORIES):
            raise ConfigurationValidationError(
                "Configuration must contain GPIO, Sensors, and Displays."
            )

        managed_ids = {
            category: self._managed_device_ids(parser, category)
            for category in _CATEGORIES
        }
        managed_device_ids = set().union(*managed_ids.values())
        existing_signal_ids = self._existing_gpio_signal_ids(parser)
        reserved_ids = (
            set(parser.sections())
            - managed_device_ids
            - existing_signal_ids
            - set(_CATEGORIES)
        )
        validated: dict[str, list[dict[str, Any]]] = {}
        all_ids: set[str] = set()
        all_signal_ids: set[str] = set()
        for category in _CATEGORIES:
            devices = payload[category]
            if not isinstance(devices, list) or len(devices) > _MAX_DEVICES:
                raise ConfigurationValidationError(
                    f"{category} must be a list of at most {_MAX_DEVICES} devices."
                )
            validated[category] = []
            for device in devices:
                normalized = self._validate_device(
                    category,
                    device,
                    all_ids,
                    all_signal_ids,
                    reserved_ids,
                    existing_signal_ids,
                    managed_ids,
                )
                validated[category].append(normalized)
        if all_ids & all_signal_ids:
            raise ConfigurationValidationError(
                "Device identifiers and GPIO signal identifiers must differ."
            )
        return validated

    def _validate_device(
        self,
        category: str,
        device: Any,
        all_ids: set[str],
        all_signal_ids: set[str],
        reserved_ids: set[str],
        existing_signal_ids: set[str],
        managed_ids: dict[str, set[str]],
    ) -> dict[str, Any]:
        if not isinstance(device, dict):
            raise ConfigurationValidationError(f"Each {category} device must be an object.")
        device_id = device.get("id")
        device_type = device.get("type")
        if not isinstance(device_id, str) or not _IDENTIFIER.fullmatch(device_id):
            raise ConfigurationValidationError(f"Invalid {category} device identifier.")
        if device_id in all_ids:
            raise ConfigurationValidationError(f"Duplicate device identifier: {device_id}")
        if (
            device_id.lower() == "default"
            or device_id.lower() in _CATEGORIES
            or device_id in reserved_ids
            or device_id in existing_signal_ids
            or any(
                device_id in managed_ids[other_category]
                for other_category in _CATEGORIES
                if other_category != category
            )
        ):
            raise ConfigurationValidationError(
                f"{device_id}: identifier conflicts with another configuration section."
            )
        all_ids.add(device_id)
        if not isinstance(device_type, str) or device_type not in _DEVICE_TYPES[category]:
            raise ConfigurationValidationError(f"Unsupported {category} device type.")
        enabled = device.get("enabled")
        if not isinstance(enabled, bool):
            raise ConfigurationValidationError(f"{device_id}: enabled must be a boolean.")

        settings = device.get("settings", {})
        allowed_settings = _SETTING_NAMES[(category, device_type)]
        if (
            not isinstance(settings, dict)
            or set(settings) - allowed_settings
            or any(not isinstance(value, str) for value in settings.values())
        ):
            raise ConfigurationValidationError(f"{device_id}: invalid settings.")
        settings = {
            name: value.strip().lower() if name == "connection" else value.strip()
            for name, value in settings.items()
        }
        for name, value in settings.items():
            self._validate_setting(category, device_type, device_id, name, value)

        normalized: dict[str, Any] = {
            "id": device_id,
            "type": device_type,
            "enabled": enabled,
            "settings": settings,
        }
        if category == "gpio":
            pins = self._validate_gpio_pins(
                device_id,
                device_type,
                device.get("pins", []),
                all_signal_ids,
                reserved_ids,
                managed_ids,
            )
            normalized["pins"] = pins
            if enabled:
                for pin in pins:
                    if not pin["settings"].get("mode"):
                        raise ConfigurationValidationError(
                            f"{device_id}: each configured GPIO channel needs a mode."
                        )
        elif enabled:
            self._validate_required_settings(device_type, device_id, settings)
        return normalized

    def _validate_setting(
        self, category: str, device_type: str, device_id: str, name: str, value: str
    ) -> None:
        if "\x00" in value or len(value) > 2000:
            raise ConfigurationValidationError(f"{device_id}: invalid {name} value.")
        if name in {
            "pin", "trigger_pin", "echo_pin", "pin_cs", "pin_dc", "pin_reset",
            "rs", "enable", "db0", "db1", "db2", "db3", "db4", "db5", "db6", "db7",
        } and value and not _BOARD_PIN.fullmatch(value):
            raise ConfigurationValidationError(f"{device_id}: invalid board pin name for {name}.")
        if name in {"width", "height", "cols", "rows"} and value:
            self._positive_integer(device_id, name, value)
        elif name == "brightness" and value:
            try:
                brightness = float(value)
            except ValueError as error:
                raise ConfigurationValidationError(
                    f"{device_id}: brightness must be a number from 0 to 1."
                ) from error
            if not 0 <= brightness <= 1:
                raise ConfigurationValidationError(
                    f"{device_id}: brightness must be a number from 0 to 1."
                )
        elif name == "connection" and value and value not in {"i2c", "spi"}:
            raise ConfigurationValidationError(
                f"{device_id}: connection must be i2c or spi."
            )
        elif name == "address" and value:
            if category == "sensors" and device_type == "ina260":
                self._integer_in_range(device_id, name, value, 0, 127, 10)
            else:
                self._integer_in_range(device_id, name, value, 0, 127, 0)

    def _validate_gpio_pins(
        self,
        device_id: str,
        device_type: str,
        pins: Any,
        all_signal_ids: set[str],
        reserved_ids: set[str],
        managed_ids: dict[str, set[str]],
    ) -> list[dict[str, Any]]:
        if not isinstance(pins, list) or len(pins) > _MAX_PINS_PER_DEVICE:
            raise ConfigurationValidationError(
                f"{device_id}: pins must be a list of at most {_MAX_PINS_PER_DEVICE} channels."
            )
        result = []
        pin_names: set[str] = set()
        for pin in pins:
            if not isinstance(pin, dict):
                raise ConfigurationValidationError(f"{device_id}: each GPIO channel must be an object.")
            pin_name = pin.get("pin")
            signal_id = pin.get("id")
            if not isinstance(pin_name, str) or not _PIN_NAME.fullmatch(pin_name):
                raise ConfigurationValidationError(f"{device_id}: invalid hardware pin name.")
            pin_name = pin_name.lower()
            if pin_name in pin_names:
                raise ConfigurationValidationError(f"{device_id}: duplicate hardware pin {pin_name}.")
            pin_names.add(pin_name)
            if not isinstance(signal_id, str) or not _IDENTIFIER.fullmatch(signal_id):
                raise ConfigurationValidationError(f"{device_id}: invalid GPIO signal identifier.")
            if (
                signal_id.lower() == "default"
                or signal_id.lower() in _CATEGORIES
                or signal_id in reserved_ids
                or any(signal_id in ids for ids in managed_ids.values())
            ):
                raise ConfigurationValidationError(
                    f"{signal_id}: identifier conflicts with another configuration section."
                )
            if signal_id in all_signal_ids:
                raise ConfigurationValidationError(f"Duplicate GPIO signal identifier: {signal_id}")
            all_signal_ids.add(signal_id)

            settings = pin.get("settings", {})
            if (
                not isinstance(settings, dict)
                or set(settings) - _PIN_OPTIONS
                or any(not isinstance(value, str) for value in settings.values())
            ):
                raise ConfigurationValidationError(f"{signal_id}: invalid GPIO settings.")
            settings = {
                name: value.strip().upper() if name == "state" else value.strip().lower()
                for name, value in settings.items()
            }
            if settings.get("mode") and settings["mode"] not in {"input", "output", "pulses"}:
                raise ConfigurationValidationError(f"{signal_id}: invalid GPIO mode.")
            if settings.get("state") and settings["state"] not in {"UP", "DOWN"}:
                raise ConfigurationValidationError(f"{signal_id}: state must be UP or DOWN.")
            for name in ("value", "invert_value"):
                if settings.get(name) and settings[name] not in {"true", "false"}:
                    raise ConfigurationValidationError(
                        f"{signal_id}: {name} must be true or false."
                    )
            result.append({"pin": pin_name, "id": signal_id, "settings": settings})
        if device_type == "board":
            for pin in result:
                if not _BOARD_PIN_NAME.fullmatch(pin["pin"]):
                    raise ConfigurationValidationError(
                        f"{device_id}: board GPIO pin names must use the D-pin format."
                    )
        elif any(pin["pin"] not in _MCP23017_PINS for pin in result):
            raise ConfigurationValidationError(
                f"{device_id}: MCP23017 pins must use GPA0-GPA7 or GPB0-GPB7."
            )
        return result

    def _validate_required_settings(
        self, device_type: str, device_id: str, settings: dict[str, str]
    ) -> None:
        required: set[str] = set()
        if device_type == "dht22":
            required = {"pin"}
        elif device_type == "hc-sr04":
            required = {"trigger_pin", "echo_pin"}
        elif device_type == "ssd1306":
            required = {"connection"}
            if settings.get("connection") == "spi":
                required.add("pin_dc")
        elif device_type == "hd44780":
            required = {"rs", "enable", "db4", "db5", "db6", "db7"}
        missing = [name for name in required if not settings.get(name)]
        if missing:
            raise ConfigurationValidationError(
                f"{device_id}: required settings are missing: {', '.join(sorted(missing))}."
            )

    def _update_configuration(
        self,
        updater: ConfigUpdater,
        parser: configparser.ConfigParser,
        configuration: dict[str, list[dict[str, Any]]],
    ) -> None:
        for category in _CATEGORIES:
            devices = configuration[category]
            submitted_ids = {device["id"] for device in devices}
            known_ids = self._managed_device_ids(parser, category)
            old_active_ids = self._active_device_ids(parser, category)
            unknown_active_ids = [device_id for device_id in old_active_ids if device_id not in known_ids]
            enabled_ids = [device["id"] for device in devices if device["enabled"]]
            self._set_device_list(updater, category, unknown_active_ids + enabled_ids)

            for old_id in known_ids - submitted_ids:
                if updater.has_section(old_id):
                    del updater[old_id]

            for device in devices:
                self._write_device(updater, category, device)

    def _write_device(
        self, updater: ConfigUpdater, category: str, device: dict[str, Any]
    ) -> None:
        device_id = device["id"]
        device_type = device["type"]
        section = self._get_or_add_section(updater, device_id)
        setting_names = _SETTING_NAMES[(category, device_type)]
        old_setting_names = set().union(
            *(
                _SETTING_NAMES[(category, known_type)]
                for known_type in _DEVICE_TYPES[category]
            )
        )
        if category == "gpio":
            for key in list(section):
                if key not in {"type", "address"}:
                    del section[key]
            if device_type != "mcp23017" and "address" in section:
                del section["address"]
        else:
            for key in old_setting_names - setting_names:
                if key in section:
                    del section[key]

        self._set_option(updater, device_id, "type", device_type)
        for name, value in device["settings"].items():
            self._set_option(updater, device_id, name, value)
        for name in setting_names - set(device["settings"]):
            if name in section:
                del section[name]

        for pin in device.get("pins", []):
            self._set_option(updater, device_id, pin["pin"], pin["id"])
            signal_section = self._get_or_add_section(updater, pin["id"])
            for name in _PIN_OPTIONS:
                if name in pin["settings"]:
                    self._set_option(updater, pin["id"], name, pin["settings"][name])
                elif name in signal_section:
                    del signal_section[name]

    def _set_device_list(
        self, updater: ConfigUpdater, category: str, device_ids: list[str]
    ) -> None:
        if not device_ids and not updater.has_section(category):
            return
        section = self._get_or_add_section(updater, category)
        if device_ids:
            self._set_option(updater, category, "devices", " ".join(device_ids))
        elif "devices" in section:
            del section["devices"]

    def _set_option(
        self, updater: ConfigUpdater, section_name: str, option_name: str, value: str
    ) -> None:
        section = self._get_or_add_section(updater, section_name)
        if option_name in section:
            section[option_name].value = value
        else:
            section[option_name] = value

    def _get_or_add_section(self, updater: ConfigUpdater, section_name: str):
        if not updater.has_section(section_name):
            updater.add_section(section_name)
        return updater[section_name]

    def _active_device_ids(
        self, parser: configparser.ConfigParser, category: str
    ) -> list[str]:
        value = parser.get(category, "devices", fallback="").strip()
        return value.split() if value else []

    @staticmethod
    def _network_interface_ids(parser: configparser.ConfigParser) -> list[str]:
        value = parser.get("network", "interfaces", fallback="").strip()
        return value.split() if value else []

    def _managed_device_ids(
        self, parser: configparser.ConfigParser, category: str
    ) -> set[str]:
        ids = set(self._active_device_ids(parser, category))
        return {
            section_name
            for section_name in ids | set(parser.sections())
            if parser.get(section_name, "type", fallback="").lower()
            in _DEVICE_TYPES[category]
        }

    def _existing_gpio_signal_ids(
        self, parser: configparser.ConfigParser
    ) -> set[str]:
        signal_ids: set[str] = set()
        for device_id in self._managed_device_ids(parser, "gpio"):
            for pin_name, signal_id in parser.items(device_id):
                if pin_name not in {"type", *_GPIO_PIN_SETTINGS}:
                    signal_ids.add(signal_id)
        return signal_ids

    def _write_atomically(self, updater: ConfigUpdater) -> None:
        path = self._config_path
        if path.is_symlink():
            raise ConfigurationFileError("Refusing to replace a symlink configuration file.")
        if not path.parent.is_dir():
            raise ConfigurationFileError(
                f"Configuration directory does not exist: {path.parent}"
            )

        mode = stat.S_IMODE(path.stat().st_mode) if path.exists() else 0o600
        temporary_path: Optional[str] = None
        try:
            file_descriptor, temporary_path = tempfile.mkstemp(
                prefix=f".{path.name}.", dir=path.parent
            )
            os.fchmod(file_descriptor, mode)
            with os.fdopen(file_descriptor, "w", encoding="utf-8") as config_file:
                updater.write(config_file)
                config_file.flush()
                os.fsync(config_file.fileno())
            os.replace(temporary_path, path)
            temporary_path = None
            directory_descriptor = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(directory_descriptor)
            finally:
                os.close(directory_descriptor)
        finally:
            if temporary_path is not None:
                try:
                    os.unlink(temporary_path)
                except FileNotFoundError:
                    pass

    @staticmethod
    def _positive_integer(device_id: str, name: str, value: str) -> int:
        return ConfigurationService._integer_in_range(device_id, name, value, 1, 10000, 10)

    @staticmethod
    def _integer_in_range(
        device_id: str, name: str, value: str, minimum: int, maximum: int, base: int
    ) -> int:
        try:
            number = int(value, base)
        except ValueError as error:
            raise ConfigurationValidationError(
                f"{device_id}: {name} must be an integer."
            ) from error
        if not minimum <= number <= maximum:
            raise ConfigurationValidationError(
                f"{device_id}: {name} must be between {minimum} and {maximum}."
            )
        return number
