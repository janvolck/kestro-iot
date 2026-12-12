import configparser
import unittest

from kestro_iot.peripherals.sensors.base_powersensor import BasePowerSensor


class PowerSensorStatusTests(unittest.TestCase):
    def setUp(self) -> None:
        configuration = configparser.ConfigParser()
        configuration.add_section("power")
        self.sensor = BasePowerSensor("power", configuration)

    def test_voltage_and_current_are_rounded_to_three_decimals(self) -> None:
        self.sensor.voltage = 12.3456789
        self.sensor.current = 0.1234567

        status = self.sensor.status()

        self.assertEqual(status["voltage"], 12.346)
        self.assertEqual(status["current"], 0.123)

    def test_none_readings_stay_none(self) -> None:
        self.sensor.voltage = None
        self.sensor.current = None

        status = self.sensor.status()

        self.assertIsNone(status["voltage"])
        self.assertIsNone(status["current"])

    def test_whole_numbers_are_unchanged(self) -> None:
        self.sensor.voltage = 5
        self.sensor.current = 3.0

        status = self.sensor.status()

        self.assertEqual(status["voltage"], 5)
        self.assertEqual(status["current"], 3.0)


if __name__ == "__main__":
    unittest.main()
