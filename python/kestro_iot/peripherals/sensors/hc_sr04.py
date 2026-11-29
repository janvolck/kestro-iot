import board
import adafruit_hcsr04

from .base_distancesensor import BaseDistanceSensor
from configparser import ConfigParser


class HcSr04(BaseDistanceSensor):
    def __init__(self, id: str, configuration: ConfigParser):
        super().__init__(id, configuration)

        self._hcsr04 = None
        trigger_pin_name = self._configuration.get("trigger_pin")
        echo_pin_name = self._configuration.get("echo_pin")
        trigger_pin = getattr(board, trigger_pin_name, None) if trigger_pin_name else None
        echo_pin = getattr(board, echo_pin_name, None) if echo_pin_name else None

        if trigger_pin and echo_pin:
            self._hcsr04 = adafruit_hcsr04.HCSR04(
                trigger_pin=trigger_pin, echo_pin=echo_pin
            )

        self.distance = None

    async def refresh(self):
        if self._hcsr04:
            try:
                distance = self._hcsr04.distance

                if self.distance != distance:
                    self.distance = distance
                    self._publish_status_changed(self.status())

            except RuntimeError:
                pass
            except Exception:
                pass
