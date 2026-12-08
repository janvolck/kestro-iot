import asyncio
import unittest
from configparser import ConfigParser
from unittest.mock import patch

from flask import Flask

from kestro_iot.network import network_service as network_service_module
from kestro_iot.network.network_service import NetworkService
from kestro_iot.webapp.controllers import network_controller


class FakeBus:
    def close(self) -> None:
        pass


class FakeSettings:
    def __init__(self, _bus):
        pass

    async def get_connection_by_uuid(self, uuid):
        self.uuid = uuid
        return "/org/freedesktop/NetworkManager/Settings/1"


class FakeNetworkManager:
    activated_path = None

    def __init__(self, _bus):
        pass

    async def activate_connection(self, path):
        type(self).activated_path = path
        return "/org/freedesktop/NetworkManager/ActiveConnection/1"


class FakeActiveConnection:
    @property
    def ip4_config(self):
        async def resolve():
            return "/ip4-config"

        return resolve()


class FakeIPv4Config:
    def __init__(self, _path, _bus):
        pass

    @property
    def address_data(self):
        async def resolve():
            return [
                {"address": ("s", "192.0.2.10")},
                {"address": ("s", "192.0.2.10")},
            ]

        return resolve()


class StubNetworkService:
    activated_uuid = None

    def monitored_interface(self, interface_name):
        if interface_name == "wlan0":
            return {"id": "odroidc4.network.wireless", "name": "wifi"}
        return None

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
                "ip_addresses": ["192.168.1.12"],
            }
        ]

    async def activate_connection(self, uuid):
        self.activated_uuid = uuid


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
                    "ip_addresses": ["192.168.1.12"],
                    "monitor_name": "wifi",
                }
            ],
        )

    def test_public_activation_route_activates_the_requested_saved_profile(self) -> None:
        service = StubNetworkService()
        app = Flask(__name__)
        app.register_blueprint(network_controller.api)
        with patch.object(network_controller, "network_service", service):
            response = app.test_client().post(
                "/api/kestro/network/home-uuid/activate",
                json={},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"active": True})
        self.assertEqual(service.activated_uuid, "home-uuid")


class NetworkServiceActivationTests(unittest.TestCase):
    def test_loads_and_replaces_monitored_interfaces(self) -> None:
        with patch.object(
            network_service_module.sdbus,
            "sd_bus_open_system",
            return_value=FakeBus(),
        ):
            service = NetworkService()
            configuration = ConfigParser()
            configuration.read_string(
                "[network]\n"
                "interfaces = odroidc4.network.ethernet\n"
                "\n"
                "[odroidc4.network.ethernet]\n"
                "interface = end0\n"
                "name = lan\n"
            )
            service.load_config(configuration)

            self.assertEqual(
                service.monitored_interface("end0"),
                {"id": "odroidc4.network.ethernet", "name": "lan"},
            )

            service.set_monitored_interfaces([{
                "id": "odroidc4.network.wireless",
                "interface": "wlan0",
                "name": "wifi",
            }])
            self.assertIsNone(service.monitored_interface("end0"))
            self.assertEqual(
                service.monitored_interface("wlan0"),
                {"id": "odroidc4.network.wireless", "name": "wifi"},
            )

    def test_activates_profile_resolved_by_uuid(self) -> None:
        FakeNetworkManager.activated_path = None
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
            "NetworkManager",
            FakeNetworkManager,
        ):
            service = NetworkService()
            active_path = asyncio.run(service.activate_connection("home-uuid"))
            del service

        self.assertEqual(
            FakeNetworkManager.activated_path,
            "/org/freedesktop/NetworkManager/Settings/1",
        )
        self.assertEqual(
            active_path,
            "/org/freedesktop/NetworkManager/ActiveConnection/1",
        )

    def test_reads_unique_ipv4_addresses_for_active_connection(self) -> None:
        with patch.object(
            network_service_module.sdbus,
            "sd_bus_open_system",
            return_value=FakeBus(),
        ), patch.object(
            network_service_module,
            "IPv4Config",
            FakeIPv4Config,
        ):
            service = NetworkService()
            addresses = asyncio.run(
                service._active_connection_ip_addresses(
                    FakeActiveConnection(),
                    FakeBus(),
                )
            )
            del service

        self.assertEqual(addresses, ["192.0.2.10"])
