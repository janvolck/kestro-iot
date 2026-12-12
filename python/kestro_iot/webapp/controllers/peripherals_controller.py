import logging
from typing import Optional

from flask import Blueprint, Response, abort, jsonify

from ..admin_auth import require_service_user_session
from ..dashboard_events import TOPIC_LOGS, TOPIC_PERIPHERALS, publish_dashboard_event
from ...log_buffer import clear_application_logs, get_application_logs
from ...peripherals.peripheral_service import PeripheralService

peripheral_service: Optional[PeripheralService] = None
logger = logging.getLogger(__name__)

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
def on(pin_id: str) -> Response:
    service = _get_peripheral_service()
    service.gpio().enable(pin_id)
    publish_dashboard_event(TOPIC_PERIPHERALS)
    return Response(status=204)


@api.route("/gpios/<string:pin_id>/off", methods=["POST"])
def off(pin_id: str) -> Response:
    service = _get_peripheral_service()
    service.gpio().disable(pin_id)
    publish_dashboard_event(TOPIC_PERIPHERALS)
    return Response(status=204)


@api.route("/gpios/<string:pin_id>/toggle", methods=["POST"])
def toggle(pin_id: str) -> Response:
    service = _get_peripheral_service()
    gpio = service.gpio()
    if not gpio.has_output(pin_id):
        abort(404)
    gpio.toggle(pin_id)
    publish_dashboard_event(TOPIC_PERIPHERALS)
    return Response(status=204)


@api.route("/sensors")
def sensors_status() -> Response:
    service = _get_peripheral_service()

    if not service.sensors():
        abort(404)

    return jsonify(service.sensors().status())


@api.route("/displays")
def displays_status() -> Response:
    service = _get_peripheral_service()
    return jsonify(service.displays().status())


@api.route("/display-properties")
def display_properties() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    service = _get_peripheral_service()
    return jsonify(service.display_properties())


@api.route("/summary")
def peripherals_summary() -> Response:
    service = _get_peripheral_service()
    return jsonify(
        gpio=service.gpio().configured_devices(),
        sensors=service.sensors().configured_devices(),
        displays=service.displays().configured_devices(),
        hardware_permission_errors=service.hardware_permission_errors(),
    )


@api.route("/logs")
def application_logs() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error
    return jsonify(logs=get_application_logs())


@api.route("/logs", methods=["DELETE"])
def clear_application_log_buffer() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error
    clear_application_logs()
    publish_dashboard_event(TOPIC_LOGS)
    return Response(status=204)


@api.route("/logs/raw")
def application_logs_raw() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    entries = get_application_logs()
    content = "\n".join(
        f"{entry['timestamp']} {entry['level']} [{entry['category']}] "
        f"{entry['logger']}: {entry['message']}"
        for entry in entries
    )
    if not content:
        content = "No application logs recorded."
    return Response(
        f"{content}\n",
        mimetype="text/plain",
        headers={"Content-Disposition": 'inline; filename="kestro-iot.log"'},
    )

