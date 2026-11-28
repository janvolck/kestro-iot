import asyncio
from typing import Optional

from flask import Blueprint, Response, abort, jsonify
from flask import request

from ...peripherals.peripheral_service import PeripheralService

peripheral_service: Optional[PeripheralService] = None

api = Blueprint("kestro_peripherals", __name__, url_prefix="/api/kestro/peripherals")


def _get_peripheral_service() -> PeripheralService:
    service = peripheral_service
    if service is None:
        abort(500)
    return service


@api.route("/gpios")
def gpios_status() -> Response:
    service = _get_peripheral_service()
    return jsonify(service.gpio().status())


@api.route("/gpios/<string:pin_id>")
def gpio_pin_status(pin_id: str) -> Response:
    service = _get_peripheral_service()
    return jsonify(service.gpio().get_pin_state(pin_id))


@api.route("/gpios/<string:pin_id>/on", methods=["POST"])
def on(pin_id: str) -> tuple[str, int]:
    service = _get_peripheral_service()
    service.gpio().enable(pin_id)
    return ("", 204)


@api.route("/gpios/<string:pin_id>/off", methods=["POST"])
def off(pin_id: str) -> tuple[str, int]:
    service = _get_peripheral_service()
    service.gpio().disable(pin_id)
    return ("", 204)


@api.route("/gpios/<string:pin_id>/toggle", methods=["POST"])
def toggle(pin_id: str) -> tuple[str, int]:
    service = _get_peripheral_service()
    service.gpio().toggle(pin_id)
    return ("", 204)


@api.route("/sensors")
def sensors_status() -> Response:
    service = _get_peripheral_service()

    if not service.sensors():
        abort(404)

    return jsonify(service.sensors().status())


@api.route("/summary")
def peripherals_summary() -> Response:
    service = _get_peripheral_service()
    return jsonify(
        gpio=service.gpio().configured_devices(),
        sensors=service.sensors().configured_devices(),
        displays=service.displays().configured_devices(),
    )


@api.route("/network")
def network_connections() -> Response:
    service = _get_peripheral_service()
    try:
        connections = asyncio.run(service.network().connections())
        return jsonify(connections)
    except Exception as error:
        abort(503, description=f"NetworkManager unavailable: {error}")


@api.route("/network/<string:uuid>")
def network_connection(uuid: str) -> Response:
    service = _get_peripheral_service()
    try:
        connection = asyncio.run(service.network().connection(uuid))
        return jsonify(connection)
    except Exception as error:
        abort(404 if "Unknown" in str(error) else 503, description=str(error))


@api.route("/network/<string:uuid>", methods=["PUT"])
def update_network_connection(uuid: str) -> Response:
    service = _get_peripheral_service()
    changes = request.get_json(silent=True)
    if not isinstance(changes, dict):
        abort(400, description="A JSON object with connection changes is required")

    allowed = {"id", "interface_name", "autoconnect", "ipv4_method"}
    unknown = set(changes) - allowed
    if unknown:
        abort(400, description=f"Unsupported fields: {', '.join(sorted(unknown))}")

    try:
        connection = asyncio.run(service.network().update_connection(uuid, changes))
        return jsonify(connection)
    except Exception as error:
        abort(503, description=f"Could not update connection: {error}")


@api.route("/network/<string:uuid>", methods=["DELETE"])
def delete_network_connection(uuid: str) -> tuple[str, int]:
    service = _get_peripheral_service()
    try:
        asyncio.run(service.network().delete_connection(uuid))
        return ("", 204)
    except Exception as error:
        abort(503, description=f"Could not delete connection: {error}")

