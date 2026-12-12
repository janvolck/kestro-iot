import threading
import unittest

from flask import Flask

from kestro_iot.webapp.controllers import events_controller
from kestro_iot.webapp.dashboard_events import TOPIC_PERIPHERALS, get_event_bus


class DashboardEventsRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        app = Flask(__name__)
        app.register_blueprint(events_controller.api)
        self.client = app.test_client()
        self.bus = get_event_bus()

    def test_stream_sends_hello_then_published_event(self) -> None:
        with self.client.get("/api/kestro/events", buffered=False) as response:
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, "text/event-stream")

            stream = response.response
            first = next(stream).decode()
            self.assertIn("event: hello", first)

            self.bus.publish(TOPIC_PERIPHERALS)
            second = next(stream).decode()
            self.assertIn(f"event: {TOPIC_PERIPHERALS}", second)
            self.assertIn(TOPIC_PERIPHERALS, second)

    def test_publish_reaches_only_active_subscribers(self) -> None:
        subscriber = self.bus.subscribe()
        self.bus.publish(TOPIC_PERIPHERALS)
        self.assertEqual(subscriber.get(timeout=1), TOPIC_PERIPHERALS)
        self.bus.unsubscribe(subscriber)
        self.bus.publish(TOPIC_PERIPHERALS)
        self.assertTrue(subscriber.empty())


if __name__ == "__main__":
    unittest.main()
