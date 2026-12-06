import logging

from . import create_app
from .config import DevelopmentConfig

logger = logging.getLogger("kestro_iot")

if __name__ == "__main__":

    app = create_app()
    app.config.from_object(DevelopmentConfig)
    host = "0.0.0.0"
    port = 5000
    logger.info("Starting Flask development server on %s:%d", host, port)
    app.run(host=host, port=port, use_reloader=False)
