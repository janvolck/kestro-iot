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

    async def get_connection_by_uuid(self, _uuid):
        return "/org/freedesktop/NetworkManager/Settings/2"

    async def add_connection(self, profile):
        self.profile = profile
        FakeSettings.profile = profile
        return "/org/freedesktop/NetworkManager/Settings/2"


class FakeEditableConnection:
    profile = {}

    def __init__(self, _path, _bus):
        pass

    async def get_settings(self):
        return type(self).profile

    async def get_secrets(self, _setting_name):
        return {
            "802-11-wireless-security": {
                "psk": ("s", "old-password"),
            }
        }

    async def update(self, profile):
        type(self).profile = profile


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

    def test_creates_manual_ipv4_profile(self) -> None:
        _, profile = self.create_service_profile(
            connection_type="ethernet",
            connection_name="Manual network",
            interface_name="eth0",
            autoconnect=True,
            ipv4_method="manual",
            ipv4_address="192.0.2.10",
            ipv4_prefix=24,
            ipv4_gateway="192.0.2.1",
        )

        self.assertEqual(profile["ipv4"]["method"], ("s", "manual"))
        self.assertEqual(
            profile["ipv4"]["address-data"],
            (
                "aa{sv}",
                [{
                    "address": ("s", "192.0.2.10"),
                    "prefix": ("u", 24),
                }],
            ),
        )
        self.assertEqual(profile["ipv4"]["gateway"], ("s", "192.0.2.1"))

    def test_creates_shared_profile_with_custom_dhcp_range(self) -> None:
        _, profile = self.create_service_profile(
            connection_type="ethernet",
            connection_name="Shared network",
            interface_name="eth0",
            autoconnect=True,
            ipv4_method="shared",
            ipv4_address="192.0.2.1",
            ipv4_prefix=24,
            shared_dhcp_range_start="192.0.2.100",
            shared_dhcp_range_end="192.0.2.200",
        )

        self.assertEqual(profile["ipv4"]["method"], ("s", "shared"))
        self.assertEqual(
            profile["ipv4"]["shared-dhcp-range"],
            ("s", "192.0.2.100,192.0.2.200"),
        )

    def test_updates_wifi_ssid_password_and_ipv4_profile(self) -> None:
        FakeEditableConnection.profile = {
            "connection": {
                "id": ("s", "Old Wi-Fi"),
                "uuid": ("s", "home-uuid"),
                "type": ("s", "802-11-wireless"),
                "security": ("s", "802-11-wireless-security"),
            },
            "802-11-wireless": {"ssid": ("ay", b"Old SSID")},
            "802-11-wireless-security": {
                "key-mgmt": ("s", "wpa-psk"),
                "psk": ("s", "old-password"),
            },
            "ipv4": {"method": ("s", "shared")},
        }
        with patch.object(
            network_service_module.sdbus,
            "sd_bus_open_system",
            side_effect=[FakeBus(), FakeBus()],
        ), patch.object(
            network_service_module,
            "NetworkManagerSettings",
            FakeSettings,
        ), patch.object(
            network_service_module,
            "NetworkConnectionSettings",
            FakeEditableConnection,
        ):
            service = NetworkService()
            connection = asyncio.run(service.update_connection(
                "home-uuid",
                {
                    "id": "Home Wi-Fi",
                    "ssid": "New SSID",
                    "password": "new-password",
                    "ipv4_method": "manual",
                    "ipv4_address": "192.0.2.10",
                    "ipv4_prefix": 24,
                    "ipv4_gateway": "192.0.2.1",
                    "shared_dhcp_range_start": "",
                    "shared_dhcp_range_end": "",
                },
            ))
            del service

        profile = FakeEditableConnection.profile
        self.assertEqual(profile["802-11-wireless"]["ssid"], ("ay", b"New SSID"))
        self.assertEqual(
            profile["802-11-wireless-security"]["psk"],
            ("s", "new-password"),
        )
        self.assertEqual(profile["ipv4"]["method"], ("s", "manual"))
        self.assertEqual(profile["ipv4"]["gateway"], ("s", "192.0.2.1"))
        self.assertNotIn("shared-dhcp-range", profile["ipv4"])
        self.assertEqual(connection["ssid"], "New SSID")
        self.assertEqual(connection["ipv4_address"], "192.0.2.10")
        self.assertNotIn("new-password", str(connection))

    def test_keeps_existing_wifi_password_when_edit_password_is_blank(self) -> None:
        FakeEditableConnection.profile = {
            "connection": {
                "id": ("s", "Home Wi-Fi"),
                "uuid": ("s", "home-uuid"),
                "type": ("s", "802-11-wireless"),
                "security": ("s", "802-11-wireless-security"),
            },
            "802-11-wireless": {"ssid": ("ay", b"Home")},
            "802-11-wireless-security": {"key-mgmt": ("s", "wpa-psk")},
            "ipv4": {"method": ("s", "auto")},
        }
        with patch.object(
            network_service_module.sdbus,
            "sd_bus_open_system",
            side_effect=[FakeBus(), FakeBus()],
        ), patch.object(
            network_service_module,
            "NetworkManagerSettings",
            FakeSettings,
        ), patch.object(
            network_service_module,
            "NetworkConnectionSettings",
            FakeEditableConnection,
        ):
            service = NetworkService()
            asyncio.run(service.update_connection(
                "home-uuid",
                {"ssid": "Renamed Wi-Fi", "password": ""},
            ))
            del service

        self.assertEqual(
            FakeEditableConnection.profile["802-11-wireless-security"]["psk"],
            ("s", "old-password"),
        )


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

    def test_creates_shared_connection_with_custom_ipv4_settings(self) -> None:
        response = self.client.post(
            "/api/kestro/network",
            json={
                "type": "ethernet",
                "id": "Shared network",
                "interface_name": "eth0",
                "ipv4_method": "shared",
                "ipv4_address": "192.0.2.1",
                "ipv4_prefix": "24",
                "shared_dhcp_range_start": "192.0.2.100",
                "shared_dhcp_range_end": "192.0.2.200",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.service.create_changes["ipv4_method"], "shared")
        self.assertEqual(self.service.create_changes["ipv4_prefix"], 24)
        self.assertEqual(
            self.service.create_changes["shared_dhcp_range_start"],
            "192.0.2.100",
        )

    def test_rejects_dhcp_range_that_includes_network_address(self) -> None:
        response = self.client.post(
            "/api/kestro/network",
            json={
                "type": "ethernet",
                "ipv4_method": "shared",
                "ipv4_address": "192.0.2.1",
                "ipv4_prefix": "24",
                "shared_dhcp_range_start": "192.0.2.0",
                "shared_dhcp_range_end": "192.0.2.200",
            },
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("DHCP range", response.get_json()["error"])
        self.assertIsNone(self.service.create_changes)

    def test_updates_wifi_connection_settings(self) -> None:
        response = self.client.put(
            "/api/kestro/network/home-uuid",
            json={
                "id": "Home Wi-Fi",
                "interface_name": "wlan0",
                "autoconnect": True,
                "ssid": "New SSID",
                "password": "new-password",
                "ipv4_method": "manual",
                "ipv4_address": "192.0.2.10",
                "ipv4_prefix": "24",
                "ipv4_gateway": "192.0.2.1",
                "shared_dhcp_range_start": "",
                "shared_dhcp_range_end": "",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.service.update_changes[0], "home-uuid")
        self.assertEqual(self.service.update_changes[1]["ssid"], "New SSID")
        self.assertEqual(self.service.update_changes[1]["ipv4_prefix"], 24)


class StubNetworkService:
    def __init__(self) -> None:
        self.create_changes = None
        self.update_changes = None

    async def create_connection(self, **changes):
        self.create_changes = changes
        return {
            "path": "/org/freedesktop/NetworkManager/Settings/2",
            "active": False,
            "id": changes["connection_name"] or changes["ssid"],
            "uuid": "new-uuid",
            "type": "802-11-wireless" if changes["connection_type"] == "wifi" else "802-3-ethernet",
            "interface_name": changes["interface_name"],
            "autoconnect": changes["autoconnect"],
            "ipv4_method": changes["ipv4_method"],
        }

    async def update_connection(self, uuid, changes):
        self.update_changes = (uuid, changes)
        return {
            "path": "/org/freedesktop/NetworkManager/Settings/2",
            "active": False,
            "id": changes["id"],
            "uuid": uuid,
            "type": "802-11-wireless",
            "interface_name": changes["interface_name"],
            "autoconnect": changes["autoconnect"],
            "ssid": changes["ssid"],
            "ipv4_method": changes["ipv4_method"],
            "ipv4_address": changes["ipv4_address"],
            "ipv4_prefix": str(changes["ipv4_prefix"]),
            "ipv4_gateway": changes["ipv4_gateway"],
            "shared_dhcp_range_start": changes["shared_dhcp_range_start"],
            "shared_dhcp_range_end": changes["shared_dhcp_range_end"],
        }

if __name__ == "__main__":
    unittest.main()
