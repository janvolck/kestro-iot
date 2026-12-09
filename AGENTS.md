# Kestro IoT — Agent Instructions

## Environment

- Development host runs Python 3.14. The usable venv is `kestro/` (`kestro/bin/python`); the `venv/` directory is a stale Python 3.12 environment built for the target device and does not work on the dev host.
- The Python package lives under `python/` (setuptools `package-dir = { "" = "python" }` in `pyproject.toml`). When running pytest without an editable install, set `PYTHONPATH=python`.
- `pytest` is installed in `kestro/`. Run tests with:
  `cd /home/jan/git/janvolck/kestro-iot && PYTHONPATH=python kestro/bin/python -m pytest tests/ -q`
- Angular builds require npm/Node (installed via nvm, see `01_setup_sdk.sh`).

## Project layout

- `python/kestro_iot/` — the device service (Flask webapp, peripherals, MQTT, zeroconf, network).
- `angular/` — dashboard frontend; build output is copied into `python/kestro_iot/webapp/static` and ships inside the wheel (self-contained artifact, intentional).
- `tests/` — pytest suite, no hardware dependencies needed for the web/controller tests.
- Numbered scripts: `01` dev setup, `02` frontend+package build (increments `build/build-number.txt`), `11`–`13` target provisioning/install, `14` build + wheel + scp + remote install, `30`–`32` debug/run.
- `rest/peripherals.rest` — manual REST smoke tests (VS Code REST Client format).

## Conventions

- Admin-only endpoints call `require_service_user_session()` from `kestro_iot/webapp/admin_auth.py` and return its error response on failure. GPIO control endpoints (`/api/kestro/peripherals/gpios/<pin>/on|off|toggle`) are intentionally public — do not add authentication to them.
- Match existing code style: type-hinted Python, module-level logging with `extra={"category": "api"}` for REST logging.
- `build/`, `kestro/`, `venv/`, `angular/node_modules/`, `angular/dist/` are build artifacts; never edit or commit them.
- Git branch: `development` is the working branch.

## Verification discipline

- Run the full test suite after backend changes; report results honestly.
- Hardware-dependent modules (Adafruit, gpiod) are not importable on the dev host without extra deps — web/controller tests must stay runnable without them.
