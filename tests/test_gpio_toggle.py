import unittest
from unittest.mock import Mock, patch

from flask import Flask

from kestro_iot.webapp.controllers import peripherals_controller


class GpioToggleEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)
        self.client = app.test_client()

    def test_user_can_toggle_configured_output_without_admin_session(self) -> None:
        service = Mock()
        service.gpio.return_value.has_output.return_value = True

        with patch.object(peripherals_controller, "peripheral_service", service):
            response = self.client.post(
                "/api/kestro/peripherals/gpios/relay/toggle"
            )

        self.assertEqual(response.status_code, 204)
        service.gpio.return_value.toggle.assert_called_once_with("relay")

    def test_user_can_enable_configured_output_without_admin_session(self) -> None:
        service = Mock()

        with patch.object(peripherals_controller, "peripheral_service", service):
            response = self.client.post(
                "/api/kestro/peripherals/gpios/relay/on"
            )

        self.assertEqual(response.status_code, 204)
        service.gpio.return_value.enable.assert_called_once_with("relay")

    def test_user_can_disable_configured_output_without_admin_session(self) -> None:
        service = Mock()

        with patch.object(peripherals_controller, "peripheral_service", service):
            response = self.client.post(
                "/api/kestro/peripherals/gpios/relay/off"
            )

        self.assertEqual(response.status_code, 204)
        service.gpio.return_value.disable.assert_called_once_with("relay")

    def test_user_cannot_toggle_non_output_gpio(self) -> None:
        service = Mock()
        service.gpio.return_value.has_output.return_value = False

        with patch.object(peripherals_controller, "peripheral_service", service):
            response = self.client.post(
                "/api/kestro/peripherals/gpios/button/toggle"
            )

        self.assertEqual(response.status_code, 404)
        service.gpio.return_value.toggle.assert_not_called()


if __name__ == "__main__":
    unittest.main()
