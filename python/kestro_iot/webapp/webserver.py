import logging
import time

from flask import Flask, got_request_exception, render_template, request, Response
from flask_cors import CORS

logger = logging.getLogger(__name__)


class EndpointAction(object):

    def __init__(self, action):
        self.action = action

    def __call__(self, *args):
        # Perform the action
        answer = self.action()
        # Create the answer (bundle it in a correctly formatted HTTP answer)
        self.response = Response(answer, status=200, headers={})
        # Send it
        return self.response


class WebServer:

    def __init__(self, name):
        self.app = Flask(
            name, static_url_path='/', static_folder='webapp/static', template_folder='webapp/templates')

        CORS(self.app)
        self.app.add_url_rule('/', '/', EndpointAction(self.index))
        self.app.add_url_rule('/dashboard', '/dashboard', EndpointAction(self.index))
        self.app.before_request(self._log_request_started)
        self.app.after_request(self._log_request_finished)
        got_request_exception.connect(
            self._log_unhandled_exception,
            self.app,
            weak=False,
        )

    @staticmethod
    def _log_request_started() -> None:
        if not request.path.startswith("/api/"):
            return
        if request.path == "/api/kestro/peripherals/logs" and request.method == "DELETE":
            return
        request.environ["kestro.request_started_at"] = time.perf_counter()
        logger.debug(
            "REST request started: %s %s",
            request.method,
            request.path,
            extra={"category": "api"},
        )

    @staticmethod
    def _log_request_finished(response: Response) -> Response:
        started_at = request.environ.get("kestro.request_started_at")
        if not isinstance(started_at, float):
            return response
        duration_ms = (time.perf_counter() - started_at) * 1000
        log_level = logging.INFO if response.status_code < 400 else logging.WARNING
        logger.log(
            log_level,
            "REST request completed: %s %s -> %s in %.1f ms",
            request.method,
            request.path,
            response.status_code,
            duration_ms,
            extra={"category": "api"},
        )
        return response

    @staticmethod
    def _log_unhandled_exception(_sender, exception: Exception) -> None:
        path = request.path
        is_api_request = path.startswith("/api/")
        logger.error(
            "Unhandled exception during request: %s %s",
            request.method,
            path,
            exc_info=(type(exception), exception, exception.__traceback__),
            extra={"category": "api" if is_api_request else "application"},
        )

    def add_controller(self, controller):
        self.app.register_blueprint(controller)

    def index(self):
        return render_template('index.html')

