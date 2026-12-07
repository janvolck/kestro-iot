import asyncio
import unittest
from unittest.mock import patch

from flask import Flask

from kestro_iot.network import network_service as network_service_module
from kestro_iot.network.network_service import NetworkService
from kestro_iot.webapp import admin_auth
from kestro_iot.webapp.controllers import network_controller


class FakeBus:
    def close(self) -> None:
        pass


class FakeSettings:
    profile = None

    def __init__(self, _bus):
        pass

    async def add_connection(self, profile):
        self.profile = profile
        FakeSettings.profile = profile
        return "/org/freedesktop/NetworkManager/Settings/2"


class NetworkServiceCreationTests(unittest.TestCase):
    def create_service_profile(self, **changes):
        buses = [FakeBus(), FakeBus()]
        with patch.object(
            network_service_module.sdbus,
            "sd_bus_open_system",
            side_effect=buses,
        ), patch.object(
            network_service_module,
            "NetworkManagerSettings",
            FakeSettings,
        ):
            service = NetworkService()
            connection = asyncio.run(service.create_connection(**changes))
            del service
        return connection, FakeSettings.profile

    def test_creates_wifi_profile_with_secure_password_without_returning_it(self) -> None:
        connection, profile = self.create_service_profile(
            connection_type="wifi",
            connection_name="Home",
            interface_name="wlan0",
            autoconnect=True,
            ssid="Example Wi-Fi",
            password="correct-horse",
        )

        self.assertEqual(profile["connection"]["type"], ("s", "802-11-wireless"))
        self.assertEqual(profile["802-11-wireless"]["ssid"], ("ay", b"Example Wi-Fi"))
        self.assertEqual(
            profile["802-11-wireless-security"]["key-mgmt"],
            ("s", "wpa-psk"),
        )
        self.assertEqual(
            profile["802-11-wireless-security"]["psk"],
            ("s", "correct-horse"),
        )
        self.assertEqual(profile["connection"]["security"], ("s", "802-11-wireless-security"))
        self.assertEqual(connection["id"], "Home")
        self.assertNotIn("correct-horse", str(connection))

    def test_creates_ethernet_profile_with_dhcp(self) -> None:
        connection, profile = self.create_service_profile(
            connection_type="ethernet",
            connection_name="",
            interface_name="eth0",
            autoconnect=True,
        )

        self.assertEqual(profile["connection"]["type"], ("s", "802-3-ethernet"))
        self.assertEqual(profile["ipv4"]["method"], ("s", "auto"))
        self.assertEqual(profile["802-3-ethernet"], {})
        self.assertEqual(connection["id"], "Wired connection")


class NetworkConnectionCreationRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.secret_key = "test-secret"
        app.register_blueprint(network_controller.api)
        self.client = app.test_client()
        self.service = StubNetworkService()
        self.network_service_patch = patch.object(
            network_controller,
            "network_service",
            self.service,
        )
        self.network_service_patch.start()
        self.addCleanup(self.network_service_patch.stop)
        self.username_patch = patch.object(admin_auth, "_service_username", return_value="jan")
        self.username_patch.start()
        self.addCleanup(self.username_patch.stop)
        with self.client.session_transaction() as stored_session:
            stored_session["kestro_service_user"] = "jan"

    def test_creates_wifi_profile_and_does_not_return_password(self) -> None:
        response = self.client.post(
            "/api/kestro/network",
            json={
                "type": "wifi",
                "id": "Home Wi-Fi",
                "interface_name": "wlan0",
                "autoconnect": True,
                "ssid": "Home",
                "password": "secure-password",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.service.create_changes["ssid"], "Home")
        self.assertEqual(self.service.create_changes["password"], "secure-password")
        self.assertNotIn("password", response.get_json())

    def test_rejects_invalid_wifi_password_before_creating_profile(self) -> None:
        response = self.client.post(
            "/api/kestro/network",
            json={
                "type": "wifi",
                "ssid": "Home",
                "password": "short",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("Wi-Fi password", response.get_json()["error"])
        self.assertIsNone(self.service.create_changes)


class StubNetworkService:
    def __init__(self) -> None:
        self.create_changes = None

    async def create_connection(self, **changes):
        self.create_changes = changes
        return {
            "path": "/org/freedesktop/NetworkManager/Settings/2",
            "active": False,
            "id": changes["connection_name"] or changes["ssid"],
            "uuid": "new-uuid",
            "type": "802-11-wireless",
            "interface_name": changes["interface_name"],
            "autoconnect": changes["autoconnect"],
            "ipv4_method": "auto",
        }


if __name__ == "__main__":
    unittest.main()
