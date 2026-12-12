import logging
import queue
import threading
from typing import Optional

logger = logging.getLogger(__name__)

HEARTBEAT_SECONDS = 25


class DashboardEventBus:
    """In-process pub/sub used to push dashboard change notifications to SSE clients."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: set["queue.Queue[str]"] = set()

    def subscribe(self) -> "queue.Queue[str]":
        subscriber: "queue.Queue[str]" = queue.Queue()
        with self._lock:
            self._subscribers.add(subscriber)
        return subscriber

    def unsubscribe(self, subscriber: "queue.Queue[str]") -> None:
        with self._lock:
            self._subscribers.discard(subscriber)

    def publish(self, topic: str) -> None:
        logger.debug("Dashboard event published: %s", topic, extra={"category": "api"})
        with self._lock:
            subscribers = list(self._subscribers)
        for subscriber in subscribers:
            subscriber.put(topic)


# Topics emitted by the controllers.
TOPIC_PERIPHERALS = "peripherals"
TOPIC_NETWORK = "network"
TOPIC_CONFIGURATION = "configuration"
TOPIC_STATUS = "status"
TOPIC_LOGS = "logs"

_event_bus: Optional[DashboardEventBus] = None
_event_bus_lock = threading.Lock()


def get_event_bus() -> DashboardEventBus:
    global _event_bus
    with _event_bus_lock:
        if _event_bus is None:
            _event_bus = DashboardEventBus()
        return _event_bus


def publish_dashboard_event(topic: str) -> None:
    get_event_bus().publish(topic)
