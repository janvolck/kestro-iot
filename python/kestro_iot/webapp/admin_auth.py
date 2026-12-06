import hmac
import logging
import os
import pwd
import subprocess
from typing import Optional

from flask import Response, jsonify, request, session

logger = logging.getLogger(__name__)
_SUDO_PASSWORD_PROMPT = "Kestro sudo password: "


def _service_username() -> Optional[str]:
    try:
        return pwd.getpwuid(os.geteuid()).pw_name
    except KeyError:
        logger.warning("Could not resolve the Kestro service account", exc_info=True)
        return None


def _unauthorized_response() -> Response:
    response = jsonify(error="Sign in with the Kestro service account and a valid sudo password.")
    response.status_code = 401
    return response


def authenticate_service_user() -> Optional[Response]:
    authorization = request.authorization
    if (
        authorization is None
        or authorization.type.lower() != "basic"
        or authorization.username is None
        or authorization.password is None
        or not authorization.password
    ):
        return _unauthorized_response()

    service_username = _service_username()
    if service_username is None:
        response = jsonify(error="System account authentication is unavailable.")
        response.status_code = 503
        return response

    if not hmac.compare_digest(
        authorization.username.encode("utf-8"),
        service_username.encode("utf-8"),
    ):
        return _unauthorized_response()

    try:
        result = subprocess.run(
            ["sudo", "-k", "-S", "-p", _SUDO_PASSWORD_PROMPT, "-l"],
            input=f"{authorization.password}\n",
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        logger.warning(
            "Could not verify sudo access for the Kestro service account",
            exc_info=True,
        )
        response = jsonify(error="System sudo authentication is unavailable.")
        response.status_code = 503
        return response

    if result.returncode != 0 or _SUDO_PASSWORD_PROMPT not in result.stderr:
        logger.warning("Rejected system-user login from %s", request.remote_addr)
        return _unauthorized_response()

    session.clear()
    session["kestro_service_user"] = service_username
    session.permanent = True
    return None


def require_service_user_session() -> Optional[Response]:
    service_username = _service_username()
    if service_username is None:
        response = jsonify(error="System account authentication is unavailable.")
        response.status_code = 503
        return response

    if session.get("kestro_service_user") != service_username:
        return _unauthorized_response()

    return None
