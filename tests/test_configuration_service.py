import configparser
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from kestro_iot.configuration import configuration_service as configuration_service_module
from kestro_iot.configuration.configuration_service import (
    ConfigurationService,
    ConfigurationValidationError,
)


class PeripheralConfigurationServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.config_path = Path(self.temporary_directory.name) / "kestro.ini"
        sample_path = Path(__file__).parents[1] / "python" / "kestro.ini"
        self.config_path.write_text(sample_path.read_text(encoding="utf-8"), encoding="utf-8")
        self.service = ConfigurationService(self.config_path)

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_reads_enabled_and_disabled_supported_devices(self) -> None:
        configuration = self.service.get_configuration()

        gpio_devices = {device["id"]: device for device in configuration["gpio"]}
        self.assertTrue(gpio_devices["mancave.io"]["enabled"])
        self.assertFalse(gpio_devices["odroidc4.io"]["enabled"])
        self.assertEqual(gpio_devices["mancave.io"]["pins"][0]["id"], "mancave.light.main")

        sensors = {device["id"]: device for device in configuration["sensors"]}
        self.assertFalse(sensors["odroidc4.sensor.dht22"]["enabled"])
        self.assertEqual(sensors["odroidc4.sensor.dht22"]["settings"]["pin"], "D7")

        displays = {device["id"]: device for device in configuration["displays"]}
        self.assertIn("odroidc4.display.hd44780", displays)
        self.assertIn("odroidc4.display.ssd1306", displays)
        self.assertFalse(displays["odroidc4.display.ssd1306"]["enabled"])

    def test_saves_peripheral_changes_and_preserves_unrelated_ini_content(self) -> None:
        configuration = self.service.get_configuration()
        configuration["sensors"][0]["enabled"] = True

        self.service.save_configuration(configuration)

        parser = configparser.ConfigParser(interpolation=None)
        parser.read(self.config_path, encoding="utf-8")
        self.assertEqual(parser.get("sensors", "devices"), "odroidc4.sensor.dht22")
        self.assertEqual(parser.get("odroidc4.sensor.dht22", "pin"), "D7")
        self.assertEqual(parser.get("odroidc4.io.button1", "state"), "UP")
        self.assertEqual(parser.get("mqtt", "host"), "mqtt.kestro.home")
        contents = self.config_path.read_text(encoding="utf-8")
        self.assertIn("# [powersensor]", contents)
        self.assertIn("# interfaces = odroidc4.network.lan", contents)

    def test_rejects_invalid_gpio_pin_without_changing_the_file(self) -> None:
        configuration = self.service.get_configuration()
        configuration["gpio"][0]["pins"][0]["pin"] = "../invalid"
        original_contents = self.config_path.read_text(encoding="utf-8")

        with self.assertRaises(ConfigurationValidationError):
            self.service.save_configuration(configuration)

        self.assertEqual(self.config_path.read_text(encoding="utf-8"), original_contents)

    def test_rejects_enabled_device_missing_required_driver_settings(self) -> None:
        configuration = self.service.get_configuration()
        sensor = configuration["sensors"][0]
        sensor["type"] = "hc-sr04"
        sensor["enabled"] = True
        sensor["settings"] = {}

        with self.assertRaises(ConfigurationValidationError):
            self.service.save_configuration(configuration)

    def test_adds_renames_and_removes_network_interfaces(self) -> None:
        with patch.object(
            configuration_service_module.socket,
            "gethostname",
            return_value="odroidc4",
        ):
            ethernet = self.service.add_network_interface({
                "interface": "end0",
                "name": "lan",
                "type": "802-3-ethernet",
            })[0]
            wireless = self.service.add_network_interface({
                "interface": "wlo1",
                "name": "wifi",
                "type": "802-11-wireless",
            })[1]
            second_ethernet = self.service.add_network_interface({
                "interface": "end1",
                "name": "backup",
                "type": "802-3-ethernet",
            })[2]

        self.assertEqual(ethernet["id"], "odroidc4.network.ethernet")
        self.assertEqual(wireless["id"], "odroidc4.network.wireless")
        self.assertEqual(second_ethernet["id"], "odroidc4.network.ethernet.end1")

        with self.assertRaises(ConfigurationValidationError):
            self.service.add_network_interface({
                "interface": "end0",
                "name": "duplicate",
                "type": "ethernet",
            })

        renamed = self.service.rename_network_interface(
            ethernet["id"],
            {"name": "wired"},
        )
        self.assertEqual(renamed[0]["name"], "wired")

        remaining = self.service.remove_network_interface(wireless["id"])
        self.assertNotIn(wireless["id"], {entry["id"] for entry in remaining})
        parser = configparser.ConfigParser(interpolation=None)
        parser.read(self.config_path, encoding="utf-8")
        self.assertEqual(
            parser.get("network", "interfaces"),
            "odroidc4.network.ethernet odroidc4.network.ethernet.end1",
        )
        self.assertEqual(parser.get(ethernet["id"], "name"), "wired")
        self.assertFalse(parser.has_section(wireless["id"]))
        self.assertEqual(parser.get("mqtt", "host"), "mqtt.kestro.home")

        self.service.remove_network_interface(ethernet["id"])
        self.assertEqual(
            self.service.remove_network_interface(second_ethernet["id"]),
            [],
        )
        parser = configparser.ConfigParser(interpolation=None)
        parser.read(self.config_path, encoding="utf-8")
        self.assertFalse(parser.has_option("network", "interfaces"))

    def test_rejects_loopback_and_invalid_monitor_types(self) -> None:
        original_contents = self.config_path.read_text(encoding="utf-8")
        for payload in (
            {"interface": "lo", "name": "loopback", "type": "802-3-ethernet"},
            {"interface": "end0", "name": "lan", "type": "bridge"},
        ):
            with self.subTest(payload=payload):
                with self.assertRaises(ConfigurationValidationError):
                    self.service.add_network_interface(payload)
                self.assertEqual(
                    self.config_path.read_text(encoding="utf-8"),
                    original_contents,
                )


class DashboardRefreshIntervalTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.config_path = Path(self.temporary_directory.name) / "kestro.ini"

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_defaults_to_ten_seconds_without_kestro_section(self) -> None:
        self.config_path.write_text("[gpio]\n", encoding="utf-8")
        service = ConfigurationService(self.config_path)
        self.assertEqual(service.get_dashboard_refresh_interval_seconds(), 10)

    def test_reads_configured_value(self) -> None:
        self.config_path.write_text("[kestro]\ndashboard_refresh_interval_seconds = 1\n", encoding="utf-8")
        service = ConfigurationService(self.config_path)
        self.assertEqual(service.get_dashboard_refresh_interval_seconds(), 1)

    def test_clamps_out_of_range_values(self) -> None:
        self.config_path.write_text("[kestro]\ndashboard_refresh_interval_seconds = 9999\n", encoding="utf-8")
        service = ConfigurationService(self.config_path)
        self.assertEqual(service.get_dashboard_refresh_interval_seconds(), 60)

    def test_invalid_value_falls_back_to_default(self) -> None:
        self.config_path.write_text("[kestro]\ndashboard_refresh_interval_seconds = fast\n", encoding="utf-8")
        service = ConfigurationService(self.config_path)
        self.assertEqual(service.get_dashboard_refresh_interval_seconds(), 10)
