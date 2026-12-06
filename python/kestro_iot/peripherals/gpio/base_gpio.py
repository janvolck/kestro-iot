from __future__ import annotations
from configparser import ConfigParser
from concurrent.futures import ThreadPoolExecutor
import logging

import time

logger = logging.getLogger(__name__)


class BaseGpio:

    def __init__(self, id: str, configuration: ConfigParser):

        if not configuration.has_section(id):
            raise KeyError(f"""configuration section {id} not found""")

        self.id = id
        self._configuration = configuration[id]
        self._status_changed_observers: list[GpioStatusChangedSubscriber] = []
        self._pin_state_changed_observers: list[GpioPinStateChangedSubscriber] = []

        self._outputs: dict[str, bool] = {}
        self._inputs: dict[str, bool] = {}
        self._pulses: dict[str, str] = {}
        self._invert_value: list[str] = []

        self._executor = ThreadPoolExecutor(max_workers=5)

    def subscribe_to_status_changed(self, observer: GpioStatusChangedSubscriber):
        if observer not in self._status_changed_observers:
            self._status_changed_observers.append(observer)

    def unsubscribe_from_status_changed(self, observer: GpioStatusChangedSubscriber):
        if observer in self._status_changed_observers:
            self._status_changed_observers.remove(observer)

    def subscribe_to_pin_state_changed(self, observer: GpioPinStateChangedSubscriber):
        if observer not in self._pin_state_changed_observers:
            self._pin_state_changed_observers.append(observer)

    def unsubscribe_from_pin_state_changed(
        self, observer: GpioPinStateChangedSubscriber
    ):
        if observer in self._pin_state_changed_observers:
            self._pin_state_changed_observers.remove(observer)

    def status(self):
        result = {"inputs": [], "outputs": [], "pulses": []}
        return result

    def has_pin(self, id: str):
        if id in self._inputs:
            return True

        if id in self._outputs:
            return True

        return False

    def has_input(self, id: str):
        if id in self._inputs:
            return True

        return False

    def has_output(self, id: str):
        if id in self._outputs:
            return True

        return False

    def get_pin_state(self, id: str):
        result = None
        return result

    def enable(self, id: str):
        self.set_pin_state(id, True)

    def disable(self, id: str):
        self.set_pin_state(id, False)

    def push(self, id: str, time: float = 1.0):
        if self.has_output(id):
            self._executor.submit(self._background_push, id, time)
        else:
            raise ValueError(f"Pin {id} is not an output pin")

    def set_pin_state(self, id: str, status: bool): ...

    def toggle(self, id: str): ...

    async def refresh(self): ...

    def _publish_status_changed(self, status):
        event = GpioStatusChangedEvent(self, status)
        for observer in self._status_changed_observers:
            observer(event)

    def _publish_pin_state_changed(self, id: str, status: bool):
        event = GpioPinStateChangedEvent(self, id, status)
        for observer in self._pin_state_changed_observers:
            observer(event)

    def _convert_pin_state(self, pin: str, value: bool) -> bool:
        if pin in self._invert_value:
            return not value
        return value

    def _background_push(self, id: str, delay: float):
        logger.debug("Starting GPIO push pulse for %s (%s seconds)", id, delay)
        try:
            self.toggle(id)
            time.sleep(delay)
            self.toggle(id)
        except Exception:
            logger.warning("GPIO push pulse failed for %s", id, exc_info=True)


class GpioStatusChangedEvent:

    def __init__(self, sensor: BaseGpio, status):
        self.source = sensor
        self.status = status


class GpioStatusChangedSubscriber:

    def __call__(self, event: GpioStatusChangedEvent) -> None: ...


class GpioPinStateChangedEvent:

    def __init__(self, sensor: BaseGpio, id: str, status: bool):
        self.source = sensor
        self.id = id
        self.status = status


class GpioPinStateChangedSubscriber:

    def __call__(self, event: GpioPinStateChangedEvent) -> None: ...
