import time
import asyncio
import logging

from configparser import ConfigParser
from threading import Lock, Thread
from ..network import NetworkService
from ..webapp.dashboard_events import TOPIC_PERIPHERALS, publish_dashboard_event
from .display.display_manager import DisplayManager
from .gpio.gpio_manager import GpioManager
from .gpio.base_gpio import (
    GpioStatusChangedSubscriber,
    GpioPinStateChangedSubscriber,
    GpioPinStateChangedEvent,
    GpioStatusChangedEvent,
)
from .sensors.sensor_manager import SensorManager
from .sensors.base_sensor import SensorStatusChangedSubscriber, SensorStatusChangedEvent


class PeripheralService:
    """Initialises the configured peripherals and provides a
    central place to access and manipulate the initialised peripherals"""

    def __init__(self, network_service: NetworkService):
        self.__log = logging.getLogger(__name__)
        self.__log.debug("PeripheralService created")

        self._display_properties: dict[str, str] = {}
        self._display_properties_lock = Lock()
        self._tasks = []
        self._hardware_permission_errors: set[str] = set()
        self._sensor_status_changed_observers: list[SensorStatusChangedSubscriber] = []
        self._gpio_status_changed_observers: list[GpioStatusChangedSubscriber] = []
        self._pin_state_changed_observers: list[GpioPinStateChangedSubscriber] = []

        self._network_service = network_service
        self._displays = DisplayManager()
        self._gpio = GpioManager()
        self._gpio.subscribe_to_status_changed(self._on_gpio_status_changed)  # type: ignore
        self._gpio.subscribe_to_pin_state_changed(self._on_pin_state_changed)  # type: ignore
        self._sensors = SensorManager()
        self._sensors.subscribe(self._on_sensor_status_changed) # type: ignore

        self._network_addresses_index = 0
        self._network_address_last_rotate = None
        self._aborted = False
        self._worker = Thread(target=self._do_work)

    def load_config(self, config_path: str):
        self.__log.debug("Loading peripheral configuration from %s", config_path)

        config = ConfigParser()
        config.read(config_path)
        for label, manager in (
            ("Displays", self._displays),
            ("GPIO", self._gpio),
            ("Sensors", self._sensors),
        ):
            try:
                self.__log.debug("Initializing %s devices", label)
                manager.load_config(config)
            except PermissionError as error:
                self._record_hardware_permission_error(label, error)

        self.__log.info(
            "Peripheral configuration loaded: GPIO=%d sensors=%d displays=%d",
            len(self._gpio.configured_devices()),
            len(self._sensors.configured_devices()),
            len(self._displays.configured_devices()),
        )

    def hardware_permission_errors(self) -> list[str]:
        return sorted(self._hardware_permission_errors)

    def _record_hardware_permission_error(
        self, subsystem: str, error: PermissionError
    ) -> None:
        if subsystem in self._hardware_permission_errors:
            self.__log.debug(
                "Still waiting for %s hardware access: %s",
                subsystem,
                error,
                extra={"category": subsystem.lower()},
            )
            return

        self._hardware_permission_errors.add(subsystem)
        self.__log.warning(
            "Permission denied while accessing %s hardware: %s",
            subsystem,
            error,
            exc_info=True,
            extra={"category": subsystem.lower()},
        )

    def subscribe_to_sensor_status_changed(
        self, observer: SensorStatusChangedSubscriber
    ):
        if observer not in self._sensor_status_changed_observers:
            self._sensor_status_changed_observers.append(observer)

    def unsubscribe_from_sensor_status_changed(
        self, observer: SensorStatusChangedSubscriber
    ):
        if observer in self._sensor_status_changed_observers:
            self._sensor_status_changed_observers.remove(observer)

    def subscribe_to_gpio_status_changed(self, observer: GpioStatusChangedSubscriber):
        if observer not in self._gpio_status_changed_observers:
            self._gpio_status_changed_observers.append(observer)

    def unsubscribe_from_gpio_status_changed(
        self, observer: GpioStatusChangedSubscriber
    ):
        if observer in self._gpio_status_changed_observers:
            self._gpio_status_changed_observers.remove(observer)

    def subscribe_to_pin_state_changed(self, observer: GpioPinStateChangedSubscriber):
        if observer not in self._pin_state_changed_observers:
            self._pin_state_changed_observers.append(observer)

    def unsubscribe_from_pin_state_changed(
        self, observer: GpioPinStateChangedSubscriber
    ):
        if observer in self._pin_state_changed_observers:
            self._pin_state_changed_observers.remove(observer)

    def update_display_property(self, key: str, value):
        with self._display_properties_lock:
            previous_value = self._display_properties.get(key)
            changed = previous_value != value
            self._display_properties[key] = value
        if changed:
            self.__log.info(
                "Display property %s changed from %r to %r",
                key,
                previous_value,
                value,
            )
        else:
            self.__log.debug("Display property %s refreshed without a change", key)

    def display_properties(self) -> dict[str, str]:
        with self._display_properties_lock:
            properties = self._display_properties.copy()
        return {
            key.replace(".", "_"): value
            for key, value in properties.items()
        }

    async def abort(self):
        self.__log.info("Stopping peripheral refresh worker")
        self._aborted = True

    def displays(self) -> DisplayManager:
        return self._displays

    def gpio(self) -> GpioManager:
        return self._gpio

    def sensors(self) -> SensorManager:
        return self._sensors

    def start(self):
        if not self._aborted:
            self.__log.info("Starting peripheral refresh worker thread")
            self._worker.start()

    def _do_work(self):
        self.__log.info("Starting peripheral refresh worker")
        loop = asyncio.new_event_loop()
        self._tasks.append(loop.create_task(self._refresh_network()))
        self._tasks.append(loop.create_task(self._refresh_gpio()))
        self._tasks.append(loop.create_task(self._refresh_sensors()))
        self._tasks.append(loop.create_task(self._refresh_displays()))
        loop.run_until_complete(asyncio.wait(self._tasks))
        loop.close()

    async def _refresh_network(self):
        while not self._aborted:
            try:
                self.__log.debug(
                    "Refreshing network state",
                    extra={"category": "network"},
                )
                await self._network_service.refresh()

                addresses = self._network_service.addresses()
                if len(addresses) <= 0:
                    self._network_address_last_rotate = None
                    self._network_addresses_index = -1
                    self.update_display_property("local_address", "No Connection")
                elif not self._network_address_last_rotate:
                    self._network_address_last_rotate = time.time()
                    self._network_addresses_index = 0
                elif time.time() - self._network_address_last_rotate > 5.0:
                    self._network_address_last_rotate = time.time()
                    self._network_addresses_index += 1

                if self._network_addresses_index >= len(addresses):
                    self._network_addresses_index = 0

                for i in range(len(addresses)):
                    address = addresses[i]
                    key = address["id"]
                    name = address["name"]
                    address = address["address"]

                    self.update_display_property(key, address)

                    if i == self._network_addresses_index:
                        addr = f"{name}: {address}"
                        self.update_display_property("local_address", addr)

            except RuntimeError as e:
                self.__log.warning(
                    "PeripheralService failed to refresh network: %s",
                    e,
                    exc_info=True,
                    extra={"category": "network"},
                )
            except Exception as e:
                self.__log.warning(
                    "PeripheralService failed to refresh network: %s",
                    e,
                    exc_info=True,
                    extra={"category": "network"},
                )

            await asyncio.sleep(5.0)

    async def _refresh_gpio(self):
        while not self._aborted:
            try:
                self.__log.debug(
                    "Refreshing GPIO devices",
                    extra={"category": "gpio"},
                )
                await self._gpio.refresh()

            except PermissionError as e:
                self._record_hardware_permission_error("GPIO", e)
            except RuntimeError as e:
                self.__log.warning(
                    "PeripheralService failed to refresh GPIOs: %s",
                    e,
                    exc_info=True,
                    extra={"category": "gpio"},
                )
            except Exception as e:
                self.__log.warning(
                    "PeripheralService failed to refresh GPIOs: %s",
                    e,
                    exc_info=True,
                    extra={"category": "gpio"},
                )

            await asyncio.sleep(0.1)

    async def _refresh_sensors(self):
        while not self._aborted:
            try:
                self.__log.debug(
                    "Refreshing sensor devices",
                    extra={"category": "sensors"},
                )
                await self._sensors.refresh()

            except PermissionError as e:
                self._record_hardware_permission_error("Sensors", e)
            except RuntimeError as e:
                self.__log.warning(
                    "PeripheralService failed to refresh sensors: %s",
                    e,
                    exc_info=True,
                    extra={"category": "sensors"},
                )
            except Exception as e:
                self.__log.warning(
                    "PeripheralService failed to refresh sensors: %s",
                    e,
                    exc_info=True,
                    extra={"category": "sensors"},
                )

            await asyncio.sleep(1.0)

    async def _refresh_displays(self):
        while not self._aborted:
            try:
                self.__log.debug(
                    "Refreshing display devices",
                    extra={"category": "displays"},
                )
                display_status_before = self._displays.status()
                await self._displays.refresh(self._display_properties)
                if self._displays.status() != display_status_before:
                    publish_dashboard_event(TOPIC_PERIPHERALS)

            except PermissionError as e:
                self._record_hardware_permission_error("Displays", e)
            except RuntimeError as e:
                self.__log.warning(
                    "PeripheralService failed to refresh displays: %s",
                    e,
                    exc_info=True,
                    extra={"category": "displays"},
                )
            except Exception as e:
                self.__log.warning(
                    "PeripheralService failed to refresh displays: %s",
                    e,
                    exc_info=True,
                    extra={"category": "displays"},
                )

            await asyncio.sleep(1.0)

    def _on_sensor_status_changed(self, event: SensorStatusChangedEvent) -> None:
        if event:
            self.__log.info(
                "Sensor %s state changed: %r",
                event.id,
                event.status,
                extra={"category": "sensors"},
            )
            status = event.status if isinstance(event.status, dict) else {}
            for metric, value in status.items():
                self.update_display_property(f"{event.id}.{metric}", value)

            for observer in self._sensor_status_changed_observers:
                observer(event)

            publish_dashboard_event(TOPIC_PERIPHERALS)

    def _on_gpio_status_changed(self, event: GpioStatusChangedEvent) -> None:
        if event:
            self.__log.info(
                "GPIO state changed: %r",
                event.status,
                extra={"category": "gpio"},
            )
            for observer in self._gpio_status_changed_observers:
                observer(event)

            publish_dashboard_event(TOPIC_PERIPHERALS)

    def _on_pin_state_changed(self, event: GpioPinStateChangedEvent) -> None:

        if event:
            self.__log.info(
                "GPIO signal %s changed to %r",
                event.id,
                event.status,
                extra={"category": "gpio"},
            )
            self.update_display_property(event.id, event.status)

            for observer in self._pin_state_changed_observers:
                observer(event)

            publish_dashboard_event(TOPIC_PERIPHERALS)
