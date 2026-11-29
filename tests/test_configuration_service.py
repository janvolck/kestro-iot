import configparser
import tempfile
import unittest
from pathlib import Path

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
