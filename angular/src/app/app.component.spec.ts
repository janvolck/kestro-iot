import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AppComponent } from './app.component';
import { ConfigurationPanelComponent } from './configuration-panel.component';
import { PeripheralPinoutDialogComponent } from './peripheral-pinout-dialog.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('AppComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
    declarations: [
        AppComponent,
        ConfigurationPanelComponent,
        PeripheralPinoutDialogComponent
    ],
    imports: [FormsModule],
    providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
}).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    window.localStorage.removeItem('kestro-theme');
    document.documentElement.removeAttribute('data-theme');
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
    fixture.destroy();
  });

  it('persists and applies the selected theme', () => {
    const fixture = TestBed.createComponent(AppComponent);

    fixture.componentInstance.setThemePreference('dark');

    expect(window.localStorage.getItem('kestro-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(fixture.componentInstance.brandLogoUrl)
      .toBe('assets/logo/kestro-logo-dark-theme.svg');
    fixture.destroy();
  });

  it('logs in and loads network tools with the account menu closed', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.networkAdminUsername = 'jan';
    fixture.componentInstance.networkAdminPassword = 'secret';

    fixture.componentInstance.loginNetworkAdmin();

    const login = httpMock.expectOne('/api/kestro/network/auth');
    expect(login.request.headers.get('Authorization'))
      .toBe(`Basic ${btoa('jan:secret')}`);
    login.flush(null);

    httpMock.expectOne('/api/kestro/network').flush([]);
    httpMock.expectOne('/api/kestro/configuration/network/interfaces').flush([]);
    expect(fixture.componentInstance.networkAdminAuthorized).toBeTrue();
    expect(fixture.componentInstance.networkAdminPassword).toBe('');
    expect(fixture.componentInstance.showUserMenu).toBeFalse();
    fixture.destroy();
  });

  it('adds, renames, and removes monitored network interfaces', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.networkStatusConnections = [{
      id: 'Wired',
      uuid: 'wired-uuid',
      type: '802-3-ethernet',
      interface_name: 'end0',
      active: true,
      ip_addresses: []
    }];
    component.networkMonitorInterfaceToAdd = 'end0';

    component.addMonitoredNetworkInterface();
    const addRequest = httpMock.expectOne('/api/kestro/configuration/network/interfaces');
    expect(addRequest.request.method).toBe('POST');
    expect(addRequest.request.body).toEqual({
      interface: 'end0',
      name: 'end0',
      type: '802-3-ethernet'
    });
    addRequest.flush([{
      id: 'odroidc4.network.ethernet',
      interface: 'end0',
      name: 'end0'
    }]);
    expect(component.networkStatusConnections[0].monitor_name).toBe('end0');

    const monitor = component.monitoredNetworkInterfaces[0];
    monitor.name = 'lan';
    component.saveMonitoredNetworkInterface(monitor);
    const renameRequest = httpMock.expectOne(
      '/api/kestro/configuration/network/interfaces/odroidc4.network.ethernet'
    );
    expect(renameRequest.request.method).toBe('PUT');
    expect(renameRequest.request.body).toEqual({ name: 'lan' });
    renameRequest.flush([{
      id: monitor.id,
      interface: 'end0',
      name: 'lan'
    }]);
    expect(component.networkStatusConnections[0].monitor_name).toBe('lan');

    component.removeMonitoredNetworkInterface(monitor);
    const removeRequest = httpMock.expectOne(
      '/api/kestro/configuration/network/interfaces/odroidc4.network.ethernet'
    );
    expect(removeRequest.request.method).toBe('DELETE');
    removeRequest.flush([]);
    expect(component.networkStatusConnections[0].monitor_name).toBeNull();
    fixture.destroy();
  });

  it('marks monitored interfaces in the network connections overview', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.networkStatusConnections = [{
      id: 'Wired',
      uuid: 'wired-uuid',
      type: '802-3-ethernet',
      interface_name: 'end0',
      active: true,
      ip_addresses: [],
      monitor_name: 'lan'
    }];
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();

    const label = (fixture.nativeElement as HTMLElement)
      .querySelector('.network-interface-label.monitored');
    expect(label?.textContent).toContain('end0');
    expect(label?.textContent).toContain('Monitored: lan');
    fixture.destroy();
  });

  it('places the show/hide logs action in the account menu', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.networkAdminAuthorized = true;
    fixture.componentInstance.showUserMenu = true;
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [],
      sensors: [],
      displays: []
    });

    const compiled = fixture.nativeElement as HTMLElement;
    const toggle = compiled.querySelector<HTMLButtonElement>('.user-menu .logs-toggle');
    expect(toggle?.textContent).toContain('Show logs');
    expect(compiled.querySelector('.topbar-actions > .logs-toggle')).toBeNull();

    toggle?.click();
    const logsRequest = httpMock.expectOne('/api/kestro/peripherals/logs');
    logsRequest.flush({ logs: [] });
    fixture.detectChanges();

    expect(compiled.querySelector('.user-menu .logs-toggle')?.textContent).toContain('Hide logs');
    expect(compiled.querySelector('#application-logs')).not.toBeNull();
    fixture.destroy();
  });

  it('filters log entries by checkbox-selected severity and category', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.applicationLogs = [
      {
        timestamp: '2026-12-06T15:00:00+01:00',
        level: 'DEBUG',
        category: 'gpio',
        logger: 'kestro_iot.peripherals.gpio',
        message: 'refresh started'
      },
      {
        timestamp: '2026-12-06T15:00:01+01:00',
        level: 'INFO',
        category: 'gpio',
        logger: 'kestro_iot.peripherals.gpio',
        message: 'pin changed'
      },
      {
        timestamp: '2026-12-06T15:00:02+01:00',
        level: 'WARNING',
        category: 'network',
        logger: 'kestro_iot.network',
        message: 'network refresh failed'
      }
    ];

    component.selectedLogLevels = { DEBUG: false, WARNING: false, ERROR: false };
    expect(component.filteredApplicationLogs.map((entry) => entry.message))
      .toEqual(['pin changed']);

    component.selectedLogLevels = {};
    component.selectedLogCategories = { gpio: false };
    expect(component.filteredApplicationLogs.map((entry) => entry.message))
      .toEqual(['network refresh failed']);
    expect(component.availableLogCategories).toEqual(['gpio', 'network']);
    fixture.destroy();
  });

  it('shows four log columns and keeps filter controls available when all levels are hidden', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    const component = fixture.componentInstance;
    component.showLogs = true;
    component.networkAdminAuthorized = true;
    component.applicationLogs = [{
      timestamp: '2026-12-06T15:00:00+01:00',
      level: 'INFO',
      category: 'api',
      logger: 'kestro_iot.webapp',
      message: 'request completed'
    }];
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/configuration/peripherals')
      .flush({ gpio: [], sensors: [], displays: [] });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(Array.from(compiled.querySelectorAll('.log-table thead th'))
      .map((heading) => heading.textContent?.trim().replace(/\s+/g, ' ')))
      .toEqual(['Timestamp', 'Level', 'Category', 'Message']);
    expect(compiled.querySelector('.log-table time')?.textContent)
      .toMatch(/\.\d{3}/);

    compiled.querySelector<HTMLButtonElement>('[aria-label="Filter by level"]')?.click();
    fixture.detectChanges();
    const infoCheckbox = compiled.querySelectorAll<HTMLInputElement>(
      '.log-filter-menu input'
    )[1];
    expect(infoCheckbox).toBeDefined();
    if (infoCheckbox) {
      infoCheckbox.checked = false;
      infoCheckbox.dispatchEvent(new Event('change'));
    }
    fixture.detectChanges();

    expect(component.filteredApplicationLogs).toEqual([]);
    expect(compiled.querySelector('.log-table-scroll')).not.toBeNull();
    expect(compiled.querySelector('[aria-label="Filter by level"]')).not.toBeNull();
    fixture.destroy();
  });

  it('clears logs and ignores a GET response that was already in flight', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.toggleLogs();
    const pendingLogs = httpMock.expectOne((request) =>
      request.url === '/api/kestro/peripherals/logs' && request.method === 'GET'
    );

    component.clearLogs();
    const clearRequest = httpMock.expectOne((request) =>
      request.url === '/api/kestro/peripherals/logs' && request.method === 'DELETE'
    );
    expect(clearRequest.request.method).toBe('DELETE');
    clearRequest.flush(null);
    pendingLogs.flush({
      logs: [{
        timestamp: '2026-12-06T15:00:00+01:00',
        level: 'INFO',
        category: 'api',
        logger: 'kestro_iot.webapp',
        message: 'stale response'
      }]
    });

    expect(component.applicationLogs).toEqual([]);
    expect(component.clearingLogs).toBeFalse();
    fixture.destroy();
  });

  it('toggles scroll lock and identifies the enabled state', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;

    expect(component.scrollLockEnabled).toBeTrue();
    component.toggleScrollLock();
    expect(component.scrollLockEnabled).toBeFalse();
    component.toggleScrollLock();
    expect(component.scrollLockEnabled).toBeTrue();
    fixture.destroy();
  });

  it('shows application health, configured devices, and live readings', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(fixture.componentInstance.networkAdminAuthorized).toBeFalse();
    tick();

    httpMock.expectOne('/api/kestro/status').flush({
      version: '1.0',
      status: 'Running',
      build_number: 27,
      device_model: 'Hardkernel ODROID-C4'
    });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: ['board'],
      sensors: ['room', 'power'],
      displays: ['oled']
    });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary').flush({
      gpio: [{
        id: 'board',
        type: 'board',
        settings: {},
        pins: [
          { pin: 'GPIO17', id: 'button', settings: { mode: 'input' } },
          { pin: 'GPIO18', id: 'relay', settings: { mode: 'output' } }
        ]
      }],
      sensors: [
        { id: 'room', type: 'dht22', settings: { pin: 'D4' } },
        { id: 'power', type: 'ina260', settings: { address: '64' } }
      ],
      displays: [{
        id: 'oled',
        type: 'ssd1306',
        settings: {
          connection: 'i2c',
          address: '0x3C',
          width: '128',
          height: '64',
          text_format: '{{ local_address }}'
        }
      }]
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [{ pin: 'button', value: true }],
      outputs: [{ pin: 'relay', value: false }],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({
      'room.temperature': 21.5,
      'room.humidity': 50,
      'power.voltage': 5,
      'power.current': 0.2
    });
    httpMock.expectOne('/api/kestro/peripherals/displays')
      .flush({ oled: 'Kestro 192.168.1.20' });
    httpMock.expectOne('/api/kestro/network/status').flush([
      {
        id: 'Home WiFi',
        uuid: 'home-uuid',
        type: 'wifi',
        interface_name: 'wlan0',
        active: true
      },
      {
        id: 'Ethernet',
        uuid: 'ethernet-uuid',
        type: 'ethernet',
        interface_name: 'eth0',
        active: false
      }
    ]);

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
    expect(compiled.querySelector('.health-detail')?.textContent).toContain('Build #27');
    expect(compiled.querySelector('.device-model')?.textContent).toContain('Hardkernel ODROID-C4');
    const peripheralTables = compiled.querySelectorAll('.configuration-category');
    expect(peripheralTables.length).toBe(3);
    expect(peripheralTables[0].textContent).toContain('GPIO');
    expect(peripheralTables[1].textContent).toContain('Sensors');
    expect(peripheralTables[2].textContent).toContain('Displays');
    expect(compiled.querySelectorAll('.peripheral-device-row').length).toBe(4);
    expect(compiled.querySelector('.device-status-label')?.textContent).toContain('Active');
    expect(compiled.textContent).toContain('room.temperature');
    expect(compiled.textContent).toContain('21.5');
    expect(compiled.textContent).toContain('ssd1306');
    const gpioRow = peripheralTables[0].querySelector<HTMLButtonElement>(
      '.peripheral-row-toggle'
    );
    gpioRow?.click();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('button · Input: High');
    expect(compiled.textContent).toContain('relay · Output: Low');
    expect(compiled.textContent).toContain('GPIO17 → button');

    const sensorRows = Array.from(
      peripheralTables[1].querySelectorAll<HTMLButtonElement>('.peripheral-row-toggle')
    );
    sensorRows[0]?.click();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('Temperature: 21.5 °C');
    expect(compiled.textContent).toContain('Humidity: 50%');
    sensorRows[1]?.click();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('Voltage: 5 V');
    expect(compiled.textContent).toContain('Current: 0.2 A');

    const displayRow = peripheralTables[2].querySelector<HTMLButtonElement>(
      '.peripheral-row-toggle'
    );
    displayRow?.click();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('I²C address: 0x3C');
    expect(compiled.textContent).toContain('Resolution: 128 × 64 px');
    expect(compiled.textContent).toContain('Text template: {{ local_address }}');
    expect(compiled.querySelector('.display-preview')?.textContent?.trim())
      .toBe('Kestro 192.168.1.20');
    expect(compiled.querySelector('.network-section')).not.toBeNull();
    const networkCollapse = compiled.querySelector<HTMLButtonElement>(
      '.network-section .section-collapse-toggle'
    );
    const networkContent = compiled.querySelector<HTMLDivElement>(
      '#network-connections-content'
    );
    expect(networkCollapse?.getAttribute('aria-expanded')).toBe('true');
    networkCollapse?.click();
    fixture.detectChanges();
    expect(networkCollapse?.getAttribute('aria-expanded')).toBe('false');
    expect(networkContent?.hidden).toBeTrue();
    networkCollapse?.click();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('Home WiFi');
    expect(compiled.textContent).toContain('Active');
    expect(compiled.textContent).toContain('Ethernet');
    expect(compiled.textContent).toContain('Available');
    expect(compiled.querySelector('.network-editor')).toBeNull();
    expect(compiled.querySelector('.configuration-device')).toBeNull();
    expect(compiled.querySelector('app-configuration-panel')).not.toBeNull();
    expect(compiled.querySelector('[role="dialog"]')).toBeNull();

    const outputToggle = compiled.querySelector<HTMLButtonElement>('.gpio-output-toggle');
    expect(compiled.querySelectorAll('.gpio-output-toggle').length).toBe(1);
    expect(outputToggle?.getAttribute('aria-label'))
      .toBe('Toggle relay output (currently Low)');
    expect(outputToggle?.getAttribute('aria-pressed')).toBe('false');
    expect(outputToggle?.textContent).toContain('Click to toggle');
    expect(outputToggle?.querySelector('.gpio-switch')?.textContent).toContain('OFF');
    outputToggle?.click();
    const toggleRequest = httpMock.expectOne(
      '/api/kestro/peripherals/gpios/relay/toggle'
    );
    expect(toggleRequest.request.method).toBe('POST');
    toggleRequest.flush(null);
    fixture.detectChanges();
    expect(outputToggle?.textContent).toContain('High');
    expect(outputToggle?.getAttribute('aria-pressed')).toBe('true');
    expect(outputToggle?.querySelector('.gpio-switch')?.classList.contains('is-on')).toBe(true);
    expect(outputToggle?.querySelector('.gpio-switch')?.textContent).toContain('ON');

    const displayDriver = Array.from(
      compiled.querySelectorAll<HTMLButtonElement>('.device-driver')
    ).find((button) => button.getAttribute('aria-label') === 'Show pinout for ssd1306');
    displayDriver?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('.peripheral-pinout-dialog')?.textContent)
      .toContain('I²C connection');
    expect(compiled.querySelector('.peripheral-pinout-dialog')?.textContent)
      .toContain('Configured I²C address: 0x3C');
    compiled.querySelector<HTMLButtonElement>(
      '.peripheral-pinout-dialog [aria-label="Close peripheral pinout"]'
    )?.click();
    fixture.detectChanges();

    compiled.querySelector<HTMLButtonElement>('.account-button')?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('[role="dialog"]')).not.toBeNull();
    fixture.destroy();
  }));

  it('keeps the dashboard available and explains hardware permission recovery', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    tick();

    httpMock.expectOne('/api/kestro/status').flush({
      version: '1.0',
      status: 'Running'
    });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: [],
      hardware_permission_errors: ['GPIO', 'Sensors']
    });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({});
    httpMock.expectOne('/api/kestro/peripherals/displays').flush({});
    httpMock.expectOne('/api/kestro/network/status').flush([]);

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
    expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
      .toContain('Permission was denied');
    expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
      .toContain('./11_setup_target.sh');
    expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
      .toContain('udev');
    fixture.destroy();
  }));

  it('opens the autodetected ODROID-C4 pinout and lists its 40 header pins', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    tick();

    httpMock.expectOne('/api/kestro/status').flush({
      version: '1.0',
      status: 'Running',
      device_model: 'Hardkernel ODROID-C4'
    });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({});
    httpMock.expectOne('/api/kestro/peripherals/displays').flush({});
    httpMock.expectOne('/api/kestro/network/status').flush([]);

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('.pinout-link')?.click();
    fixture.detectChanges();

    expect(compiled.querySelector('#pinout-title')?.textContent).toContain('Header pinout');
    expect(fixture.componentInstance.pinoutProfileId).toBe('odroid-c4');
    const odroidRows = compiled.querySelectorAll('.pinout-odroid-row');
    expect(odroidRows.length).toBe(20);
    expect(odroidRows[1].querySelectorAll('span')[1].textContent).toContain('GPIOX.17 (#493)');
    expect(odroidRows[1].querySelectorAll('span')[2].textContent).toContain('I2C0_SDA');
    expect(compiled.textContent).toContain('I2C1_SCL');
    expect(compiled.textContent).toContain('SPI0_MOSI');
    expect(compiled.textContent).toContain('PWM_A');
    expect(odroidRows[18].querySelectorAll('span')[2].textContent).toContain('ADC.AIN2');
    expect(odroidRows[19].querySelectorAll('span')[5].textContent).toContain('ADC.AIN0');
    expect(compiled.textContent).toContain('I(P/D)');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 3)?.boardAliases).toContain('D3');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 3)?.busSignals).toContain('i2c-sda');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 24)?.busSignals).toContain('spi-cs0');
    fixture.destroy();
  }));

  it('selects the ASUS Tinker Board RK3288 profile from its detected model', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/network/session')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    tick();

    httpMock.expectOne('/api/kestro/status').flush({
      version: '1.0',
      status: 'Running',
      device_model: 'Tinker-RK3288'
    });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({});
    httpMock.expectOne('/api/kestro/peripherals/displays').flush({});
    httpMock.expectOne('/api/kestro/network/status').flush([]);

    expect(fixture.componentInstance.pinoutProfileId).toBe('asus-tinker-board-rk3288');
    expect(fixture.componentInstance.pinoutRows.length).toBe(20);
    expect(fixture.componentInstance.pinoutRows[1].left.label).toContain('SDA.1');
    expect(fixture.componentInstance.pinoutRows[19].right.label).toContain('GPIO6A4');

    fixture.componentInstance.selectPinoutProfile('raspberry-pi-40');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 15)?.boardAliases).toContain('D22');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 3)?.busSignals).toContain('i2c-sda');

    fixture.componentInstance.selectPinoutProfile('raspberry-pi-26');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 3)?.boardAliases).not.toContain('D2');
    expect(fixture.componentInstance.activePinoutProfile?.pins
      .find((pin) => pin.number === 3)?.label).toContain('Rev 1');
    fixture.destroy();
  }));

  it('restores an authenticated server session on page load', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    httpMock.expectOne('/api/kestro/network/session').flush(null);
    expect(fixture.componentInstance.networkAdminAuthorized).toBeTrue();
    httpMock.expectOne('/api/kestro/network').flush([]);
    httpMock.expectOne('/api/kestro/configuration/network/interfaces').flush([]);

    tick();
    httpMock.expectOne('/api/kestro/status').flush({
      version: '1.0',
      status: 'Running'
    });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({});
    httpMock.expectOne('/api/kestro/peripherals/displays').flush({});
    httpMock.expectOne('/api/kestro/network/status').flush([]);
    httpMock.expectOne('/api/kestro/network').flush([]);

    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [],
      sensors: [],
      displays: []
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.logs-raw-link')).not.toBeNull();
    fixture.destroy();
  }));

  it('expands and collapses an admin connection row when selected repeatedly', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.networkConnections = [{
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'home-uuid',
      type: '802-11-wireless',
      interface_name: 'wlan0',
      autoconnect: true,
      ssid: 'Home',
      ipv4_method: 'auto',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    }];

    component.selectNetworkConnectionByUuid('home-uuid');
    expect(component.selectedNetworkConnection?.uuid).toBe('home-uuid');

    component.selectNetworkConnectionByUuid('home-uuid');
    expect(component.selectedNetworkConnection).toBeNull();
    fixture.destroy();
  });

  it('marks loopback connections read-only and does not open their editor', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.networkStatusConnections = [{
      id: 'Loopback',
      uuid: 'loopback-uuid',
      type: 'loopback',
      interface_name: 'lo',
      active: false,
      ip_addresses: []
    }];
    component.networkConnections = [{
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Loopback',
      uuid: 'loopback-uuid',
      type: 'loopback',
      interface_name: 'lo',
      autoconnect: false,
      ssid: '',
      ipv4_method: 'disabled',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    }];

    component.selectNetworkConnectionByUuid('loopback-uuid');

    expect(component.isNetworkConnectionReadOnly(component.networkStatusConnections[0])).toBeTrue();
    expect(component.selectedNetworkConnection).toBeNull();
    fixture.destroy();
  });

  it('creates Wi-Fi connections with credentials and clears the password on success', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.networkExpanded = false;
    component.startNetworkConnectionCreation();
    expect(component.networkExpanded).toBeTrue();
    component.selectedNetworkConnection!.id = 'Home Wi-Fi';
    component.networkNewSsid = 'Home';
    component.networkNewPassword = 'secure-password';

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      type: 'wifi',
      id: 'Home Wi-Fi',
      interface_name: '',
      autoconnect: true,
      ssid: 'Home',
      password: 'secure-password',
      ipv4_method: 'auto',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'new-uuid',
      type: '802-11-wireless',
      interface_name: '',
      autoconnect: true,
      ipv4_method: 'auto'
    });

    expect(component.networkCreating).toBeFalse();
    expect(component.networkNewPassword).toBe('');
    expect(component.selectedNetworkConnection?.uuid).toBe('new-uuid');
    expect(component.networkSaveMessage).toBe('Connection created');
    fixture.destroy();
  });

  it('creates shared connections with a custom IPv4 address and DHCP range', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.startNetworkConnectionCreation();
    component.setNetworkCreationType('ethernet');
    component.setNetworkIpv4Method('shared');
    component.selectedNetworkConnection!.ipv4_address = '192.0.2.1';
    component.selectedNetworkConnection!.ipv4_prefix = '24';
    component.selectedNetworkConnection!.shared_dhcp_range_start = '192.0.2.100';
    component.selectedNetworkConnection!.shared_dhcp_range_end = '192.0.2.200';

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network');
    expect(request.request.body).toEqual({
      type: 'ethernet',
      id: '',
      interface_name: '',
      autoconnect: true,
      ssid: '',
      password: '',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Shared connection',
      uuid: 'shared-uuid',
      type: '802-3-ethernet',
      interface_name: '',
      autoconnect: true,
      ipv4_method: 'shared'
    });

    expect(component.networkSaveMessage).toBe('Connection created');
    fixture.destroy();
  });

  it('saves editable Wi-Fi and IPv4 fields for an existing connection', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.selectNetworkConnection({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'home-uuid',
      type: '802-11-wireless',
      interface_name: 'wlan0',
      autoconnect: true,
      ssid: 'Old SSID',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });
    component.selectedNetworkConnection!.ssid = 'New SSID';
    component.networkNewPassword = 'new-password';

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network/home-uuid');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      id: 'Home Wi-Fi',
      interface_name: 'wlan0',
      autoconnect: true,
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200',
      ssid: 'New SSID',
      password: 'new-password'
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'home-uuid',
      type: '802-11-wireless',
      interface_name: 'wlan0',
      autoconnect: true,
      ssid: 'New SSID',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });

    expect(component.networkNewPassword).toBe('');
    expect(component.networkSaveMessage).toBe('Connection saved');
    fixture.destroy();
  });

  it('lets user mode request activation of an available saved connection', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    const connection = {
      id: 'Home WiFi',
      uuid: 'home-uuid',
      type: 'wifi',
      interface_name: 'wlan0',
      active: false,
      ip_addresses: []
    };

    component.activateNetworkConnection(connection);

    const request = httpMock.expectOne('/api/kestro/network/home-uuid/activate');
    expect(request.request.method).toBe('POST');
    request.flush({ active: true });

    expect(component.networkActivationMessage).toBe('Activation requested');
    expect(component.networkActivationError).toBeFalse();
    expect(component.networkActivatingUuid).toBeNull();
    fixture.destroy();
  });

  it('shows server creation errors and re-enables the create action', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    component.networkAdminAuthorized = true;
    component.startNetworkConnectionCreation();
    component.networkNewSsid = 'Home';
    component.networkNewPassword = 'secure-password';

    component.saveNetworkConnection();
    httpMock.expectOne('/api/kestro/network').flush(
      { error: 'Could not create connection: NetworkManager permission denied' },
      { status: 503, statusText: 'Service Unavailable' }
    );

    expect(component.networkSaving).toBeFalse();
    expect(component.networkSaveMessage)
      .toContain('NetworkManager permission denied');
    fixture.destroy();
  });
});
