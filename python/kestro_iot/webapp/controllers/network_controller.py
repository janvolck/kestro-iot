import asyncio
import ipaddress
import logging
from typing import Optional

from flask import Blueprint, Response, abort, jsonify, request, session
from ..dashboard_events import TOPIC_NETWORK, publish_dashboard_event

from ..admin_auth import authenticate_service_user, require_service_user_session
from ...network import NetworkService

network_service: Optional[NetworkService] = None
logger = logging.getLogger(__name__)

api = Blueprint("kestro_network", __name__, url_prefix="/api/kestro")


def _get_network_service() -> NetworkService:
    service = network_service
    if service is None:
        abort(500)
    assert service is not None
    return service


def _json_error(message: str, status_code: int) -> Response:
    response = jsonify(error=message)
    response.status_code = status_code
    return response


def _parse_ipv4_address(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string")
    if not value.strip():
        return ""
    try:
        return str(ipaddress.IPv4Address(value.strip()))
    except ipaddress.AddressValueError as error:
        raise ValueError(f"{field} must be a valid IPv4 address") from error


def _parse_ipv4_prefix(value: object) -> Optional[int]:
    if not isinstance(value, str):
        raise ValueError("Subnet/CIDR must be a string")
    prefix = value.strip()
    if not prefix:
        return None
    if prefix.startswith("/"):
        prefix = prefix[1:]
    try:
        if prefix.isdecimal():
            prefix_length = int(prefix)
            if 0 <= prefix_length <= 32:
                return prefix_length
        else:
            return ipaddress.IPv4Network(f"0.0.0.0/{prefix}").prefixlen
    except ValueError as error:
        raise ValueError("Subnet/CIDR must be a prefix from 0 to 32 or a valid netmask") from error
    raise ValueError("Subnet/CIDR must be a prefix from 0 to 32 or a valid netmask")


def _parse_ipv4_profile_options(changes: dict) -> dict:
    ipv4_method = changes.get("ipv4_method", "auto")
    if not isinstance(ipv4_method, str) or ipv4_method not in {
        "auto",
        "manual",
        "link-local",
        "disabled",
        "shared",
    }:
        raise ValueError("Unsupported IPv4 method")

    ipv4_address = _parse_ipv4_address(changes.get("ipv4_address", ""), "IPv4 address")
    ipv4_prefix = _parse_ipv4_prefix(changes.get("ipv4_prefix", ""))
    ipv4_gateway = _parse_ipv4_address(changes.get("ipv4_gateway", ""), "Gateway")
    range_start = _parse_ipv4_address(
        changes.get("shared_dhcp_range_start", ""),
        "DHCP range start",
    )
    range_end = _parse_ipv4_address(
        changes.get("shared_dhcp_range_end", ""),
        "DHCP range end",
    )

    uses_static_ipv4 = ipv4_method in {"manual", "shared"}
    if ipv4_method == "manual" and (not ipv4_address or ipv4_prefix is None):
        raise ValueError("Manual IPv4 requires an address and subnet/CIDR")
    if bool(ipv4_address) != (ipv4_prefix is not None):
        raise ValueError("IPv4 address and subnet/CIDR must be provided together")
    if ipv4_gateway and not ipv4_address:
        raise ValueError("A gateway requires an IPv4 address and subnet/CIDR")
    if (range_start or range_end) and ipv4_method != "shared":
        raise ValueError("A DHCP range can only be set for the shared IPv4 method")
    if not uses_static_ipv4 and any((ipv4_address, ipv4_gateway)):
        raise ValueError("Static IPv4 settings require the manual or shared method")

    network = None
    if ipv4_address and ipv4_prefix is not None:
        network = ipaddress.IPv4Network(f"{ipv4_address}/{ipv4_prefix}", strict=False)
        if ipv4_gateway and (
            ipaddress.IPv4Address(ipv4_gateway) not in network
            or ipv4_gateway == ipv4_address
        ):
            raise ValueError("Gateway must be a different address within the IPv4 subnet")

    if bool(range_start) != bool(range_end):
        raise ValueError("Both DHCP range start and end are required")
    if range_start:
        if network is None:
            raise ValueError("A custom DHCP range requires an IPv4 address and subnet/CIDR")
        start = ipaddress.IPv4Address(range_start)
        end = ipaddress.IPv4Address(range_end)
        reserved_addresses = {
            network.network_address,
            network.broadcast_address,
            ipaddress.IPv4Address(ipv4_address),
        }
        if ipv4_gateway:
            reserved_addresses.add(ipaddress.IPv4Address(ipv4_gateway))
        if (
            start not in network
            or end not in network
            or start in reserved_addresses
            or end in reserved_addresses
            or start > end
            or start <= ipaddress.IPv4Address(ipv4_address) <= end
            or ipv4_gateway
            and start <= ipaddress.IPv4Address(ipv4_gateway) <= end
        ):
            raise ValueError(
                "DHCP range must be ordered within the subnet and exclude network, "
                "broadcast, gateway, and interface addresses"
            )

    return {
        "ipv4_method": ipv4_method,
        "ipv4_address": ipv4_address,
        "ipv4_prefix": ipv4_prefix,
        "ipv4_gateway": ipv4_gateway,
        "shared_dhcp_range_start": range_start,
        "shared_dhcp_range_end": range_end,
    }


@api.route("/network", methods=["GET", "POST"])
def network_connections() -> Response:
    if request.method == "POST":
        return create_network_connection()

    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_network_service()
    try:
        connections = asyncio.run(service.connections())
        return jsonify(connections)
    except Exception as error:
        logger.warning(
            "Could not retrieve NetworkManager connections: %s",
            error,
            exc_info=True,
        )
        abort(503, description=f"NetworkManager unavailable: {error}")


@api.route("/network/status")
def network_connections_status() -> Response:
    service = _get_network_service()
    try:
        connections = asyncio.run(service.connections())
        statuses = []
        for connection in connections:
            monitored_interface = service.monitored_interface(
                connection["interface_name"]
            )
            statuses.append({
                "id": connection["id"],
                "uuid": connection["uuid"],
                "type": connection["type"],
                "interface_name": connection["interface_name"],
                "active": connection["active"],
                "ip_addresses": connection["ip_addresses"],
                "monitor_name": (
                    monitored_interface["name"] if monitored_interface else None
                ),
            })
        return jsonify(statuses)
    except Exception as error:
        logger.warning(
            "Could not retrieve NetworkManager connection status: %s",
            error,
            exc_info=True,
        )
        abort(503, description=f"NetworkManager unavailable: {error}")


@api.route("/network/<string:uuid>/activate", methods=["POST"])
def activate_network_connection(uuid: str) -> Response:
    service = _get_network_service()
    try:
        asyncio.run(service.activate_connection(uuid))
        logger.info("Activated NetworkManager connection %s", uuid)
        publish_dashboard_event(TOPIC_NETWORK)
        return jsonify(active=True)
    except Exception as error:
        logger.warning(
            "Could not activate NetworkManager connection %s: %s",
            uuid,
            error,
            exc_info=True,
        )
        response = jsonify(error=f"Could not activate connection: {error}")
        response.status_code = 503
        return response


@api.route("/network/<string:uuid>")
def network_connection(uuid: str) -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_network_service()
    try:
        connection = asyncio.run(service.connection(uuid))
        publish_dashboard_event(TOPIC_NETWORK)
        return jsonify(connection)
    except Exception as error:
        logger.warning(
            "Could not retrieve NetworkManager connection %s: %s",
            uuid,
            error,
            exc_info=True,
        )
        abort(404 if "Unknown" in str(error) else 503, description=str(error))


@api.route("/network/<string:uuid>", methods=["PUT"])
def update_network_connection(uuid: str) -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_network_service()
    changes = request.get_json(silent=True)
    if not isinstance(changes, dict):
        logger.warning("Rejected NetworkManager update with a non-object body")
        abort(400, description="A JSON object with connection changes is required")

    allowed = {
        "id",
        "interface_name",
        "autoconnect",
        "ssid",
        "password",
        "ipv4_method",
        "ipv4_address",
        "ipv4_prefix",
        "ipv4_gateway",
        "shared_dhcp_range_start",
        "shared_dhcp_range_end",
    }
    unknown = set(changes) - allowed
    if unknown:
        logger.warning("Rejected NetworkManager update with unsupported fields: %s", sorted(unknown))
        abort(400, description=f"Unsupported fields: {', '.join(sorted(unknown))}")

    for field in ("id", "interface_name", "ssid", "password"):
        if field in changes and not isinstance(changes[field], str):
            return _json_error(f"{field} must be a string", 400)
    if "ssid" in changes:
        ssid = changes["ssid"]
        if not ssid or len(ssid.encode("utf-8")) > 32:
            return _json_error("Wi-Fi SSID must contain between 1 and 32 UTF-8 bytes", 400)
    if "password" in changes:
        password = changes["password"]
        password_bytes = password.encode("utf-8")
        if password and not (
            8 <= len(password_bytes) <= 63
            or len(password_bytes) == 64
            and all(character in "0123456789abcdefABCDEF" for character in password)
        ):
            return _json_error(
                "Wi-Fi password must be 8–63 characters or a 64-digit hexadecimal key",
                400,
            )
    ipv4_fields = {
        "ipv4_method",
        "ipv4_address",
        "ipv4_prefix",
        "ipv4_gateway",
        "shared_dhcp_range_start",
        "shared_dhcp_range_end",
    }
    if ipv4_fields.intersection(changes):
        try:
            changes.update(_parse_ipv4_profile_options(changes))
        except ValueError as error:
            return _json_error(str(error), 400)

    try:
        connection = asyncio.run(service.update_connection(uuid, changes))
        logger.info("Updated NetworkManager connection %s", uuid)
        publish_dashboard_event(TOPIC_NETWORK)
        return jsonify(connection)
    except ValueError as error:
        logger.warning("Rejected invalid NetworkManager update for %s: %s", uuid, error)
        return _json_error(str(error), 400)
    except Exception as error:
        logger.warning(
            "Could not update NetworkManager connection %s: %s",
            uuid,
            error,
            exc_info=True,
        )
        response = jsonify(error=f"Could not update connection: {error}")
        response.status_code = 503
        return response


@api.route("/network/<string:uuid>", methods=["DELETE"])
def delete_network_connection(uuid: str) -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_network_service()
    try:
        logger.debug("Deleting NetworkManager connection %s", uuid)
        asyncio.run(service.delete_connection(uuid))
        logger.info("Deleted NetworkManager connection %s", uuid)
        publish_dashboard_event(TOPIC_NETWORK)
        return Response(status=204)
    except Exception as error:
        logger.warning(
            "Could not delete NetworkManager connection %s: %s",
            uuid,
            error,
            exc_info=True,
        )
        response = jsonify(error=f"Could not delete connection: {error}")
        response.status_code = 503
        return response


def create_network_connection() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    changes = request.get_json(silent=True)
    if not isinstance(changes, dict):
        return _json_error("A JSON object with connection settings is required", 400)

    allowed = {
        "type",
        "id",
        "interface_name",
        "autoconnect",
        "ssid",
        "password",
        "ipv4_method",
        "ipv4_address",
        "ipv4_prefix",
        "ipv4_gateway",
        "shared_dhcp_range_start",
        "shared_dhcp_range_end",
    }
    unknown = set(changes) - allowed
    if unknown:
        return _json_error(f"Unsupported fields: {', '.join(sorted(unknown))}", 400)

    connection_type = changes.get("type")
    connection_name = changes.get("id", "")
    interface_name = changes.get("interface_name", "")
    autoconnect = changes.get("autoconnect", True)
    ssid = changes.get("ssid", "")
    password = changes.get("password", "")

    if not isinstance(connection_type, str) or connection_type not in {"wifi", "ethernet"}:
        return _json_error("Connection type must be Wi-Fi or Ethernet", 400)
    if not isinstance(connection_name, str) or not isinstance(interface_name, str):
        return _json_error("Connection name and interface name must be strings", 400)
    if not isinstance(autoconnect, bool):
        return _json_error("Connect automatically must be a boolean", 400)

    if connection_type == "wifi":
        if not isinstance(ssid, str) or not ssid or len(ssid.encode("utf-8")) > 32:
            return _json_error("Wi-Fi SSID must contain between 1 and 32 UTF-8 bytes", 400)
        if not isinstance(password, str):
            return _json_error("Wi-Fi password must be a string", 400)
        password_bytes = password.encode("utf-8")
        if password and not (
            8 <= len(password_bytes) <= 63
            or len(password_bytes) == 64
            and all(character in "0123456789abcdefABCDEF" for character in password)
        ):
            return _json_error(
                "Wi-Fi password must be 8–63 characters or a 64-digit hexadecimal key",
                400,
            )
    elif ssid or password:
        return _json_error("SSID and password are only supported for Wi-Fi connections", 400)

    try:
        ipv4_options = _parse_ipv4_profile_options(changes)
    except ValueError as error:
        return _json_error(str(error), 400)

    service = _get_network_service()
    try:
        connection = asyncio.run(
            service.create_connection(
                connection_type=connection_type,
                connection_name=connection_name,
                interface_name=interface_name,
                autoconnect=autoconnect,
                ssid=ssid,
                password=password,
                **ipv4_options,
            )
        )
        logger.info("Created NetworkManager connection %s", connection["uuid"])
        response = jsonify(connection)
        response.status_code = 201
        return response
    except Exception as error:
        logger.warning(
            "Could not create NetworkManager %s connection: %s",
            connection_type,
            error,
            exc_info=True,
        )
        return _json_error(f"Could not create connection: {error}", 503)


@api.route("/network/auth", methods=["POST"])
def network_admin_auth() -> Response:
    logger.debug("Network administration login requested")
    auth_error = authenticate_service_user()
    if auth_error is not None:
        return auth_error
    logger.info("Network administration login succeeded")
    return Response(status=204)


@api.route("/network/session")
def network_admin_session() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        response = auth_error
    else:
        response = Response(status=204)
    response.headers["Cache-Control"] = "no-store"
    return response


@api.route("/network/logout", methods=["POST"])
def network_admin_logout() -> Response:
    session.clear()
    logger.info("Network administration session ended")
    return Response(status=204)
