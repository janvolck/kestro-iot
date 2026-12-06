import unittest
from configparser import ConfigParser
from threading import Lock
from unittest.mock import Mock, patch

from flask import Flask

from kestro_iot.peripherals.display.base_display import BaseDisplay
from kestro_iot.peripherals.display.display_manager import DisplayManager
from kestro_iot.peripherals.peripheral_service import PeripheralService
from kestro_iot.webapp.controllers import peripherals_controller


class DisplayStatusTests(unittest.TestCase):
    def test_display_properties_use_the_names_accepted_by_templates(self) -> None:
        service = PeripheralService.__new__(PeripheralService)
        service._display_properties_lock = Lock()
        service._display_properties = {
            "room.temperature": "20",
            "local_address": "eth0: 192.0.2.1",
        }

        self.assertEqual(
            service.display_properties(),
            {
                "room_temperature": "20",
                "local_address": "eth0: 192.0.2.1",
            },
        )

    def test_display_properties_endpoint_requires_admin_session(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)

        with patch.object(
            peripherals_controller,
            "require_service_user_session",
            return_value=app.response_class(status=401),
        ):
            response = app.test_client().get(
                "/api/kestro/peripherals/display-properties"
            )

        self.assertEqual(response.status_code, 401)

    def test_display_properties_endpoint_returns_template_keys_and_values(self) -> None:
        service = Mock()
        service.display_properties.return_value = {
            "room_temperature": "20",
            "local_address": "eth0: 192.0.2.1",
        }
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)

        with patch.object(
            peripherals_controller, "require_service_user_session", return_value=None
        ), patch.object(peripherals_controller, "peripheral_service", service):
            response = app.test_client().get(
                "/api/kestro/peripherals/display-properties"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.get_json(),
            {
                "room_temperature": "20",
                "local_address": "eth0: 192.0.2.1",
            },
        )

    def test_clear_logs_endpoint_requires_admin_session(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)

        with patch.object(
            peripherals_controller,
            "require_service_user_session",
            return_value=app.response_class(status=401),
        ):
            response = app.test_client().delete("/api/kestro/peripherals/logs")

        self.assertEqual(response.status_code, 401)

    def test_authenticated_user_can_clear_application_logs(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)

        with patch.object(
            peripherals_controller, "require_service_user_session", return_value=None
        ), patch.object(peripherals_controller, "clear_application_logs") as clear_logs:
            response = app.test_client().delete("/api/kestro/peripherals/logs")

        self.assertEqual(response.status_code, 204)
        clear_logs.assert_called_once_with()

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
