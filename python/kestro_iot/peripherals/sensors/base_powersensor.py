from .base_sensor import BaseSensor
from configparser import ConfigParser


class BasePowerSensor(BaseSensor):

    def __init__(self, id: str, configuration: ConfigParser):
        super().__init__(id, configuration)

        self.voltage = None
        self.current = None

    def status(self):
        result = {
            "voltage": self._round_to_milli(value=self.voltage),
            "current": self._round_to_milli(value=self.current),
        }
        return result

    @staticmethod
    def _round_to_milli(value):
        # Power readings are floats with sensor noise far below millivolt /
        # milliamp resolution; expose at most 3 decimal places.
        return round(value, 3) if isinstance(value, (int, float)) else value

    async def refresh(self): ...
