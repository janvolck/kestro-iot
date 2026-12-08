import atexit
import fcntl
import ifaddr
import ipaddress
import logging
import re
import socket
import struct
from threading import Event, Lock, Thread
from typing import List, Optional, Tuple, Union

from zeroconf import IPVersion, ServiceInfo, Zeroconf

logger = logging.getLogger(__name__)

SERVICE_TYPE = "_http._tcp.local."
SERVICE_REFRESH_SECONDS = 30

_SIOCGIFFLAGS = 0x8913
_IFF_UP = 0x1
_IFF_LOOPBACK = 0x8
_IFREQ_SIZE = 256
_IFREQ_NAME_SIZE = 16
_IFREQ_FLAGS_OFFSET = 16


def _interface_flags(interface: str, sock: socket.socket) -> int:
    request = struct.pack(
        f"{_IFREQ_SIZE}s",
        interface.encode("ascii")[: _IFREQ_NAME_SIZE - 1],
    )
    response = fcntl.ioctl(sock.fileno(), _SIOCGIFFLAGS, request)
    return struct.unpack_from("H", response, _IFREQ_FLAGS_OFFSET)[0]


def _active_interfaces() -> Tuple[List[Union[str, int]], List[bytes]]:
    interfaces: set[Union[str, int]] = set()
    addresses: set[bytes] = set()

    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        for adapter in ifaddr.get_adapters():
            if adapter.name == "lo":
                continue

            try:
                flags = _interface_flags(adapter.name, sock)
            except OSError:
                logger.debug(
                    "Network interface %s disappeared during discovery",
                    adapter.name,
                    exc_info=True,
                )
                continue

            if not flags & _IFF_UP or flags & _IFF_LOOPBACK:
                continue

            try:
                interface_index = socket.if_nametoindex(adapter.name)
            except OSError:
                logger.debug(
                    "Could not read the index for network interface %s",
                    adapter.name,
                    exc_info=True,
                )
                continue

            for adapter_ip in adapter.ips:
                raw_address = adapter_ip.ip
                if isinstance(raw_address, tuple):
                    raw_address = raw_address[0]

                address = ipaddress.ip_address(raw_address)
                if address.is_loopback or address.is_unspecified or address.is_multicast:
                    continue

                addresses.add(address.packed)
                if address.version == 4:
                    interfaces.add(address.compressed)
                else:
                    interfaces.add(interface_index)

    return sorted(interfaces, key=str), sorted(addresses)


class ZeroconfPublisher:
    def __init__(self, port: int = 8080) -> None:
        if not 1 <= port <= 65535:
            raise ValueError("HTTP port must be between 1 and 65535")

        self._port = port
        self._lock = Lock()
        self._stop = Event()
        self._thread = Thread(
            target=self._refresh_periodically,
            name="zeroconf-publisher",
            daemon=True,
        )
        self._zeroconf: Optional[Zeroconf] = None
        self._service_info: Optional[ServiceInfo] = None
        self._interfaces: Optional[List[Union[str, int]]] = None
        self._addresses: Optional[List[bytes]] = None

        try:
            self._refresh()
        except OSError:
            logger.exception("Could not start the HTTP zeroconf advertisement")

        self._thread.start()
        atexit.register(self.close)

    def _service_name(self) -> Tuple[str, str]:
        hostname = re.sub(
            r"[^A-Za-z0-9-]+",
            "-",
            socket.gethostname().split(".", 1)[0],
        ).strip("-").lower() or "device"
        return (
            f"Kestro IoT {hostname}.{SERVICE_TYPE}",
            f"{hostname}.local.",
        )

    def _refresh(self) -> None:
        interfaces, addresses = _active_interfaces()

        with self._lock:
            if (
                interfaces == self._interfaces
                and addresses == self._addresses
                and (self._zeroconf is not None or not interfaces)
            ):
                return

            self._unregister_locked()

            if not interfaces or not addresses:
                self._interfaces = interfaces
                self._addresses = addresses
                logger.info("No active non-loopback interfaces for zeroconf")
                return

            service_name, server_name = self._service_name()
            service_info = ServiceInfo(
                SERVICE_TYPE,
                service_name,
                addresses=addresses,
                port=self._port,
                properties={b"path": b"/"},
                server=server_name,
            )
            zeroconf = Zeroconf(
                interfaces=interfaces,
                ip_version=IPVersion.All,
            )
            try:
                zeroconf.register_service(service_info)
            except OSError:
                zeroconf.close()
                raise

            self._zeroconf = zeroconf
            self._service_info = service_info
            self._interfaces = interfaces
            self._addresses = addresses
            logger.info(
                "Advertising HTTP service %s on port %d",
                service_name,
                self._port,
            )

    def _unregister_locked(self) -> None:
        if self._zeroconf is None:
            return

        zeroconf = self._zeroconf
        service_info = self._service_info
        self._zeroconf = None
        self._service_info = None
        try:
            if service_info is not None:
                zeroconf.unregister_service(service_info)
        finally:
            zeroconf.close()

    def _refresh_periodically(self) -> None:
        while not self._stop.wait(SERVICE_REFRESH_SECONDS):
            try:
                self._refresh()
            except OSError:
                logger.exception("Could not refresh the HTTP zeroconf advertisement")

    def close(self) -> None:
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join()

        with self._lock:
            self._unregister_locked()
