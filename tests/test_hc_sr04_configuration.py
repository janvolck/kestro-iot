import configparser
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class HcSr04ConfigurationTests(unittest.TestCase):
    def test_driver_resolves_trigger_and_echo_pins_from_its_section(self) -> None:
        trigger_pin = object()
        echo_pin = object()
        board_module = types.ModuleType("board")
        setattr(board_module, "D5", trigger_pin)
        setattr(board_module, "D6", echo_pin)
        hcsr04_module = types.ModuleType("adafruit_hcsr04")
        hcsr04_constructor = Mock()
        setattr(hcsr04_module, "HCSR04", hcsr04_constructor)
        module_name = "kestro_iot.peripherals.sensors.hc_sr04"
        module_path = (
            Path(__file__).parents[1]
            / "python"
            / "kestro_iot"
            / "peripherals"
            / "sensors"
            / "hc_sr04.py"
        )
        spec = importlib.util.spec_from_file_location(module_name, module_path)
        if spec is None or spec.loader is None:
            self.fail("Could not load the HC-SR04 driver module.")
        driver_module = importlib.util.module_from_spec(spec)
        config = configparser.ConfigParser()
        config.read_string(
            "[distance]\ntype = hc-sr04\ntrigger_pin = D5\necho_pin = D6\n"
        )

        with patch.dict(
            sys.modules,
            {
                "board": board_module,
                "adafruit_hcsr04": hcsr04_module,
                module_name: driver_module,
            },
        ):
            spec.loader.exec_module(driver_module)
            driver_module.HcSr04("distance", config)

        hcsr04_constructor.assert_called_once_with(
            trigger_pin=trigger_pin,
            echo_pin=echo_pin,
        )
