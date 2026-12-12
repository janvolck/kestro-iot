import os
import secrets
import logging
from configparser import ConfigParser
from datetime import timedelta

from .log_buffer import configure_application_logging
from .webapp.webserver import WebServer
from .webapp.controllers import (
    configuration_controller,
    events_controller,
    kestro_controller,
    network_controller,
    peripherals_controller,
)
from .network import NetworkService
from .configuration.configuration_service import ConfigurationService
from .peripherals.peripheral_service import PeripheralService
from .mqtt.mqtt_service import MqttService
from .zeroconf_service import ZeroconfPublisher

logger = logging.getLogger(__name__)


def create_app(http_port: int = 8080):
    config_path = os.getenv("KESTRO_CONFIG", "kestro.ini")

    configure_application_logging()
    logger.info("Starting Kestro IoT application")

    network_service = NetworkService()
    network_config = ConfigParser()
    network_config.read(config_path)
    network_service.load_config(network_config)
    peripheral_service = PeripheralService(network_service)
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
    network_controller.network_service = network_service
    configuration_controller.configuration_service = ConfigurationService(config_path)
    kestro_controller.configuration_service = configuration_controller.configuration_service
    configuration_controller.network_service = network_service

    webserver.add_controller(kestro_controller.api)
    webserver.add_controller(network_controller.api)
    webserver.add_controller(configuration_controller.api)
    webserver.add_controller(peripherals_controller.api)
    webserver.add_controller(events_controller.api)

    webserver.app.extensions["kestro_zeroconf_publisher"] = ZeroconfPublisher(
        http_port
    )

    logger.info("Kestro IoT application initialization completed")
    return webserver.app
