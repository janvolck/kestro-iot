#!/usr/bin/env python3

import sys
from pathlib import Path

import chevron


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(f"Usage: {Path(sys.argv[0]).name} <user> <home>")

    user, home = sys.argv[1:]
    if not user or "\n" in user or not Path(home).is_absolute() or "\n" in home:
        raise SystemExit("Error: user and an absolute home directory are required")

    template_path = Path(__file__).with_name("kestro-iot.service.mustache")
    template = template_path.read_text(encoding="utf-8")
    service = chevron.render(
        template=template,
        data={"user": user, "home": home},
    )
    sys.stdout.write(service)


if __name__ == "__main__":
    main()
