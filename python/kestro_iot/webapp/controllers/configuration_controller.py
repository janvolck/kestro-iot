import logging
from typing import Optional

from flask import Blueprint, Response, abort, jsonify, request

from ..admin_auth import require_service_user_session
from ...configuration.configuration_service import (
    ConfigurationFileError,
    ConfigurationService,
    ConfigurationValidationError,
)

logger = logging.getLogger(__name__)
configuration_service: Optional[ConfigurationService] = None

api = Blueprint("kestro_configuration", __name__, url_prefix="/api/kestro")


def _get_configuration_service() -> ConfigurationService:
    service = configuration_service
    if service is None:
        abort(500)
    return service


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
        return jsonify(status="saved", restart_required=True)
    except ConfigurationValidationError as error:
        logger.warning("Rejected invalid peripheral configuration: %s", error)
        abort(400, description=str(error))
    except ConfigurationFileError as error:
        logger.warning("Could not save peripheral configuration: %s", error, exc_info=True)
        abort(500, description=str(error))
