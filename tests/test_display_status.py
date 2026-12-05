import unittest
from configparser import ConfigParser
from unittest.mock import Mock, patch

from flask import Flask

from kestro_iot.peripherals.display.base_display import BaseDisplay
from kestro_iot.peripherals.display.display_manager import DisplayManager
from kestro_iot.webapp.controllers import peripherals_controller


class DisplayStatusTests(unittest.TestCase):
    def test_manager_reports_the_last_resolved_template_text(self) -> None:
        configuration = ConfigParser()
        configuration.add_section("main_display")
        display = BaseDisplay("main_display", configuration)
        display._text_format = "Temperature: {{ room_temperature }} °C"
        manager = DisplayManager()
        manager.add("main_display", display)

        display.formatDisplayText({"room.temperature": "20"})

        self.assertEqual(
            manager.status(),
            {"main_display": "Temperature: 20 °C"},
        )

    def test_display_status_endpoint_is_public_and_returns_resolved_text(self) -> None:
        service = Mock()
        service.displays.return_value.status.return_value = {
            "main_display": "Temperature: 20 °C"
        }
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)

        with patch.object(peripherals_controller, "peripheral_service", service):
            response = app.test_client().get("/api/kestro/peripherals/displays")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.get_json(),
            {"main_display": "Temperature: 20 °C"},
        )


if __name__ == "__main__":
    unittest.main()
