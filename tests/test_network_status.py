import unittest
from unittest.mock import patch

from flask import Flask

from kestro_iot.webapp.controllers import network_controller


class StubNetworkService:
    async def connections(self):
        return [
            {
                "path": "/org/freedesktop/NetworkManager/Settings/1",
                "active": True,
                "id": "Home WiFi",
                "uuid": "home-uuid",
                "type": "wifi",
                "interface_name": "wlan0",
                "autoconnect": True,
                "ipv4_method": "auto",
            }
        ]


class NetworkStatusRouteTests(unittest.TestCase):
    def test_public_status_lists_saved_profiles_without_editable_settings(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(network_controller.api)
        with patch.object(
            network_controller,
            "network_service",
            StubNetworkService(),
        ):
            client = app.test_client()
            response = client.get("/api/kestro/network/status")
            protected_response = client.get("/api/kestro/network")
            old_path_response = client.get("/api/kestro/peripherals/network/status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(protected_response.status_code, 401)
        self.assertEqual(old_path_response.status_code, 404)
        self.assertEqual(
            response.get_json(),
            [
                {
                    "id": "Home WiFi",
                    "uuid": "home-uuid",
                    "type": "wifi",
                    "interface_name": "wlan0",
                    "active": True,
                }
            ],
        )
