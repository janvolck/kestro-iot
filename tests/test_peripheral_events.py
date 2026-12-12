import unittest
from unittest.mock import Mock

from kestro_iot.peripherals.peripheral_service import PeripheralService
from kestro_iot.peripherals.sensors.base_sensor import SensorStatusChangedEvent
from kestro_iot.webapp.dashboard_events import TOPIC_PERIPHERALS, get_event_bus


class PeripheralServiceEventTests(unittest.TestCase):
    def setUp(self) -> None:
        self.service = PeripheralService(Mock())
        self.bus = get_event_bus()
        self.subscriber = self.bus.subscribe()

    def tearDown(self) -> None:
        self.bus.unsubscribe(self.subscriber)

    def test_sensor_status_change_publishes_peripherals_event(self) -> None:
        sensor = Mock()
        sensor.id = "room"
        event = SensorStatusChangedEvent(sensor, {"temperature": 21.5})

        self.service._on_sensor_status_changed(event)

        self.assertEqual(self.subscriber.get(timeout=1), TOPIC_PERIPHERALS)

    def test_gpio_pin_state_change_publishes_peripherals_event(self) -> None:
        event = Mock()
        event.id = "d5"
        event.status = "on"

        self.service._on_pin_state_changed(event)

        self.assertEqual(self.subscriber.get(timeout=1), TOPIC_PERIPHERALS)


if __name__ == "__main__":
    unittest.main()


class SensorDisplayPropertyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.service = PeripheralService(Mock())

    def test_sensor_status_change_sets_per_metric_display_properties(self) -> None:
        sensor = Mock()
        sensor.id = "power"
        event = SensorStatusChangedEvent(sensor, {"voltage": 12.346, "current": 0.2})

        self.service._on_sensor_status_changed(event)

        properties = self.service.display_properties()
        self.assertEqual(properties["power_voltage"], 12.346)
        self.assertEqual(properties["power_current"], 0.2)
        self.assertNotIn("[object Object]", " ".join(properties.keys()))

    def test_non_dict_status_is_ignored(self) -> None:
        sensor = Mock()
        sensor.id = "power"
        event = SensorStatusChangedEvent(sensor, "bogus")

        self.service._on_sensor_status_changed(event)

        self.assertEqual(self.service.display_properties(), {})
