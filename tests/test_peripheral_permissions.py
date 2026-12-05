import unittest
from unittest.mock import Mock, patch

from flask import Flask

from kestro_iot.peripherals.peripheral_service import PeripheralService
from kestro_iot.webapp.controllers import peripherals_controller


class PeripheralPermissionTests(unittest.TestCase):
    def test_permission_error_during_setup_does_not_stop_other_managers(self) -> None:
        service = PeripheralService(Mock())

        with patch.object(
            service._displays,
            "load_config",
            side_effect=PermissionError("I2C device is not accessible"),
        ) as load_displays, patch.object(
            service._gpio, "load_config"
        ) as load_gpio, patch.object(service._sensors, "load_config") as load_sensors:
            service.load_config("missing-config.ini")

        self.assertEqual(service.hardware_permission_errors(), ["Displays"])
        load_displays.assert_called_once()
        load_gpio.assert_called_once()
        load_sensors.assert_called_once()

    def test_summary_exposes_permission_errors_to_the_dashboard(self) -> None:
        service = Mock()
        service.gpio.return_value.configured_devices.return_value = []
        service.sensors.return_value.configured_devices.return_value = []
        service.displays.return_value.configured_devices.return_value = []
        service.hardware_permission_errors.return_value = ["GPIO"]

        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)
        with patch.object(peripherals_controller, "peripheral_service", service):
            response = app.test_client().get("/api/kestro/peripherals/summary")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.get_json(),
            {
                "gpio": [],
                "sensors": [],
                "displays": [],
                "hardware_permission_errors": ["GPIO"],
            },
        )
