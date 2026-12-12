import logging
import os
import threading
from importlib.metadata import version as package_version
from pathlib import Path
from typing import Optional

from flask import Blueprint, jsonify, Response
from ..dashboard_events import TOPIC_STATUS, publish_dashboard_event

from ..admin_auth import require_service_user_session
from ...configuration.configuration_service import (
    DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS,
    ConfigurationService,
)

api = Blueprint('kestro', __name__, url_prefix='/api/kestro')
DEVICE_TREE_MODEL_PATH = Path('/proc/device-tree/model')
BUILD_NUMBER_PATH = Path(__file__).resolve().parents[1] / 'static' / 'build-number.txt'
PACKAGE_VERSION = package_version('kestro-iot')
logger = logging.getLogger(__name__)

configuration_service: Optional[ConfigurationService] = None


def read_device_model() -> Optional[str]:
    try:
        model = DEVICE_TREE_MODEL_PATH.read_text(encoding='utf-8')
    except OSError:
        return None

    model = model.replace('\x00', '').strip()
    return model or None


def read_build_number() -> Optional[int]:
    try:
        build_number = int(BUILD_NUMBER_PATH.read_text(encoding='utf-8').strip())
    except FileNotFoundError:
        return None
    except ValueError:
        logger.error("Invalid build number file: %s", BUILD_NUMBER_PATH)
        return None

    if build_number < 1:
        logger.error("Invalid build number in %s: %d", BUILD_NUMBER_PATH, build_number)
        return None
    return build_number


@api.route('/status')
def status():
    service = configuration_service
    refresh_interval = (
        service.get_dashboard_refresh_interval_seconds()
        if service is not None
        else DEFAULT_DASHBOARD_REFRESH_INTERVAL_SECONDS
    )
    return jsonify(
        version=PACKAGE_VERSION,
        status="Running",
        device_model=read_device_model(),
        build_number=read_build_number(),
        dashboard_refresh_interval_seconds=refresh_interval,
    )


@api.route('/restart', methods=['POST'])
def restart() -> Response:
    auth_error = require_service_user_session()
    if auth_error is not None:
        return auth_error
    logger.info("Application restart requested by an administrator")

    def stop_process() -> None:
        # Use a non-zero exit so systemd restarts the service. The short delay
        # allows the HTTP response to reach the dashboard before the process exits.
        threading.Event().wait(0.5)
        os._exit(1)

    threading.Thread(target=stop_process, daemon=True).start()
    publish_dashboard_event(TOPIC_STATUS)
    return jsonify(status="Restarting")