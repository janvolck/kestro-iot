import os
import secrets
from datetime import timedelta

from .log_buffer import configure_application_logging
from .webapp.webserver import WebServer
from .webapp.controllers import kestro_controller, peripherals_controller
from .peripherals.peripheral_service import PeripheralService
from .mqtt.mqtt_service import MqttService


def create_app():
    config_path = os.getenv("KESTRO_CONFIG", "kestro.ini")

    configure_application_logging()

    peripheral_service = PeripheralService()
    peripheral_service.load_config(config_path)
    peripheral_service.start()

    mqtt_service = MqttService(peripheral_service)
    mqtt_service.load_config(config_path)
    mqtt_service.start()

    webserver = WebServer(__name__)
    webserver.app.secret_key = secrets.token_bytes(32)
    webserver.app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Strict",
        PERMANENT_SESSION_LIFETIME=timedelta(minutes=30),
    )
    peripherals_controller.peripheral_service = peripheral_service

    webserver.add_controller(kestro_controller.api)
    webserver.add_controller(peripherals_controller.api)

    return webserver.app
