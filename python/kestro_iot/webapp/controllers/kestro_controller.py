from flask import (
    Blueprint, jsonify, Response
)
import os
import threading

api = Blueprint('kestro', __name__, url_prefix='/api/kestro')

@api.route('/status')
def status():
    return jsonify(version="1.0", status="Running")


@api.route('/restart', methods=['POST'])
def restart() -> Response:
    def stop_process() -> None:
        # Use a non-zero exit so systemd restarts the service. The short delay
        # allows the HTTP response to reach the dashboard before the process exits.
        threading.Event().wait(0.5)
        os._exit(1)

    threading.Thread(target=stop_process, daemon=True).start()
    return jsonify(status="Restarting")