import logging
from collections import deque
from datetime import datetime
from threading import Lock
from typing import Dict, List


class ApplicationLogHandler(logging.Handler):
    def __init__(self, capacity: int = 2000):
        super().__init__(logging.DEBUG)
        self._entries: deque[Dict[str, str]] = deque(maxlen=capacity)
        self._lock = Lock()

    @staticmethod
    def _category(record: logging.LogRecord) -> str:
        explicit_category = getattr(record, "category", None)
        if isinstance(explicit_category, str):
            return explicit_category

        logger_name = record.name
        categories = (
            ("kestro_iot.network", "network"),
            ("kestro_iot.peripherals.gpio", "gpio"),
            ("kestro_iot.peripherals.sensors", "sensors"),
            ("kestro_iot.peripherals.display", "displays"),
            ("kestro_iot.peripherals.peripheral_service", "peripherals"),
            ("kestro_iot.mqtt", "mqtt"),
            ("kestro_iot.configuration", "configuration"),
            ("kestro_iot.webapp.admin_auth", "security"),
            ("kestro_iot.webapp", "api"),
        )
        for prefix, category in categories:
            if logger_name == prefix or logger_name.startswith(f"{prefix}."):
                return category
        return "application"

    def emit(self, record: logging.LogRecord) -> None:
        try:
            message = self.format(record)
            if record.exc_info:
                formatter = self.formatter or logging.Formatter()
                message = f"{message}\n{formatter.formatException(record.exc_info)}"
            entry = {
                "timestamp": datetime.fromtimestamp(record.created)
                .astimezone()
                .isoformat(timespec="milliseconds"),
                "level": record.levelname,
                "category": self._category(record),
                "logger": record.name,
                "message": message,
            }
            with self._lock:
                self._entries.append(entry)
        except Exception:
            self.handleError(record)

    def snapshot(self) -> List[Dict[str, str]]:
        with self._lock:
            return list(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


_log_buffer_handler = ApplicationLogHandler()


def configure_application_logging() -> None:
    logger = logging.getLogger("kestro_iot")
    logger.setLevel(logging.DEBUG)

    if _log_buffer_handler not in logger.handlers:
        logger.addHandler(_log_buffer_handler)

    if not any(getattr(handler, "_kestro_console_handler", False) for handler in logger.handlers):
        console_handler = logging.StreamHandler()
        console_handler.setLevel(logging.INFO)
        console_handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
        )
        console_handler._kestro_console_handler = True  # type: ignore[attr-defined]
        logger.addHandler(console_handler)

    logger.propagate = False

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.WARNING)
    if _log_buffer_handler not in root_logger.handlers:
        root_logger.addHandler(_log_buffer_handler)
    if not any(
        getattr(handler, "_kestro_root_console_handler", False)
        for handler in root_logger.handlers
    ):
        root_console_handler = logging.StreamHandler()
        root_console_handler.setLevel(logging.WARNING)
        root_console_handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
        )
        root_console_handler._kestro_root_console_handler = True  # type: ignore[attr-defined]
        root_logger.addHandler(root_console_handler)


def get_application_logs() -> List[Dict[str, str]]:
    return _log_buffer_handler.snapshot()


def clear_application_logs() -> None:
    _log_buffer_handler.clear()
