import ipaddress
import struct
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from kestro_iot import zeroconf_service


class ActiveInterfaceTests(unittest.TestCase):
    def test_selects_only_active_non_loopback_interfaces(self) -> None:
        adapters = [
            SimpleNamespace(
                name="lo",
                ips=[SimpleNamespace(ip="127.0.0.1")],
            ),
            SimpleNamespace(
                name="end0",
                ips=[
                    SimpleNamespace(ip="192.0.2.10"),
                    SimpleNamespace(ip=("fe80::1", 0, 0, 2)),
                ],
            ),
            SimpleNamespace(
                name="wlan0",
                ips=[SimpleNamespace(ip="192.0.2.11")],
            ),
        ]
        flags = {"end0": 0x1, "wlan0": 0}

        def fake_ioctl(_fd, _request, ifreq):
            name = ifreq[:16].split(b"\0", 1)[0].decode()
            return ifreq[:16] + struct.pack("H", flags[name]) + ifreq[18:]

        with patch.object(
            zeroconf_service.ifaddr,
            "get_adapters",
            return_value=adapters,
        ), patch.object(
            zeroconf_service.fcntl,
            "ioctl",
            side_effect=fake_ioctl,
        ), patch.object(
            zeroconf_service.socket,
            "if_nametoindex",
            return_value=2,
        ):
            interfaces, addresses = zeroconf_service._active_interfaces()

        self.assertEqual(set(interfaces), {"192.0.2.10", 2})
        self.assertEqual(
            set(addresses),
            {
                ipaddress.ip_address("192.0.2.10").packed,
                ipaddress.ip_address("fe80::1").packed,
            },
        )


class ZeroconfPublisherTests(unittest.TestCase):
    def test_publishes_http_service_on_the_requested_port(self) -> None:
        class FakeServiceInfo:
            def __init__(self, type_, name, **kwargs):
                self.type = type_
                self.name = name
                self.kwargs = kwargs

        class FakeZeroconf:
            instance = None

            def __init__(self, **kwargs):
                self.kwargs = kwargs
                self.registered = None
                self.closed = False
                type(self).instance = self

            def register_service(self, service_info):
                self.registered = service_info

            def unregister_service(self, _service_info):
                pass

            def close(self):
                self.closed = True

        with patch.object(
            zeroconf_service,
            "_active_interfaces",
            return_value=(["192.0.2.10"], [ipaddress.ip_address("192.0.2.10").packed]),
        ), patch.object(
            zeroconf_service,
            "Zeroconf",
            FakeZeroconf,
        ), patch.object(
            zeroconf_service,
            "ServiceInfo",
            FakeServiceInfo,
        ), patch.object(
            zeroconf_service.socket,
            "gethostname",
            return_value="kestro-test",
        ):
            publisher = zeroconf_service.ZeroconfPublisher(port=8123)
            registered = FakeZeroconf.instance.registered
            publisher.close()

        self.assertEqual(registered.type, "_http._tcp.local.")
        self.assertEqual(registered.name, "Kestro IoT kestro-test._http._tcp.local.")
        self.assertEqual(registered.kwargs["port"], 8123)
        self.assertEqual(
            registered.kwargs["addresses"],
            [ipaddress.ip_address("192.0.2.10").packed],
        )
        self.assertTrue(FakeZeroconf.instance.closed)
