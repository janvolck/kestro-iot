import base64
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from flask import Flask, session

from kestro_iot.webapp import admin_auth


class ServiceUserAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = Flask(__name__)
        self.app.secret_key = "test-secret"

    def request_headers(self, username: str, password: str) -> dict[str, str]:
        credentials = base64.b64encode(f"{username}:{password}".encode()).decode()
        return {"Authorization": f"Basic {credentials}"}

    def test_sudo_login_sets_the_service_user_session(self) -> None:
        with self.app.test_request_context(
            headers=self.request_headers("jan", "correct-password")
        ), patch.object(admin_auth, "_service_username", return_value="jan"), patch.object(
            admin_auth.subprocess,
            "run",
            return_value=SimpleNamespace(
                returncode=0,
                stderr=admin_auth._SUDO_PASSWORD_PROMPT,
            ),
        ) as run_sudo:
            self.assertIsNone(admin_auth.authenticate_service_user())
            self.assertEqual(session["kestro_service_user"], "jan")
            self.assertTrue(session.permanent)

        run_sudo.assert_called_once_with(
            ["sudo", "-k", "-S", "-p", admin_auth._SUDO_PASSWORD_PROMPT, "-l"],
            input="correct-password\n",
            stdout=admin_auth.subprocess.DEVNULL,
            stderr=admin_auth.subprocess.PIPE,
            text=True,
            timeout=5,
            check=False,
        )

    def test_rejects_non_service_user_without_running_sudo(self) -> None:
        with self.app.test_request_context(
            headers=self.request_headers("another-user", "password")
        ), patch.object(admin_auth, "_service_username", return_value="jan"), patch.object(
            admin_auth.subprocess, "run"
        ) as run_sudo:
            response = admin_auth.authenticate_service_user()

        self.assertIsNotNone(response)
        self.assertEqual(response.status_code, 401)
        run_sudo.assert_not_called()

    def test_rejects_sudo_authentication_failure(self) -> None:
        with self.app.test_request_context(
            headers=self.request_headers("jan", "wrong-password")
        ), patch.object(admin_auth, "_service_username", return_value="jan"), patch.object(
            admin_auth.subprocess,
            "run",
            return_value=SimpleNamespace(returncode=1),
        ):
            response = admin_auth.authenticate_service_user()

        self.assertIsNotNone(response)
        self.assertEqual(response.status_code, 401)

    def test_rejects_passwordless_sudo_without_a_password_prompt(self) -> None:
        with self.app.test_request_context(
            headers=self.request_headers("jan", "any-value")
        ), patch.object(admin_auth, "_service_username", return_value="jan"), patch.object(
            admin_auth.subprocess,
            "run",
            return_value=SimpleNamespace(returncode=0, stderr=""),
        ):
            response = admin_auth.authenticate_service_user()

        self.assertIsNotNone(response)
        self.assertEqual(response.status_code, 401)

    def test_requires_an_authenticated_session(self) -> None:
        with self.app.test_request_context(), patch.object(
            admin_auth, "_service_username", return_value="jan"
        ):
            response = admin_auth.require_service_user_session()

        self.assertIsNotNone(response)
        self.assertEqual(response.status_code, 401)

    def test_accepts_a_session_for_the_service_user(self) -> None:
        with self.app.test_request_context(), patch.object(
            admin_auth, "_service_username", return_value="jan"
        ):
            session["kestro_service_user"] = "jan"
            self.assertIsNone(admin_auth.require_service_user_session())
