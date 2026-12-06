import logging
import unittest
from datetime import datetime
from unittest.mock import patch

from kestro_iot.log_buffer import ApplicationLogHandler
from kestro_iot.webapp.webserver import WebServer


class ApplicationLogHandlerTests(unittest.TestCase):
    def test_captures_debug_messages_with_categories(self) -> None:
        handler = ApplicationLogHandler()
        record = logging.LogRecord(
            "kestro_iot.peripherals.gpio.gpio_manager",
            logging.DEBUG,
            __file__,
            1,
            "Refreshing %s",
            ("board GPIO",),
            None,
        )

        handler.emit(record)

        self.assertEqual(
            handler.snapshot()[0]["level"],
            "DEBUG",
        )
        self.assertEqual(handler.snapshot()[0]["category"], "gpio")
        self.assertEqual(handler.snapshot()[0]["message"], "Refreshing board GPIO")

    def test_explicit_category_overrides_logger_category(self) -> None:
        handler = ApplicationLogHandler()
        record = logging.LogRecord(
            "kestro_iot.webapp.webserver",
            logging.INFO,
            __file__,
            1,
            "GET /status",
            (),
            None,
        )
        record.category = "network"

        handler.emit(record)

        self.assertEqual(handler.snapshot()[0]["category"], "network")

    def test_clear_removes_all_captured_entries(self) -> None:
        handler = ApplicationLogHandler()
        handler.emit(logging.LogRecord(
            "kestro_iot", logging.INFO, __file__, 1, "entry", (), None
        ))

        handler.clear()

        self.assertEqual(handler.snapshot(), [])

    def test_timestamps_preserve_millisecond_precision(self) -> None:
        handler = ApplicationLogHandler()
        record = logging.LogRecord(
            "kestro_iot", logging.INFO, __file__, 1, "entry", (), None
        )
        record.created = 1234567890.123456

        handler.emit(record)

        timestamp = datetime.fromisoformat(handler.snapshot()[0]["timestamp"])
        self.assertEqual(timestamp.microsecond, 123000)

    def test_api_requests_are_logged_with_status_and_category(self) -> None:
        webserver = WebServer(__name__)
        webserver.app.add_url_rule(
            "/api/test",
            view_func=lambda: "ok",
        )

        with patch("kestro_iot.webapp.webserver.logger") as logger:
            response = webserver.app.test_client().get("/api/test?token=not-logged")

        self.assertEqual(response.status_code, 200)
        logger.debug.assert_called_once_with(
            "REST request started: %s %s",
            "GET",
            "/api/test",
            extra={"category": "api"},
        )
        self.assertEqual(logger.log.call_args.args[0], logging.INFO)
        self.assertEqual(logger.log.call_args.args[2:4], ("GET", "/api/test"))


if __name__ == "__main__":
    unittest.main()
