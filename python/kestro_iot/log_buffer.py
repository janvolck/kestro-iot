import logging
from collections import deque
from datetime import datetime
from threading import Lock
from typing import Dict, List


class ApplicationLogHandler(logging.Handler):
    def __init__(self, capacity: int = 200):
        super().__init__(logging.INFO)
        self._entries: deque[Dict[str, str]] = deque(maxlen=capacity)
        self._lock = Lock()

    def emit(self, record: logging.LogRecord) -> None:
        try:
            entry = {
                "timestamp": datetime.fromtimestamp(record.created)
                .astimezone()
                .isoformat(timespec="seconds"),
                "level": record.levelname,
                "logger": record.name,
                "message": self.format(record),
            }
            with self._lock:
                self._entries.append(entry)
        except Exception:
            self.handleError(record)

    def snapshot(self) -> List[Dict[str, str]]:
        with self._lock:
            return list(self._entries)


_log_buffer_handler = ApplicationLogHandler()


def configure_application_logging() -> None:
    logger = logging.getLogger("kestro_iot")
    logger.setLevel(logging.INFO)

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


def get_application_logs() -> List[Dict[str, str]]:
    return _log_buffer_handler.snapshot()
