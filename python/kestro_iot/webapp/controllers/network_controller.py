import asyncio
import logging
from typing import Optional

from flask import Blueprint, Response, abort, jsonify, request, session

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
        return jsonify([
            {
                "id": connection["id"],
                "uuid": connection["uuid"],
                "type": connection["type"],
                "interface_name": connection["interface_name"],
                "active": connection["active"],
            }
            for connection in connections
        ])
    except Exception as error:
        logger.warning(
            "Could not retrieve NetworkManager connection status: %s",
            error,
            exc_info=True,
        )
        abort(503, description=f"NetworkManager unavailable: {error}")


@api.route("/network/<string:uuid>")
def network_connection(uuid: str) -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_network_service()
    try:
        connection = asyncio.run(service.connection(uuid))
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

    allowed = {"id", "interface_name", "autoconnect", "ipv4_method"}
    unknown = set(changes) - allowed
    if unknown:
        logger.warning("Rejected NetworkManager update with unsupported fields: %s", sorted(unknown))
        abort(400, description=f"Unsupported fields: {', '.join(sorted(unknown))}")

    try:
        connection = asyncio.run(service.update_connection(uuid, changes))
        logger.info("Updated NetworkManager connection %s", uuid)
        return jsonify(connection)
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
