import logging
import board
import digitalio

from adafruit_mcp230xx.mcp23017 import MCP23017, _MCP23017_ADDRESS
from adafruit_mcp230xx.digital_inout import DigitalInOut
from configparser import ConfigParser
from typing import Optional
from .base_gpio import BaseGpio

logger = logging.getLogger(__name__)


class Mcp23017Gpio(BaseGpio):

    _PINS = [
        "gpa0",
        "gpa1",
        "gpa2",
        "gpa3",
        "gpa4",
        "gpa5",
        "gpa6",
        "gpa7",
        "gpb0",
        "gpb1",
        "gpb2",
        "gpb3",
        "gpb4",
        "gpb5",
        "gpb6",
        "gpb7",
    ]

    def __init__(self, id: str, configuration: ConfigParser):
        super().__init__(id, configuration)

        self._configuration = configuration[id]
        self.__pin_to_gpio_id: dict[int, str] = {}
        self.__pin_states: dict[str, bool] = {}
        self.__pin_intervals: dict[str, float] = {}
        self.__pins: dict[str, DigitalInOut] = {}

        address = _MCP23017_ADDRESS
        if "address" in self._configuration:
            address = int(self._configuration["address"], 0)

        i2c = board.I2C()
        self.mcp = MCP23017(i2c, address=address)

        input_interrupts = 0
        for pin in range(0, len(self._PINS)):
            pin_id = self._PINS[pin]
            mcp_pin = self.mcp.get_pin(pin)
            gpio_config = None
            gpio_id: str = ""
            gpio_mode: Optional[str] = None
            gpio_state: Optional[digitalio.Pull] = None
            gpio_value: bool = False

            if pin_id in self._configuration and self._configuration.get(pin_id) is str:
                gpio_id = str(self._configuration.get(pin_id))
                if configuration.has_section(gpio_id):
                    gpio_config = configuration[gpio_id]

            if gpio_config:
                if "mode" in gpio_config:
                    gpio_mode = gpio_config.get("mode")

                if "state" in gpio_config:
                    __state = gpio_config.get("state")
                    if "DOWN" == __state:
                        gpio_state = digitalio.Pull.DOWN
                    elif "UP" == __state:
                        gpio_state = digitalio.Pull.UP

                if "value" in gpio_config:
                    __value = gpio_config.get("value")
                    if __value and "true" == __value.lower():
                        gpio_value = True

                if "invert_value" in gpio_config:
                    __invert = gpio_config.get("invert_value")
                    if "true" == __invert:
                        self._invert_value.append(gpio_id)

                self.__pin_to_gpio_id[pin] = gpio_id

            if gpio_mode:
                if "input" == gpio_mode or "pulses" == gpio_mode:
                    input_interrupts |= 1 << pin
                    if gpio_state is None:
                        gpio_state = digitalio.Pull.UP
                    mcp_pin.switch_to_input(pull=gpio_state)
                    self._inputs[gpio_id] = mcp_pin.value
                    self.__pins[gpio_id] = mcp_pin
                    self.__pin_states[gpio_id] = mcp_pin.value
                    
                    if "pulses" == gpio_mode:
                        self._pulses[gpio_id] = ''

                elif "output" == gpio_mode:
                    mcp_pin.switch_to_output(
                        value=self._convert_pin_state(gpio_id, gpio_value)
                    )
                    self._outputs[gpio_id] = mcp_pin.value
                    self.__pins[gpio_id] = mcp_pin
                    self.__pin_states[gpio_id] = mcp_pin.value

        self.mcp.interrupt_enable = input_interrupts
        self.mcp.interrupt_configuration = 0x0000
        self.mcp.io_control = 0x44
        self.mcp.clear_ints()

    def __del__(self):
        pass

    def status(self):
        result = {"inputs": [], "outputs": [], "pulses": []}
        inputs = []
        outputs = []
        pulses = []

        for id, input in self._inputs.items():
            inputs.append({"pin": id, "value": self._convert_pin_state(id, input)})

        for id, output in self._outputs.items():
            outputs.append({"pin": id, "value": self._convert_pin_state(id, output)})

        for id, pulse in self._pulses.items():
            pulses.append({"pin": id, "value": pulse})


        if len(inputs) > 0:
            result["inputs"] = inputs

        if len(outputs) > 0:
            result["outputs"] = outputs
            
        if len(pulses) > 0:
            result["pulses"] = pulses

        return result

    def get_pin_state(self, pin: str):
        result = None
        if pin in self.__pin_states:
            result = {
                "pin": pin,
                "value": self._convert_pin_state(pin, self.__pin_states[pin]),
            }
        else:
            raise ValueError(f"""pin {pin} not found""")

        return result

    def set_pin_state(self, pin: str, status: bool):
        if pin in self._outputs and pin in self.__pins:
            self.__pins[pin].value = self._convert_pin_state(pin, status)
        else:
            raise ValueError(f"""pin {pin} not found""")

    def toggle(self, pin):
        if pin in self._outputs and pin in self.__pins:
            self.__pins[pin].value = not self.__pins[pin].value
        else:
            raise ValueError(f"""pin {pin} not found""")

    async def refresh(self):
        flags = self.mcp.int_flag
        self.mcp.clear_ints()

        interrupts = []
        observed_flags = []
        for pin in flags:
            observed_flags.append(pin)
            if pin in self.__pin_to_gpio_id:
                gpio_id = self.__pin_to_gpio_id[pin]
                interrupts.append(gpio_id)
                logger.debug(
                    "MCP23017 GPIO device %s interrupt on hardware pin %s maps to ID %s",
                    self.id,
                    pin,
                    gpio_id,
                    extra={"category": "gpio"},
                )
            else:
                logger.debug(
                    "MCP23017 GPIO device %s interrupt on unconfigured hardware pin %s",
                    self.id,
                    pin,
                    extra={"category": "gpio"},
                )

        status_changed = False
        pin_observations = []
        for gpio_id in self.__pins:
            known_state = None
            current_state = self.__pins[gpio_id].value

            if gpio_id in self.__pin_states:
                known_state = self.__pin_states[gpio_id]

            interrupt_detected = gpio_id in interrupts
            sampled_state = current_state
            # check if we might have missed a state change via one of the interrupt flags
            if known_state == current_state and interrupt_detected:
                logger.debug(
                    "MCP23017 GPIO device %s ID %s reported an interrupt but sampled "
                    "state is unchanged (%s); assuming a missed transition",
                    self.id,
                    gpio_id,
                    current_state,
                    extra={"category": "gpio"},
                )
                current_state = not current_state

            pin_observations.append(
                f"{gpio_id}(previous={known_state}, sampled={sampled_state}, "
                f"interrupt={interrupt_detected}, resolved={current_state}, "
                f"status={self._convert_pin_state(gpio_id, current_state)})"
            )

            if known_state != current_state:
                status = self._convert_pin_state(gpio_id, current_state)
                logger.debug(
                    "MCP23017 GPIO device %s ID %s changed from %s to %s",
                    self.id,
                    gpio_id,
                    known_state,
                    current_state,
                    extra={"category": "gpio"},
                )
                logger.info(
                    "MCP23017 GPIO device %s ID %s changed from raw state %s to %s "
                    "(reported status %s)",
                    self.id,
                    gpio_id,
                    known_state,
                    current_state,
                    status,
                    extra={"category": "gpio"},
                )
                self.__pin_states[gpio_id] = current_state
                status_changed = True

                if gpio_id in self._inputs:
                    self._inputs[gpio_id] = current_state
                elif gpio_id in self._outputs:
                    self._outputs[gpio_id] = current_state

                self._publish_pin_state_changed(
                    gpio_id, status
                )

        logger.debug(
            "MCP23017 GPIO device %s refresh result: interrupt_flags=%s, "
            "pin_states=[%s], status_changed=%s",
            self.id,
            observed_flags,
            ", ".join(pin_observations) or "none",
            status_changed,
            extra={"category": "gpio"},
        )

        if status_changed:
            self._publish_status_changed(self.status())
