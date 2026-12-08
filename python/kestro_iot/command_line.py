import logging

from . import create_app
from .config import ProductionConfig

logger = logging.getLogger(__name__)


def main() -> None:
    host = "0.0.0.0"
    port = 5000
    app = create_app(http_port=port)
    app.config.from_object(ProductionConfig)
    logger.info("Starting Flask server on %s:%d", host, port)
    app.run(host=host, port=port)
