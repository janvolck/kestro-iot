import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from flask import Flask

from kestro_iot.configuration.configuration_service import ConfigurationService
from kestro_iot.webapp.controllers import configuration_controller


class PeripheralConfigurationControllerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        config_path = Path(self.temporary_directory.name) / "kestro.ini"
        self.service = ConfigurationService(config_path)
        self.app = Flask(__name__)
        self.app.secret_key = "test-secret"
        self.app.register_blueprint(configuration_controller.api)
        self.client = self.app.test_client()

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_configuration_routes_require_an_authenticated_session(self) -> None:
        response = self.client.get("/api/kestro/configuration/peripherals")

        self.assertEqual(response.status_code, 401)

    def test_authenticated_user_can_read_and_save_configuration(self) -> None:
        with patch.object(configuration_controller, "require_service_user_session", return_value=None), patch.object(
            configuration_controller, "configuration_service", self.service
        ):
            response = self.client.get("/api/kestro/configuration/peripherals")
            save_response = self.client.put(
                "/api/kestro/configuration/peripherals",
                json={"gpio": [], "sensors": [], "displays": []},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"gpio": [], "sensors": [], "displays": []})
        self.assertEqual(save_response.status_code, 200)
        self.assertEqual(
            save_response.get_json(),
            {"status": "saved", "restart_required": True},
        )

    def test_invalid_configuration_returns_a_client_error(self) -> None:
        with patch.object(configuration_controller, "require_service_user_session", return_value=None), patch.object(
            configuration_controller, "configuration_service", self.service
        ):
            response = self.client.put(
                "/api/kestro/configuration/peripherals",
                json={"gpio": [], "sensors": [], "displays": [], "network": []},
            )

        self.assertEqual(response.status_code, 400)
