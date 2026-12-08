import logging

from . import create_app
from .config import DevelopmentConfig

logger = logging.getLogger("kestro_iot")

if __name__ == "__main__":

    host = "0.0.0.0"
    port = 5000
    app = create_app(http_port=port)
    app.config.from_object(DevelopmentConfig)
    logger.info("Starting Flask development server on %s:%d", host, port)
    app.run(host=host, port=port, use_reloader=False)
