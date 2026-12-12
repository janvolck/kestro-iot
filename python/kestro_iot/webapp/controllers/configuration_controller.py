import logging
from typing import Optional, Protocol

from flask import Blueprint, Response, abort, jsonify, request
from ..dashboard_events import TOPIC_CONFIGURATION, TOPIC_NETWORK, TOPIC_PERIPHERALS, publish_dashboard_event

from ..admin_auth import require_service_user_session
from ...configuration.configuration_service import (
    ConfigurationFileError,
    ConfigurationService,
    ConfigurationValidationError,
)

logger = logging.getLogger(__name__)
configuration_service: Optional[ConfigurationService] = None


class NetworkInterfaceMonitor(Protocol):
    def set_monitored_interfaces(self, interfaces: list[dict[str, str]]) -> None:
        ...


network_service: Optional[NetworkInterfaceMonitor] = None

api = Blueprint("kestro_configuration", __name__, url_prefix="/api/kestro")


def _get_configuration_service() -> ConfigurationService:
    service = configuration_service
    if service is None:
        abort(500)
    return service


def _get_network_service() -> NetworkInterfaceMonitor:
    service = network_service
    if service is None:
        abort(500)
    return service


def _sync_network_interfaces(interfaces: list[dict[str, str]]) -> None:
    _get_network_service().set_monitored_interfaces(interfaces)


@api.route("/configuration/peripherals", methods=["GET"])
def get_peripheral_configuration() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    try:
        configuration = _get_configuration_service().get_configuration()
        logger.debug("Loaded peripheral configuration for administration")
        return jsonify(configuration)
    except ConfigurationFileError as error:
        logger.warning("Could not read peripheral configuration: %s", error, exc_info=True)
        abort(500, description=str(error))


@api.route("/configuration/peripherals/summary", methods=["GET"])
def get_public_peripheral_summary() -> Response:
    try:
        summary = _get_configuration_service().get_public_summary()
        logger.debug("Loaded public peripheral configuration summary")
        return jsonify(summary)
    except ConfigurationFileError as error:
        logger.warning(
            "Could not read peripheral configuration summary: %s",
            error,
            exc_info=True,
        )
        abort(500, description=str(error))


@api.route("/configuration/peripherals", methods=["PUT"])
def save_peripheral_configuration() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        logger.warning("Rejected peripheral configuration save with a non-object body")
        abort(400, description="A JSON object with peripheral configuration is required.")

    try:
        _get_configuration_service().save_configuration(payload)
        logger.info("Peripheral configuration saved")
        publish_dashboard_event(TOPIC_CONFIGURATION)
        publish_dashboard_event(TOPIC_PERIPHERALS)
        return jsonify(status="saved", restart_required=True)
    except ConfigurationValidationError as error:
        logger.warning("Rejected invalid peripheral configuration: %s", error)
        abort(400, description=str(error))
    except ConfigurationFileError as error:
        logger.warning("Could not save peripheral configuration: %s", error, exc_info=True)
        abort(500, description=str(error))


@api.route("/configuration/network/interfaces", methods=["GET"])
def get_monitored_network_interfaces() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    try:
        interfaces = _get_configuration_service().get_network_interfaces()
        return jsonify(interfaces)
    except ConfigurationFileError as error:
        logger.warning("Could not read monitored network interfaces: %s", error, exc_info=True)
        abort(500, description=str(error))


@api.route("/configuration/network/interfaces", methods=["POST"])
def add_monitored_network_interface() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    try:
        interfaces = _get_configuration_service().add_network_interface(
            request.get_json(silent=True)
        )
        _sync_network_interfaces(interfaces)
        logger.info("Added monitored network interface")
        publish_dashboard_event(TOPIC_NETWORK)
        return jsonify(interfaces)
    except ConfigurationValidationError as error:
        logger.warning("Rejected invalid monitored network interface: %s", error)
        abort(400, description=str(error))
    except ConfigurationFileError as error:
        logger.warning("Could not add monitored network interface: %s", error, exc_info=True)
        abort(500, description=str(error))


@api.route(
    "/configuration/network/interfaces/<string:interface_id>",
    methods=["PUT", "DELETE"],
)
def update_monitored_network_interface(interface_id: str) -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error

    try:
        service = _get_configuration_service()
        if request.method == "PUT":
            interfaces = service.rename_network_interface(
                interface_id,
                request.get_json(silent=True),
            )
            logger.info("Renamed monitored network interface %s", interface_id)
        else:
            interfaces = service.remove_network_interface(interface_id)
            logger.info("Removed monitored network interface %s", interface_id)
        _sync_network_interfaces(interfaces)
        publish_dashboard_event(TOPIC_NETWORK)
        return jsonify(interfaces)
    except ConfigurationValidationError as error:
        logger.warning("Rejected monitored network interface update: %s", error)
        abort(400, description=str(error))
    except ConfigurationFileError as error:
        logger.warning("Could not update monitored network interface: %s", error, exc_info=True)
        abort(500, description=str(error))
