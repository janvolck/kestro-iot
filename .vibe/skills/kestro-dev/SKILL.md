---
name: kestro-dev
description: Kestro IoT build, test, deploy and remote-install workflow — venv locations, script pipeline, Angular build, target deployment over SSH, and known dev-host quirks. Load before building, testing, deploying, or provisioning the device.
user-invocable: true
---

# Kestro IoT Development Workflow

## Environments

| Environment | Location | Notes |
|---|---|---|
| Dev venv (usable) | `kestro/` | `kestro/bin/python`, Python 3.14, has Flask + pytest |
| Target venv | `venv/` | Python 3.12, built for the Raspberry Pi target; broken on dev host |
| Angular | `angular/` | Node 26 via nvm (`nvm use 26.0.0`), Angular CLI local to `angular/node_modules` |

The repo may be mounted noexec: `02_build.sh` invokes `ng` through `node .../ng.js` directly — keep that pattern if the build script changes.

## Angular architecture (v22, zoneless)

- Standalone components only; no NgModule. Bootstrap in `src/main.ts` via
  `bootstrapApplication` with `provideZonelessChangeDetection()` and
  `provideHttpClient(withInterceptorsFromDi())`.
- Zone.js is NOT in the production bundle. It is a dev-only dependency loaded
  through the test target's polyfills (`zone.js`, `zone.js/testing`); do not
  re-add it to the build polyfills.
- `src/app/core/` — services (signal-based): `theme`, `dashboard-events`
  (SSE-driven refresh ticks with a 250ms x 2s burst per event plus a
  fallback interval from [kestro] dashboard_refresh_interval_seconds in
  kestro.ini, exposed via /api/kestro/status; clamped to 1-60s, default 10s), `auth-session`, `system-status`,
  `pinout-dialog`; `src/app/core/api/` — one API service per backend area.
- `src/app/features/<name>/` — one component per dashboard section:
  `topbar`, `login-dialog`, `host-pinout-dialog`, `overview`,
  `logs-section`, `peripherals-section`, `network-section`,
  `dashboard-footer`. `app.component` is a thin shell. Each section owns
  its own polling/gating logic; add new sections as features here.
- All components: standalone, `OnPush`, signal state.
- Tests (38) run on Vitest via the `@angular/build:unit-test` builder
  (jsdom, no browser): `cd angular && npx ng test` (Node 26 via nvm first).
  Specs are Vitest-flavored: use `toBe(true)` not `toBeTrue()`,
  `expect.arrayContaining([expect.objectContaining(...)])` instead of
  `toContain(objectContaining)`, and `vi.useFakeTimers()` +
  `await vi.advanceTimersByTimeAsync(...)` instead of `fakeAsync`/`tick`.

## Test

```bash
cd <repo> && PYTHONPATH=python kestro/bin/python -m pytest tests/ -q
```

- Web/controller tests need no hardware libs. Installing light deps is fine (flask, flask-cors, flask-restful, flask-sqlalchemy, flask-jsonpify, configupdater, colorama, ifaddr, paho-mqtt, chevron, sdbus-networkmanager, smbus2, sysv_ipc, waitress, zeroconf, paramiko).
- Skip installing Adafruit/gpiod libs on the dev host.

## Build (frontend + package)

`02_build.sh` does, in order:
1. `npm ci` restore if `node_modules` is missing or built for another platform.
2. Copies themed logo assets from `logo/` into `angular/src/assets/logo/`.
3. Angular production build (`angular/dist/angular/`).
4. Increments `build/build-number.txt`, writes it into the dist.
5. Copies `index.html` to `python/kestro_iot/webapp/templates/` and JS/CSS assets to `python/kestro_iot/webapp/static/`.

Always run `02_build.sh` before deploying; `14_update_target.sh` runs it automatically.

## Deploy / remote install

`14_update_target.sh <target>` (ssh host alias):
1. Builds frontend.
2. Builds a wheel with `pip wheel --no-deps` (no version-pinning dance — wheel name is validated).
3. scp's the wheel + `11_setup_target.sh` + `12_install_systemd_unit.sh` + `udev/kestro.rules` to a temp dir on the target.
4. Runs `11_setup_target.sh` remotely; cleanup trap removes temp files.

No arguments = local self-update mode (used when running on the device itself).

Deployment hardening ideas (not yet implemented): post-deploy health check via an unauthenticated endpoint, keep previous wheel for rollback, embed version/build number in the wheel filename.

## Run / debug

- `32_run.sh` — run locally (`python -m kestro_iot` from `python/`).
- `30_debug.sh` — debugpy listener on :5678.
- `31_debug_attach.sh` — debugpy with `--wait-for-client`, uses `/etc/kestro/kestro.ini` config.

## REST surface

- Base: `http://<host>:8080/api/kestro/...`
- GPIO `on`/`off`/`toggle` are public by design (no `require_service_user_session()`).
- Admin endpoints (display properties, logs GET/DELETE, logs/raw, network changes) require service-user session auth (basic auth + sudo validation, see `admin_auth.py`).
- Manual smoke tests: `rest/peripherals.rest` (VS Code REST Client).
