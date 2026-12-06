import logging
from flask import (
    Blueprint, jsonify, Response
)
import os
import threading
from pathlib import Path
from typing import Optional

from ..admin_auth import require_service_user_session

api = Blueprint('kestro', __name__, url_prefix='/api/kestro')
DEVICE_TREE_MODEL_PATH = Path('/proc/device-tree/model')
logger = logging.getLogger(__name__)


def read_device_model() -> Optional[str]:
    try:
        model = DEVICE_TREE_MODEL_PATH.read_text(encoding='utf-8')
    except OSError:
        return None

    model = model.replace('\x00', '').strip()
    return model or None


@api.route('/status')
def status():
    return jsonify(
        version="1.0",
        status="Running",
        device_model=read_device_model(),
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
    return jsonify(status="Restarting")