from configparser import ConfigParser
from typing import Any, Optional
import logging
import chevron

logger = logging.getLogger(__name__)


class BaseDisplay:
    def __init__(self, id: str, configuration: ConfigParser):

        if not configuration.has_section(id):
            raise KeyError(f"""configuration section {id} not found""")

        self.id = id
        self._configuration = configuration[id]
        self._text_format = "N/A"
        self._resolved_text: Optional[str] = None

    def formatDisplayText(self, properties: dict[str, str]):
        logger.debug("Rendering display text for %s", self.id)
        data: dict[str, Any] = {}
        
        for key, value in properties.items():
            chevron_key = key.replace(".", "_")
            data[chevron_key] = value

        resolved_text = chevron.render(template=self._text_format, data=data)
        if resolved_text != self._resolved_text:
            logger.info("Display %s text changed to %r", self.id, resolved_text)
        self._resolved_text = resolved_text
        return self._resolved_text

    def status(self) -> Optional[str]:
        return self._resolved_text

    async def refresh(self, properties: dict[str, str]): ...
