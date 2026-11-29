import unittest
from unittest.mock import patch

from flask import Flask

from kestro_iot.webapp.controllers import peripherals_controller


class StubNetwork:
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


class StubPeripheralService:
    def network(self):
        return StubNetwork()


class NetworkStatusRouteTests(unittest.TestCase):
    def test_public_status_lists_saved_profiles_without_editable_settings(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(peripherals_controller.api)
        with patch.object(
            peripherals_controller,
            "peripheral_service",
            StubPeripheralService(),
        ):
            response = app.test_client().get("/api/kestro/peripherals/network/status")

        self.assertEqual(response.status_code, 200)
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
