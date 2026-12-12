import unittest
from importlib.metadata import version as package_version
from unittest.mock import patch

from flask import Flask

from kestro_iot.webapp.controllers import kestro_controller


class KestroStatusRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(kestro_controller.api)
        self.client = app.test_client()

    def test_status_includes_device_tree_model_without_trailing_nul(self) -> None:
        with patch.object(kestro_controller, "DEVICE_TREE_MODEL_PATH") as model_path, patch.object(
            kestro_controller,
            "BUILD_NUMBER_PATH",
        ) as build_number_path:
            model_path.read_text.return_value = "Hardkernel ODROID-C4\x00\n"
            build_number_path.read_text.return_value = "27\n"
            response = self.client.get("/api/kestro/status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["version"], package_version("kestro-iot"))
        self.assertEqual(response.get_json()["device_model"], "Hardkernel ODROID-C4")
        self.assertEqual(response.get_json()["build_number"], 27)

    def test_status_returns_no_model_when_device_tree_is_unavailable(self) -> None:
        with patch.object(kestro_controller, "DEVICE_TREE_MODEL_PATH") as model_path:
            model_path.read_text.side_effect = OSError("device tree unavailable")
            response = self.client.get("/api/kestro/status")

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.get_json()["device_model"])


class KestroStatusRefreshIntervalTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(kestro_controller.api)
        self.client = app.test_client()
        self._previous = kestro_controller.configuration_service
        kestro_controller.configuration_service = None

    def tearDown(self) -> None:
        kestro_controller.configuration_service = self._previous

    def test_status_includes_default_refresh_interval_without_configuration(self) -> None:
        response = self.client.get("/api/kestro/status")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["dashboard_refresh_interval_seconds"], 10)

    def test_status_includes_configured_refresh_interval(self) -> None:
        import tempfile
        from pathlib import Path
        from kestro_iot.configuration.configuration_service import ConfigurationService

        with tempfile.TemporaryDirectory() as tmp:
            config_path = Path(tmp) / "kestro.ini"
            config_path.write_text("[kestro]\ndashboard_refresh_interval_seconds = 1\n", encoding="utf-8")
            kestro_controller.configuration_service = ConfigurationService(config_path)
            response = self.client.get("/api/kestro/status")

        self.assertEqual(response.get_json()["dashboard_refresh_interval_seconds"], 1)
