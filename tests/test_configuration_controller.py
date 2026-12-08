import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from flask import Flask

from kestro_iot.configuration.configuration_service import ConfigurationService
from kestro_iot.webapp.controllers import configuration_controller


class StubNetworkService:
    def __init__(self) -> None:
        self.monitored_interfaces = []

    def set_monitored_interfaces(self, interfaces) -> None:
        self.monitored_interfaces = interfaces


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
        monitor_response = self.client.get(
            "/api/kestro/configuration/network/interfaces"
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(monitor_response.status_code, 401)

    def test_guest_can_read_enabled_device_details_without_unrelated_settings(self) -> None:
        self.service.save_configuration({
            "gpio": [{
                "id": "board.io",
                "type": "board",
                "enabled": True,
                "settings": {},
                "pins": [{
                    "pin": "d5",
                    "id": "room.light",
                    "settings": {"mode": "output", "value": "false"},
                }],
            }],
            "sensors": [],
            "displays": [{
                "id": "main.display",
                "type": "ssd1306",
                "enabled": True,
                "settings": {
                    "connection": "i2c",
                    "address": "0x3C",
                    "width": "128",
                    "height": "64",
                    "text_format": "{{ local_address }}",
                },
            }, {
                "id": "disabled.display",
                "type": "ssd1306",
                "enabled": False,
                "settings": {},
            }],
        })

        with patch.object(configuration_controller, "configuration_service", self.service):
            response = self.client.get("/api/kestro/configuration/peripherals/summary")

        self.assertEqual(response.status_code, 200)
        summary = response.get_json()
        self.assertEqual(summary["gpio"][0]["type"], "board")
        self.assertEqual(summary["gpio"][0]["pins"][0]["id"], "room.light")
        self.assertEqual(len(summary["displays"]), 1)
        self.assertEqual(summary["displays"][0]["type"], "ssd1306")
        self.assertEqual(summary["displays"][0]["settings"]["address"], "0x3C")
        self.assertEqual(summary["displays"][0]["settings"]["width"], "128")
        self.assertEqual(summary["displays"][0]["settings"]["text_format"], "{{ local_address }}")
        self.assertNotIn("enabled", summary["displays"][0])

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

    def test_network_monitor_changes_update_the_live_network_service(self) -> None:
        network_service = StubNetworkService()
        with patch.object(
            configuration_controller,
            "require_service_user_session",
            return_value=None,
        ), patch.object(
            configuration_controller,
            "configuration_service",
            self.service,
        ), patch.object(
            configuration_controller,
            "network_service",
            network_service,
        ):
            add_response = self.client.post(
                "/api/kestro/configuration/network/interfaces",
                json={
                    "interface": "end0",
                    "name": "lan",
                    "type": "802-3-ethernet",
                },
            )
            interface_id = add_response.get_json()[0]["id"]
            rename_response = self.client.put(
                f"/api/kestro/configuration/network/interfaces/{interface_id}",
                json={"name": "wired"},
            )
            remove_response = self.client.delete(
                f"/api/kestro/configuration/network/interfaces/{interface_id}"
            )

        self.assertEqual(add_response.status_code, 200)
        self.assertEqual(rename_response.status_code, 200)
        self.assertEqual(rename_response.get_json()[0]["name"], "wired")
        self.assertEqual(remove_response.status_code, 200)
        self.assertEqual(remove_response.get_json(), [])
        self.assertEqual(network_service.monitored_interfaces, [])
