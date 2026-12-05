import unittest
from unittest.mock import patch

from flask import Flask

from kestro_iot.webapp.controllers import network_controller
from kestro_iot.webapp import admin_auth


class NetworkAuthSessionRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.secret_key = "test-secret"
        app.register_blueprint(network_controller.api)
        self.client = app.test_client()

    def test_session_route_accepts_cookie_and_logout_clears_it(self) -> None:
        with patch.object(admin_auth, "_service_username", return_value="jan"):
            with self.client.session_transaction() as stored_session:
                stored_session["kestro_service_user"] = "jan"

            response = self.client.get("/api/kestro/network/session")
            self.assertEqual(response.status_code, 204)
            self.assertEqual(response.headers["Cache-Control"], "no-store")

            logout_response = self.client.post("/api/kestro/network/logout")
            self.assertEqual(logout_response.status_code, 204)

            expired_response = self.client.get("/api/kestro/network/session")

        self.assertEqual(expired_response.status_code, 401)

    def test_session_route_rejects_missing_cookie(self) -> None:
        with patch.object(admin_auth, "_service_username", return_value="jan"):
            response = self.client.get("/api/kestro/network/session")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
