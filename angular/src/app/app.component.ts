import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { AfterViewChecked, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { BehaviorSubject, forkJoin, Observable, of, Subject, timer } from 'rxjs';
import { catchError, distinctUntilChanged, filter, finalize, map, switchMap, takeUntil } from 'rxjs/operators';
import {
  PeripheralPinoutChannel,
  PeripheralPinoutHostPin
} from './peripheral-pinout-dialog.component';

type RefreshInterval = 1 | 5 | 10 | 15 | 20 | 25 | 30;
type ThemePreference = 'system' | 'light' | 'dark';

interface ApplicationStatus {
  version: string;
  status: string;
  build_number?: number | null;
  device_model?: string | null;
}

type PinoutProfileId =
  | 'raspberry-pi-26'
  | 'raspberry-pi-40'
  | 'odroid-c4'
  | 'asus-tinker-board-rk3288';
type PinoutPinKind = PeripheralPinoutHostPin['kind'];

interface PinoutPin extends PeripheralPinoutHostPin {
  defaultState?: string;
  gpioExportNo?: string;
  netName?: string;
}

interface PinoutProfile {
  id: PinoutProfileId;
  label: string;
  pins: PinoutPin[];
}

interface PinoutRow {
  left: PinoutPin;
  right: PinoutPin;
}

const RASPBERRY_PI_40_PINS: PinoutPin[] = [
  { number: 1, label: '3.3V', kind: 'power' },
  { number: 2, label: '5V', kind: 'power' },
  { number: 3, label: 'GPIO2 · SDA1', kind: 'gpio' },
  { number: 4, label: '5V', kind: 'power' },
  { number: 5, label: 'GPIO3 · SCL1', kind: 'gpio' },
  { number: 6, label: 'GND', kind: 'ground' },
  { number: 7, label: 'GPIO4 · GPCLK0', kind: 'gpio' },
  { number: 8, label: 'GPIO14 · TXD0', kind: 'gpio' },
  { number: 9, label: 'GND', kind: 'ground' },
  { number: 10, label: 'GPIO15 · RXD0', kind: 'gpio' },
  { number: 11, label: 'GPIO17', kind: 'gpio' },
  { number: 12, label: 'GPIO18 · PWM0', kind: 'gpio' },
  { number: 13, label: 'GPIO27', kind: 'gpio' },
  { number: 14, label: 'GND', kind: 'ground' },
  { number: 15, label: 'GPIO22', kind: 'gpio' },
  { number: 16, label: 'GPIO23', kind: 'gpio' },
  { number: 17, label: '3.3V', kind: 'power' },
  { number: 18, label: 'GPIO24', kind: 'gpio' },
  { number: 19, label: 'GPIO10 · SPI0 MOSI', kind: 'gpio' },
  { number: 20, label: 'GND', kind: 'ground' },
  { number: 21, label: 'GPIO9 · SPI0 MISO', kind: 'gpio' },
  { number: 22, label: 'GPIO25', kind: 'gpio' },
  { number: 23, label: 'GPIO11 · SPI0 SCLK', kind: 'gpio' },
  { number: 24, label: 'GPIO8 · SPI0 CE0', kind: 'gpio' },
  { number: 25, label: 'GND', kind: 'ground' },
  { number: 26, label: 'GPIO7 · SPI0 CE1', kind: 'gpio' },
  { number: 27, label: 'GPIO0 · ID_SD', kind: 'gpio' },
  { number: 28, label: 'GPIO1 · ID_SC', kind: 'gpio' },
  { number: 29, label: 'GPIO5', kind: 'gpio' },
  { number: 30, label: 'GND', kind: 'ground' },
  { number: 31, label: 'GPIO6', kind: 'gpio' },
  { number: 32, label: 'GPIO12 · PWM0', kind: 'gpio' },
  { number: 33, label: 'GPIO13 · PWM1', kind: 'gpio' },
  { number: 34, label: 'GND', kind: 'ground' },
  { number: 35, label: 'GPIO19 · SPI1 MISO', kind: 'gpio' },
  { number: 36, label: 'GPIO16 · SPI1 CE2', kind: 'gpio' },
  { number: 37, label: 'GPIO26', kind: 'gpio' },
  { number: 38, label: 'GPIO20 · SPI1 MOSI', kind: 'gpio' },
  { number: 39, label: 'GND', kind: 'ground' },
  { number: 40, label: 'GPIO21 · SPI1 SCLK', kind: 'gpio' }
];

const odroidPin = (
  number: number,
  defaultState: string,
  gpioExportNo: string,
  netName: string,
  kind: PinoutPinKind = 'gpio'
): PinoutPin => ({
  number,
  label: gpioExportNo || netName,
  kind,
  defaultState,
  gpioExportNo,
  netName
});

const ODROID_C4_PINS: PinoutPin[] = [
  odroidPin(1, '-', '-', '3.3V', 'power'),
  odroidPin(2, '-', '-', '5.0V', 'power'),
  odroidPin(3, 'I(P/D)', 'GPIOX.17 (#493)', 'I2C0_SDA'),
  odroidPin(4, '-', '-', '5.0V', 'power'),
  odroidPin(5, 'I(P/U)', 'GPIOX.18 (#494)', 'I2C0_SCL'),
  odroidPin(6, '-', '-', 'GND', 'ground'),
  odroidPin(7, 'I(P/D)', 'GPIOX.5 (#481)', 'PWM_C'),
  odroidPin(8, 'I(P/U)', 'GPIOX.12 (#488)', 'TXD1'),
  odroidPin(9, '-', '-', 'GND', 'ground'),
  odroidPin(10, 'I(P/U)', 'GPIOX.13 (#489)', 'RXD1'),
  odroidPin(11, 'I(P/U)', 'GPIOX.3 (#479)', 'PWM_D'),
  odroidPin(12, 'I(P/U)', 'GPIOX.16 (#492)', 'PWM_E'),
  odroidPin(13, 'I(P/U)', 'GPIOX.4 (#480)', ''),
  odroidPin(14, '-', '-', 'GND', 'ground'),
  odroidPin(15, 'I(P/U)', 'GPIOX.7 (#483)', 'PWM_F'),
  odroidPin(16, 'I(P/U)', 'GPIOX.0 (#476)', ''),
  odroidPin(17, '-', '-', '3.3V', 'power'),
  odroidPin(18, 'I(P/U)', 'GPIOX.1 (#477)', ''),
  odroidPin(19, 'I(P/U)', 'GPIOX.8 (#484)', 'SPI0_MOSI'),
  odroidPin(20, '-', '-', 'GND', 'ground'),
  odroidPin(21, 'I(P/U)', 'GPIOX.9 (#485)', 'SPI0_MISO'),
  odroidPin(22, 'I(P/U)', 'GPIOX.2 (#478)', ''),
  odroidPin(23, 'I(P/U)', 'GPIOX.11 (#487)', 'SPI0_SCLK'),
  odroidPin(24, 'I(P/U)', 'GPIOX.10 (#486)', 'SPI0_CS0'),
  odroidPin(25, '-', '-', 'GND', 'ground'),
  odroidPin(26, 'I(P/D)', 'GPIOH.6 (#433)', 'SPI0_CS1'),
  odroidPin(27, 'I(P/U)', 'GPIOA.14 (#474)', 'I2C1_SDA'),
  odroidPin(28, 'I(P/U)', 'GPIOA.15 (#475)', 'I2C1_SCL'),
  odroidPin(29, 'I(P/U)', 'GPIOX.14 (#490)', ''),
  odroidPin(30, '-', '-', 'GND', 'ground'),
  odroidPin(31, 'I(P/U)', 'GPIOX.15 (#491)', ''),
  odroidPin(32, 'I(P/D)', 'GPIOH.7 (#434)', ''),
  odroidPin(33, 'I(P/U)', 'GPIOX.6 (#482)', 'PWM_A'),
  odroidPin(34, '-', '-', 'GND', 'ground'),
  odroidPin(35, 'I(P/D)', 'GPIOX.19 (#495)', 'PWM_B'),
  odroidPin(36, '-', 'GPIOH.5 (#432)', ''),
  odroidPin(37, '', '', 'ADC.AIN2', 'analog'),
  odroidPin(38, '', '', 'REF 1.8V', 'power'),
  odroidPin(39, '-', '-', 'GND', 'ground'),
  odroidPin(40, '', '', 'ADC.AIN0', 'analog')
];

const ASUS_TINKER_BOARD_RK3288_PINS: PinoutPin[] = [
  { number: 1, label: '3.3V', kind: 'power' },
  { number: 2, label: '5V', kind: 'power' },
  { number: 3, label: 'SDA.1 · CPU 252 · wPi 8', kind: 'gpio' },
  { number: 4, label: '5V', kind: 'power' },
  { number: 5, label: 'SCL.1 · CPU 253 · wPi 9', kind: 'gpio' },
  { number: 6, label: 'GND', kind: 'ground' },
  { number: 7, label: 'GPIO0C1 · CPU 17 · wPi 7', kind: 'gpio' },
  { number: 8, label: 'TxD1 · CPU 161 · wPi 15', kind: 'gpio' },
  { number: 9, label: 'GND', kind: 'ground' },
  { number: 10, label: 'RxD1 · CPU 160 · wPi 16', kind: 'gpio' },
  { number: 11, label: 'GPIO5B4 · CPU 164 · wPi 0', kind: 'gpio' },
  { number: 12, label: 'GPIO6A0 · CPU 184 · wPi 1', kind: 'gpio' },
  { number: 13, label: 'GPIO5B6 · CPU 166 · wPi 2', kind: 'gpio' },
  { number: 14, label: 'GND', kind: 'ground' },
  { number: 15, label: 'GPIO5B7 · CPU 167 · wPi 3', kind: 'gpio' },
  { number: 16, label: 'GPIO5B2 · CPU 162 · wPi 4', kind: 'gpio' },
  { number: 17, label: '3.3V', kind: 'power' },
  { number: 18, label: 'GPIO5B3 · CPU 163 · wPi 5', kind: 'gpio' },
  { number: 19, label: 'MOSI1 · CPU 257 · wPi 12', kind: 'gpio' },
  { number: 20, label: 'GND', kind: 'ground' },
  { number: 21, label: 'MISO1 · CPU 256 · wPi 13', kind: 'gpio' },
  { number: 22, label: 'GPIO5C3 · CPU 171 · wPi 6', kind: 'gpio' },
  { number: 23, label: 'SCLK1 · CPU 254 · wPi 14', kind: 'gpio' },
  { number: 24, label: 'CE0 · CPU 255 · wPi 10', kind: 'gpio' },
  { number: 25, label: 'GND', kind: 'ground' },
  { number: 26, label: 'CE1 · CPU 251 · wPi 11', kind: 'gpio' },
  { number: 27, label: 'SDA.2 · CPU 233 · wPi 30', kind: 'gpio' },
  { number: 28, label: 'SCL.2 · CPU 234 · wPi 31', kind: 'gpio' },
  { number: 29, label: 'GPIO5B5 · CPU 165 · wPi 21', kind: 'gpio' },
  { number: 30, label: 'GND', kind: 'ground' },
  { number: 31, label: 'GPIO5C0 · CPU 168 · wPi 22', kind: 'gpio' },
  { number: 32, label: 'GPIO7C7 · CPU 239 · PWM · wPi 26', kind: 'gpio' },
  { number: 33, label: 'GPIO7C6 · CPU 238 · PWM · wPi 23', kind: 'gpio' },
  { number: 34, label: 'GND', kind: 'ground' },
  { number: 35, label: 'GPIO6A1 · CPU 185 · wPi 24', kind: 'gpio' },
  { number: 36, label: 'GPIO7A7 · CPU 223 · wPi 27', kind: 'gpio' },
  { number: 37, label: 'GPIO7B0 · CPU 224 · wPi 25', kind: 'gpio' },
  { number: 38, label: 'GPIO6A3 · CPU 187 · wPi 28', kind: 'gpio' },
  { number: 39, label: 'GND', kind: 'ground' },
  { number: 40, label: 'GPIO6A4 · CPU 188 · wPi 29', kind: 'gpio' }
];

const RASPBERRY_PI_BUS_SIGNALS: Record<number, string[]> = {
  3: ['i2c-sda'],
  5: ['i2c-scl'],
  19: ['spi-mosi'],
  21: ['spi-miso'],
  23: ['spi-sck'],
  24: ['spi-cs0'],
  26: ['spi-cs1']
};
const RASPBERRY_PI_BOARD_ALIASES: Record<number, string[]> = {
  3: ['SDA'],
  5: ['SCL'],
  7: ['CE1'],
  8: ['CE0'],
  9: ['MISO'],
  10: ['MOSI'],
  11: ['SCLK', 'SCK']
};

const raspberryPi40Pinout = RASPBERRY_PI_40_PINS.map((pin) => {
  const gpioNumber = /^GPIO(\d+)/.exec(pin.label)?.[1];
  return {
    ...pin,
    boardAliases: [
      ...(gpioNumber ? [`D${gpioNumber}`] : []),
      ...(RASPBERRY_PI_BOARD_ALIASES[pin.number] ?? [])
    ],
    busSignals: RASPBERRY_PI_BUS_SIGNALS[pin.number] ?? []
  };
});

const raspberryPi26Pinout = raspberryPi40Pinout.slice(0, 26).map((pin) => {
  if (pin.number === 3) {
    return {
      ...pin,
      label: 'SDA · GPIO0 (Rev 1) / GPIO2 (Rev 2)',
      boardAliases: pin.boardAliases?.filter((alias) => alias !== 'D2')
    };
  }
  if (pin.number === 5) {
    return {
      ...pin,
      label: 'SCL · GPIO1 (Rev 1) / GPIO3 (Rev 2)',
      boardAliases: pin.boardAliases?.filter((alias) => alias !== 'D3')
    };
  }
  return pin;
});

const ODROID_C4_D_PINS = new Set([
  3, 5, 7, 8, 10, 11, 12, 13, 15, 16, 18, 19, 21, 22, 23, 24, 26, 27,
  28, 29, 31, 32, 33, 35, 36
]);
const ODROID_C4_BUS_SIGNALS: Record<number, string[]> = {
  3: ['i2c-sda'],
  5: ['i2c-scl'],
  19: ['spi-mosi'],
  21: ['spi-miso'],
  23: ['spi-sck'],
  24: ['spi-cs0'],
  26: ['spi-cs1']
};
const odroidC4Pinout = ODROID_C4_PINS.map((pin) => ({
  ...pin,
  boardAliases: [
    ...(ODROID_C4_D_PINS.has(pin.number) ? [`D${pin.number}`] : []),
    ...(pin.number === 3 ? ['SDA'] : []),
    ...(pin.number === 5 ? ['SCL'] : []),
    ...(pin.number === 23 ? ['SCLK', 'SCK'] : []),
    ...(pin.number === 19 ? ['MOSI'] : []),
    ...(pin.number === 21 ? ['MISO'] : []),
    ...(pin.number === 24 ? ['CS0', 'SPI_CS0'] : []),
    ...(pin.number === 26 ? ['CS1'] : [])
  ],
  busSignals: ODROID_C4_BUS_SIGNALS[pin.number] ?? []
}));

const PINOUT_PROFILES: PinoutProfile[] = [
  {
    id: 'raspberry-pi-26',
    label: 'Raspberry Pi 1 Model A/B (26-pin)',
    pins: raspberryPi26Pinout
  },
  {
    id: 'raspberry-pi-40',
    label: 'Raspberry Pi 1 A+/B+ and Pi 2–5 (40-pin)',
    pins: raspberryPi40Pinout
  },
  {
    id: 'odroid-c4',
    label: 'ODROID-C4 (40-pin)',
    pins: odroidC4Pinout
  },
  {
    id: 'asus-tinker-board-rk3288',
    label: 'ASUS Tinker Board / Tinker Board S (RK3288)',
    pins: ASUS_TINKER_BOARD_RK3288_PINS
  }
];

interface PeripheralSummary {
  gpio: string[];
  sensors: string[];
  displays: string[];
  hardware_permission_errors?: string[];
}

interface PeripheralDeviceSummary {
  id: string;
  type: string;
  settings: Record<string, string>;
  pins?: PeripheralPinoutChannel[];
}

interface PeripheralLiveReading {
  label: string;
  value: string;
}

interface PeripheralDeviceView extends PeripheralDeviceSummary {
  summaryDetails: PeripheralDeviceDetail[];
  liveReadings: PeripheralLiveReading[];
  resolvedText: string | null;
  statusUnavailable: boolean;
}

interface PeripheralDetailsSummary {
  gpio: PeripheralDeviceSummary[];
  sensors: PeripheralDeviceSummary[];
  displays: PeripheralDeviceSummary[];
}

interface PeripheralDeviceDetail {
  label: string;
  value: string;
}

interface GpioPin {
  pin: string;
  value: unknown;
}

interface GpioStatus {
  inputs: GpioPin[];
  outputs: GpioPin[];
  pulses: GpioPin[];
}

interface PeripheralModule {
  id: 'gpio' | 'sensors' | 'displays';
  name: string;
  description: string;
  devices: string[];
  deviceDetails: PeripheralDeviceView[];
}

interface Reading {
  name: string;
  value: string;
}

interface NetworkConnection {
  path: string;
  active: boolean;
  id: string;
  uuid: string;
  type: string;
  interface_name: string;
  autoconnect: boolean;
  ipv4_method: string;
  ssid: string;
  ipv4_address: string;
  ipv4_prefix: string;
  ipv4_gateway: string;
  shared_dhcp_range_start: string;
  shared_dhcp_range_end: string;
}

type NetworkCreationType = 'wifi' | 'ethernet';
type NetworkIpv4Method = 'auto' | 'manual' | 'link-local' | 'disabled' | 'shared';

interface NetworkConnectionStatus {
  id: string;
  uuid: string;
  type: string;
  interface_name: string;
  active: boolean;
  ip_addresses: string[];
  monitor_name?: string | null;
}

interface MonitoredNetworkInterface {
  id: string;
  interface: string;
  name: string;
}

interface PinStatus {
  name: string;
  kind: 'Input' | 'Output' | 'Pulse';
  value: string;
}

interface ApplicationLogEntry {
  timestamp: string;
  level: string;
  category: string;
  logger: string;
  message: string;
}

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.css'],
    standalone: false
})
export class AppComponent implements OnInit, OnDestroy, AfterViewChecked {
  private readonly destroyed = new Subject<void>();
  private readonly refreshInterval = new BehaviorSubject<RefreshInterval>(10);
  private systemThemeQuery: MediaQueryList | null = null;
  private logRequestGeneration = 0;
  private logScrollPending = false;

  @ViewChild('logScrollContainer') private logScrollContainer?: ElementRef<HTMLDivElement>;

  refreshIntervalSeconds: RefreshInterval = 10;
  themePreference: ThemePreference = 'system';
  brandLogoUrl = 'assets/logo/kestro-logo-light-theme.svg';
  applicationState: 'checking' | 'online' | 'offline' = 'checking';
  applicationVersion = '';
  applicationBuildNumber: number | null = null;
  applicationStatus = '';
  deviceModel: string | null = null;
  showPinoutDialog = false;
  pinoutProfileId: PinoutProfileId | null = null;
  selectedPeripheralPinoutType: string | null = null;
  selectedPeripheralPinoutDevice: PeripheralDeviceSummary | null = null;
  peripheralError = false;
  peripheralDetailsError = false;
  hardwarePermissionErrors: string[] = [];
  gpioError = false;
  gpioActionError = '';
  gpioTogglePending: Record<string, boolean> = {};
  sensorError = false;
  displayError = false;
  networkError = false;
  networkSaving = false;
  networkSaveMessage = '';
  networkDeleting = false;
  networkDeleteMessage = '';
  networkActivatingUuid: string | null = null;
  networkActivationConnectionUuid = '';
  networkActivationMessage = '';
  networkActivationError = false;
  networkCreating = false;
  networkNewType: NetworkCreationType = 'wifi';
  networkNewSsid = '';
  networkNewPassword = '';
  networkConfigError = false;
  networkAdminLoggingIn = false;
  networkAdminUsername = '';
  networkAdminPassword = '';
  networkAdminAuthorized = false;
  networkAdminError = '';
  showLoginDialog = false;
  showUserMenu = false;
  applicationRestarting = false;
  applicationRestartMessage = '';
  showLogs = false;
  logsUnavailable = false;
  logsActionError = '';
  applicationLogs: ApplicationLogEntry[] = [];
  readonly logLevels = ['DEBUG', 'INFO', 'WARNING', 'ERROR'];
  selectedLogLevels: Record<string, boolean> = {};
  selectedLogCategories: Record<string, boolean> = {};
  activeLogFilter: 'level' | 'category' | null = null;
  clearingLogs = false;
  scrollLockEnabled = true;
  lastChecked: Date | null = null;
  readings: Reading[] = [];
  pinStatuses: PinStatus[] = [];
  networkStatusConnections: NetworkConnectionStatus[] = [];
  networkConnections: NetworkConnection[] = [];
  monitoredNetworkInterfaces: MonitoredNetworkInterface[] = [];
  networkMonitorInterfaceToAdd = '';
  networkMonitorLoading = false;
  networkMonitorSaving = false;
  networkMonitorMessage = '';
  networkMonitorError = false;
  selectedNetworkConnection: NetworkConnection | null = null;
  networkExpanded = true;

  peripheralModules: PeripheralModule[] = [
    { id: 'gpio', name: 'GPIO', description: 'Digital inputs, outputs, and pulse counters', devices: [], deviceDetails: [] },
    { id: 'sensors', name: 'Sensors', description: 'Configured sensor devices', devices: [], deviceDetails: [] },
    { id: 'displays', name: 'Displays', description: 'Configured display devices', devices: [], deviceDetails: [] }
  ];

  private readonly onSystemThemeChange = (): void => {
    if (this.themePreference === 'system') {
      this.applyTheme();
    }
  };

  constructor(private readonly http: HttpClient) {}

  ngOnInit(): void {
    const storedTheme = window.localStorage.getItem('kestro-theme');
    if (storedTheme === 'system' || storedTheme === 'light' || storedTheme === 'dark') {
      this.themePreference = storedTheme;
    }
    this.systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemThemeQuery.addEventListener('change', this.onSystemThemeChange);
    this.applyTheme();
    this.restoreNetworkAdminSession();

    timer(2_000, 3_000)
      .pipe(
        filter(() => this.showLogs),
        switchMap(() => this.fetchLogs()),
        takeUntil(this.destroyed)
      )
      .subscribe(({ response, generation }) => {
        if (generation === this.logRequestGeneration) {
          this.updateLogs(response);
        }
      });

    this.refreshInterval
      .pipe(
        distinctUntilChanged(),
        switchMap((seconds) => timer(0, seconds * 1_000).pipe(
          switchMap(() => forkJoin({
            application: this.http.get<ApplicationStatus>('/api/kestro/status').pipe(catchError(() => of(null))),
            summary: this.http.get<PeripheralSummary>('/api/kestro/peripherals/summary').pipe(catchError(() => of(null))),
            details: this.http.get<PeripheralDetailsSummary>(
              '/api/kestro/configuration/peripherals/summary'
            ).pipe(catchError(() => of(null))),
            gpio: this.http.get<GpioStatus>('/api/kestro/peripherals/gpios').pipe(catchError(() => of(null))),
            sensors: this.http.get<Record<string, unknown>>('/api/kestro/peripherals/sensors').pipe(catchError(() => of(null))),
            displayStatus: this.http.get<Record<string, string | null>>(
              '/api/kestro/peripherals/displays'
            ).pipe(catchError(() => of(null))),
            networkStatus: this.http.get<NetworkConnectionStatus[]>(
              '/api/kestro/network/status'
            ).pipe(catchError(() => of(null))),
            network: this.networkAdminAuthorized
              ? this.http.get<NetworkConnection[]>('/api/kestro/network')
                .pipe(catchError((error: HttpErrorResponse) => {
                  if (error.status === 401) {
                    this.expireNetworkAdminSession();
                  }
                  return of(null);
                }))
              : of(null)
          }))
        )),
        takeUntil(this.destroyed)
      )
      .subscribe(({
        application,
        summary,
        details,
        gpio,
        sensors,
        displayStatus,
        networkStatus,
        network
      }) => {
        this.applicationState = application ? 'online' : 'offline';
        if (application) {
          const reportedDeviceModel = application.device_model ?? null;
          if (reportedDeviceModel !== this.deviceModel) {
            this.deviceModel = reportedDeviceModel;
            this.pinoutProfileId = reportedDeviceModel
              ? this.detectPinoutProfile(reportedDeviceModel)
              : null;
          }
        }
        if (application && this.applicationRestarting) {
          this.applicationRestarting = false;
          this.applicationRestartMessage = 'Application restarted';
        }
        this.applicationVersion = application?.version ?? '';
        this.applicationBuildNumber = application?.build_number ?? null;
        this.applicationStatus = application?.status ?? '';
        this.lastChecked = new Date();

        this.peripheralError = summary === null;
        this.hardwarePermissionErrors = summary?.hardware_permission_errors ?? [];
        this.peripheralDetailsError = details === null;
        this.peripheralModules = this.peripheralModules.map((module) => ({
          ...module,
          devices: summary?.[module.id] ?? [],
          deviceDetails: this.getPeripheralDeviceViews(
            module.id,
            details?.[module.id] ?? [],
            gpio,
            sensors,
            displayStatus
          )
        }));

        this.gpioError = gpio === null;
        this.displayError = displayStatus === null;
        this.pinStatuses = gpio
          ? [
              ...gpio.inputs.map((pin) => this.toPinStatus(pin, 'Input')),
              ...gpio.outputs.map((pin) => this.toPinStatus(pin, 'Output')),
              ...gpio.pulses.map((pin) => this.toPinStatus(pin, 'Pulse'))
            ]
          : [];

        this.sensorError = sensors === null;
        this.readings = sensors
          ? Object.entries(sensors).map(([name, value]) => ({
              name,
              value: this.formatValue(value)
            }))
          : [];
        this.networkError = networkStatus === null;
        if (networkStatus !== null) {
          this.networkStatusConnections = this.preserveNetworkConnectionOrder(
            this.networkStatusConnections,
            networkStatus
          );
        }
        this.networkConfigError = this.networkAdminAuthorized && network === null;
        if (this.networkAdminAuthorized && network !== null) {
          this.updateNetworkConnections(network);
        }
      });
  }

  ngOnDestroy(): void {
    this.systemThemeQuery?.removeEventListener('change', this.onSystemThemeChange);
    this.destroyed.next();
    this.destroyed.complete();
  }

  ngAfterViewChecked(): void {
    if (!this.scrollLockEnabled || !this.logScrollPending || !this.logScrollContainer) {
      return;
    }

    const container = this.logScrollContainer.nativeElement;
    container.scrollTop = container.scrollHeight;
    this.logScrollPending = false;
  }

  get availableLogCategories(): string[] {
    return [...new Set(this.applicationLogs.map((entry) => entry.category))]
      .sort((left, right) => left.localeCompare(right));
  }

  get filteredApplicationLogs(): ApplicationLogEntry[] {
    return this.applicationLogs.filter((entry) =>
      this.isLogLevelSelected(entry.level) &&
      this.isLogCategorySelected(entry.category)
    );
  }

  isLogLevelSelected(level: string): boolean {
    return this.selectedLogLevels[level] !== false;
  }

  isLogCategorySelected(category: string): boolean {
    return this.selectedLogCategories[category] !== false;
  }

  setLogLevelSelected(level: string, event: Event): void {
    const selected = (event.target as HTMLInputElement).checked;
    this.selectedLogLevels = { ...this.selectedLogLevels, [level]: selected };
  }

  setLogCategorySelected(category: string, event: Event): void {
    const selected = (event.target as HTMLInputElement).checked;
    this.selectedLogCategories = { ...this.selectedLogCategories, [category]: selected };
  }

  toggleLogFilter(filter: 'level' | 'category'): void {
    this.activeLogFilter = this.activeLogFilter === filter ? null : filter;
  }

  toggleScrollLock(): void {
    this.scrollLockEnabled = !this.scrollLockEnabled;
    if (this.scrollLockEnabled) {
      this.logScrollPending = true;
    }
  }

  toggleLogs(): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    this.showLogs = !this.showLogs;
    if (this.showLogs) {
      this.refreshLogs();
    }
  }

  toggleGpioOutput(pin: PinStatus): void {
    if (pin.kind !== 'Output' || this.gpioTogglePending[pin.name]) {
      return;
    }

    const previousValue = pin.value;
    const toggledValue = previousValue === 'High' ? 'Low' : 'High';
    this.gpioActionError = '';
    this.gpioTogglePending = { ...this.gpioTogglePending, [pin.name]: true };
    this.http.post<void>(
      `/api/kestro/peripherals/gpios/${encodeURIComponent(pin.name)}/toggle`,
      null
    ).pipe(takeUntil(this.destroyed)).subscribe({
      next: () => {
        const currentPin = this.pinStatuses.find((status) => status.name === pin.name);
        if (currentPin?.value === previousValue) {
          currentPin.value = toggledValue;
        }
        this.gpioTogglePending = { ...this.gpioTogglePending, [pin.name]: false };
      },
      error: () => {
        this.gpioTogglePending = { ...this.gpioTogglePending, [pin.name]: false };
        this.gpioActionError = `Could not toggle GPIO output "${pin.name}".`;
      }
    });
  }

  clearLogs(): void {
    if (!this.networkAdminAuthorized || this.clearingLogs) {
      return;
    }

    this.clearingLogs = true;
    this.logsActionError = '';
    const generation = ++this.logRequestGeneration;
    this.http.delete<void>('/api/kestro/peripherals/logs').subscribe({
      next: () => {
        if (generation !== this.logRequestGeneration) {
          return;
        }
        this.logRequestGeneration += 1;
        this.applicationLogs = [];
        this.logsUnavailable = false;
        this.logsActionError = '';
        this.activeLogFilter = null;
        this.logScrollPending = false;
        this.clearingLogs = false;
      },
      error: (error: HttpErrorResponse) => {
        this.clearingLogs = false;
        if (error.status === 401) {
          this.expireNetworkAdminSession();
          return;
        }
        this.logsActionError = 'Could not clear application logs.';
      }
    });
  }

  toggleAccountMenu(): void {
    if (!this.networkAdminAuthorized) {
      this.showLoginDialog = true;
      this.showUserMenu = false;
      return;
    }

    this.showUserMenu = !this.showUserMenu;
  }

  openPinoutDialog(): void {
    this.showPinoutDialog = true;
  }

  openPeripheralPinout(type: string, device: PeripheralDeviceSummary | null = null): void {
    this.selectedPeripheralPinoutType = type;
    this.selectedPeripheralPinoutDevice = device;
  }

  closePeripheralPinoutDialog(): void {
    this.selectedPeripheralPinoutType = null;
    this.selectedPeripheralPinoutDevice = null;
  }

  openHostPinoutFromPeripheral(): void {
    this.closePeripheralPinoutDialog();
    this.openPinoutDialog();
  }

  closePinoutDialog(): void {
    this.showPinoutDialog = false;
  }

  selectPinoutProfile(profileId: PinoutProfileId | null): void {
    this.pinoutProfileId = profileId;
  }

  get pinoutProfiles(): PinoutProfile[] {
    return PINOUT_PROFILES;
  }

  get activePinoutProfile(): PinoutProfile | null {
    return PINOUT_PROFILES.find((profile) => profile.id === this.pinoutProfileId) ?? null;
  }

  get pinoutRows(): PinoutRow[] {
    const profile = PINOUT_PROFILES.find((item) => item.id === this.pinoutProfileId);
    if (!profile) {
      return [];
    }

    const rows: PinoutRow[] = [];
    for (let index = 0; index < profile.pins.length; index += 2) {
      rows.push({ left: profile.pins[index], right: profile.pins[index + 1] });
    }
    return rows;
  }

  private detectPinoutProfile(model: string): PinoutProfileId | null {
    const normalizedModel = model.toLowerCase();
    if (normalizedModel.includes('odroid-c4')) {
      return 'odroid-c4';
    }

    if (
      (normalizedModel.includes('rk3288') && normalizedModel.includes('tinker')) ||
      (/tinker[\s-]*board/.test(normalizedModel) &&
        !/tinker[\s-]*board\s+(?:2s?|3n?)\b/.test(normalizedModel))
    ) {
      return 'asus-tinker-board-rk3288';
    }

    if (!normalizedModel.includes('raspberry pi')) {
      return null;
    }

    if (/raspberry pi\s+[2-5]\b/.test(normalizedModel)) {
      return 'raspberry-pi-40';
    }

    const originalPiOne = /raspberry pi.*\bmodel [ab]\b/.test(normalizedModel) &&
      !/\bplus\b|\b[ab]\+/.test(normalizedModel);
    return originalPiOne ? 'raspberry-pi-26' : 'raspberry-pi-40';
  }

  closeLoginDialog(): void {
    if (this.networkAdminLoggingIn) {
      return;
    }

    this.showLoginDialog = false;
    this.networkAdminPassword = '';
  }

  setRefreshInterval(seconds: RefreshInterval): void {
    this.refreshIntervalSeconds = seconds;
    this.refreshInterval.next(seconds);
  }

  setThemePreference(preference: ThemePreference): void {
    this.themePreference = preference;
    window.localStorage.setItem('kestro-theme', preference);
    this.applyTheme();
  }

  private applyTheme(): void {
    const isDark = this.themePreference === 'dark' ||
      (this.themePreference === 'system' && this.systemThemeQuery?.matches === true);
    const theme = isDark ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    this.brandLogoUrl = `assets/logo/kestro-logo-${theme}-theme.svg`;

    const favicon = document.querySelector<HTMLLinkElement>('#app-favicon');
    if (favicon) {
      favicon.href = `assets/logo/kestro-favicon-${theme}-theme.svg`;
    }
  }

  private fetchLogs(): Observable<{
    response: { logs: ApplicationLogEntry[] } | null;
    generation: number;
  }> {
    const generation = this.logRequestGeneration;
    return this.http.get<{ logs: ApplicationLogEntry[] }>('/api/kestro/peripherals/logs')
      .pipe(
        map((response) => ({ response, generation })),
        catchError((error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.expireNetworkAdminSession();
          }
          return of({ response: null, generation });
        })
      );
  }

  private refreshLogs(): void {
    this.fetchLogs().subscribe(({ response, generation }) => {
      if (generation === this.logRequestGeneration) {
        this.updateLogs(response);
      }
    });
  }

  private refreshNetworkConnections(): void {
    this.refreshNetworkMonitors();
    this.http.get<NetworkConnection[]>('/api/kestro/network')
      .subscribe({
        next: (connections) => {
          if (this.networkAdminAuthorized) {
            this.updateNetworkConnections(connections);
          }
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.expireNetworkAdminSession();
            return;
          }
          this.networkConfigError = true;
        }
      });
  }

  private refreshNetworkMonitors(): void {
    this.networkMonitorLoading = true;
    this.networkMonitorError = false;
    this.networkMonitorMessage = '';
    this.http.get<MonitoredNetworkInterface[]>(
      '/api/kestro/configuration/network/interfaces'
    ).pipe(finalize(() => this.networkMonitorLoading = false)).subscribe({
      next: (interfaces) => {
        if (!this.networkAdminAuthorized) {
          return;
        }
        this.monitoredNetworkInterfaces = interfaces;
        this.applyMonitoredNetworkInterfaces();
        if (!this.availableNetworkMonitorConnections.some(
          (connection) => connection.interface_name === this.networkMonitorInterfaceToAdd
        )) {
          this.networkMonitorInterfaceToAdd = '';
        }
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.expireNetworkAdminSession();
          return;
        }
        this.networkMonitorError = true;
        this.networkMonitorMessage =
          `Could not load monitored interfaces: ${this.networkRequestError(error)}`;
      }
    });
  }

  private saveNetworkMonitorRequest(
    request: Observable<MonitoredNetworkInterface[]>,
    successMessage: string
  ): void {
    if (!this.networkAdminAuthorized || this.networkMonitorSaving) {
      return;
    }

    this.networkMonitorSaving = true;
    this.networkMonitorError = false;
    this.networkMonitorMessage = '';
    request.pipe(finalize(() => this.networkMonitorSaving = false)).subscribe({
      next: (interfaces) => {
        if (!this.networkAdminAuthorized) {
          return;
        }
        this.monitoredNetworkInterfaces = interfaces;
        this.networkMonitorInterfaceToAdd = '';
        this.applyMonitoredNetworkInterfaces();
        this.networkMonitorMessage = successMessage;
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.expireNetworkAdminSession();
          return;
        }
        this.networkMonitorError = true;
        this.networkMonitorMessage =
          `Could not update monitored interfaces: ${this.networkRequestError(error)}`;
      }
    });
  }

  private applyMonitoredNetworkInterfaces(): void {
    const namesByInterface = new Map(
      this.monitoredNetworkInterfaces.map((item) => [item.interface, item.name])
    );
    this.networkStatusConnections = this.networkStatusConnections.map((connection) => ({
      ...connection,
      monitor_name: namesByInterface.get(connection.interface_name) ?? null
    }));
  }

  private restoreNetworkAdminSession(): void {
    this.http.get<void>('/api/kestro/network/session')
      .pipe(takeUntil(this.destroyed))
      .subscribe({
        next: () => {
          this.networkAdminAuthorized = true;
          this.refreshNetworkConnections();
        },
        error: (error: HttpErrorResponse) => {
          if (error.status !== 401) {
            this.networkAdminError =
              `Could not verify the existing login session: ${this.networkRequestError(error)}`;
          }
        }
      });
  }

  private updateNetworkConnections(connections: NetworkConnection[]): void {
    this.networkConfigError = false;
    this.networkConnections = this.preserveNetworkConnectionOrder(
      this.networkConnections,
      connections
    );
    const selectedConnection = this.selectedNetworkConnection
      ? connections.find(
        (connection) => connection.uuid === this.selectedNetworkConnection?.uuid
      )
      : undefined;
    if (
      !this.networkCreating
      && this.selectedNetworkConnection
      && (!selectedConnection || this.isNetworkConnectionReadOnly(selectedConnection))
    ) {
      this.selectedNetworkConnection = null;
    }
  }

  private preserveNetworkConnectionOrder<T extends { uuid: string }>(
    current: T[],
    incoming: T[]
  ): T[] {
    const incomingByUuid = new Map(incoming.map((connection) => [connection.uuid, connection]));
    const existing = current
      .map((connection) => incomingByUuid.get(connection.uuid))
      .filter((connection): connection is T => connection !== undefined);
    const existingUuids = new Set(existing.map((connection) => connection.uuid));
    return [...existing, ...incoming.filter((connection) => !existingUuids.has(connection.uuid))];
  }

  private updateLogs(response: { logs: ApplicationLogEntry[] } | null): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    this.logsUnavailable = response === null;
    if (response) {
      this.applicationLogs = response.logs;
      this.logsActionError = '';
      this.logScrollPending = true;
    }
  }

  restartApplication(): void {
    if (!this.networkAdminAuthorized || this.applicationRestarting) {
      return;
    }

    this.applicationRestarting = true;
    this.applicationRestartMessage = '';
    this.http.post<{ status: string }>('/api/kestro/restart', {}).subscribe({
      next: () => {
        this.applicationState = 'offline';
        this.applicationRestartMessage = 'Restarting application';
      },
      error: (error: HttpErrorResponse) => {
        this.applicationRestarting = false;
        if (error.status === 401) {
          this.expireNetworkAdminSession();
          return;
        }
        this.applicationRestartMessage = 'Could not restart application';
      }
    });
  }

  formatValue(value: unknown): string {
    if (value === null || value === undefined) {
      return '—';
    }

    if (typeof value === 'boolean') {
      return value ? 'On' : 'Off';
    }

    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }

  private getPeripheralDeviceViews(
    moduleId: PeripheralModule['id'],
    devices: PeripheralDeviceSummary[],
    gpio: GpioStatus | null,
    sensors: Record<string, unknown> | null,
    displayStatus: Record<string, string | null> | null
  ): PeripheralDeviceView[] {
    return devices.map((device) => {
      if (moduleId === 'gpio') {
        return {
          ...device,
          summaryDetails: this.formattedDeviceDetails(device),
          liveReadings: this.gpioLiveReadings(device, gpio),
          resolvedText: null,
          statusUnavailable: gpio === null
        };
      }

      if (moduleId === 'sensors') {
        return {
          ...device,
          summaryDetails: this.formattedDeviceDetails(device),
          liveReadings: this.sensorLiveReadings(device, sensors),
          resolvedText: null,
          statusUnavailable: sensors === null
        };
      }

      const hasDisplayStatus = displayStatus !== null
        && Object.prototype.hasOwnProperty.call(displayStatus, device.id);
      return {
        ...device,
        summaryDetails: this.formattedDeviceDetails(device),
        liveReadings: [],
        resolvedText: hasDisplayStatus ? displayStatus[device.id] : null,
        statusUnavailable: !hasDisplayStatus
      };
    });
  }

  private gpioLiveReadings(
    device: PeripheralDeviceSummary,
    gpio: GpioStatus | null
  ): PeripheralLiveReading[] {
    if (gpio === null) {
      return [];
    }

    const livePins = [
      ...gpio.inputs.map((pin) => ({ ...pin, kind: 'Input' })),
      ...gpio.outputs.map((pin) => ({ ...pin, kind: 'Output' })),
      ...gpio.pulses.map((pin) => ({ ...pin, kind: 'Pulse' }))
    ];

    return (device.pins ?? []).map((configuredPin) => {
      const livePin = livePins.find((pin) => pin.pin === configuredPin.id);
      const mode = configuredPin.settings['mode'];
      const kind = livePin?.kind ?? (mode ? this.capitalize(mode) : 'I/O');
      return {
        label: `${configuredPin.id} · ${kind}`,
        value: livePin
          ? this.formatGpioValue(livePin.value, kind)
          : 'Waiting for status…'
      };
    });
  }

  private formatGpioValue(value: unknown, kind: string): string {
    if (kind === 'Input' || kind === 'Output') {
      if (value === true) {
        return 'High';
      }
      if (value === false) {
        return 'Low';
      }
    }
    return this.formatValue(value);
  }

  private sensorLiveReadings(
    device: PeripheralDeviceSummary,
    sensors: Record<string, unknown> | null
  ): PeripheralLiveReading[] {
    if (sensors === null) {
      return [];
    }

    const prefix = `${device.id}.`;
    return Object.entries(sensors)
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, value]) => {
        const metric = name.slice(prefix.length);
        const measurement = this.formatMeasurement(value);
        const units: Record<string, string> = {
          humidity: '%',
          temperature: ' °C',
          voltage: ' V',
          current: ' A',
          distance: ' cm'
        };
        return {
          label: this.capitalize(metric),
          value: value === null || value === undefined
            ? 'Waiting for reading…'
            : `${measurement}${units[metric] ?? ''}`
        };
      });
  }

  private formatMeasurement(value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(Number(value.toFixed(2)));
    }
    return this.formatValue(value);
  }

  private capitalize(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  formattedDeviceDetails(device: PeripheralDeviceSummary): PeripheralDeviceDetail[] {
    const settings = device.settings;
    const details: PeripheralDeviceDetail[] = [];
    const dimensionKeys = new Set<string>();

    if (settings['width'] && settings['height']) {
      details.push({
        label: 'Resolution',
        value: `${settings['width']} × ${settings['height']} px`
      });
      dimensionKeys.add('width');
      dimensionKeys.add('height');
    } else if (settings['cols'] && settings['rows']) {
      details.push({
        label: 'Size',
        value: `${settings['cols']} × ${settings['rows']} characters`
      });
      dimensionKeys.add('cols');
      dimensionKeys.add('rows');
    }

    const labels: Record<string, string> = {
      connection: 'Connection',
      brightness: 'Brightness',
      text_format: 'Text template',
      pin: 'Pin',
      trigger_pin: 'Trigger pin',
      echo_pin: 'Echo pin',
      pin_cs: 'Chip select pin',
      pin_dc: 'Data / command pin',
      pin_reset: 'Reset pin'
    };
    for (const [name, value] of Object.entries(settings)) {
      if (dimensionKeys.has(name) || name === 'text_format') {
        continue;
      }

      const label = name === 'address'
        ? device.type === 'ssd1306' && settings['connection'] === 'spi'
          ? 'Address'
          : 'I²C address'
        : labels[name] ?? `${name.toUpperCase()} pin`;
      details.push({ label, value });
    }

    if (device.type === 'ssd1306' || device.type === 'hd44780') {
      details.push({
        label: 'Text template',
        value: settings['text_format'] || 'Not configured'
      });
    }
    return details;
  }

  selectNetworkConnection(connection: NetworkConnection): void {
    this.networkCreating = false;
    this.networkNewSsid = '';
    this.networkNewPassword = '';
    this.selectedNetworkConnection = { ...connection };
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
  }

  startNetworkConnectionCreation(): void {
    if (!this.networkAdminAuthorized || this.networkSaving) {
      return;
    }

    this.networkExpanded = true;
    this.networkCreating = true;
    this.networkNewType = 'wifi';
    this.networkNewSsid = '';
    this.networkNewPassword = '';
    this.selectedNetworkConnection = {
      path: '',
      active: false,
      id: '',
      uuid: '',
      type: '802-11-wireless',
      interface_name: '',
      autoconnect: true,
      ipv4_method: 'auto',
      ssid: '',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    };
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
  }

  setNetworkCreationType(type: NetworkCreationType): void {
    this.networkNewType = type;
    this.networkNewSsid = '';
    this.networkNewPassword = '';
    if (this.selectedNetworkConnection) {
      this.selectedNetworkConnection.type = type === 'wifi'
        ? '802-11-wireless'
        : '802-3-ethernet';
    }
  }

  setNetworkIpv4Method(method: NetworkIpv4Method): void {
    if (!this.selectedNetworkConnection) {
      return;
    }

    this.selectedNetworkConnection.ipv4_method = method;
    if (method !== 'manual' && method !== 'shared') {
      this.selectedNetworkConnection.ipv4_address = '';
      this.selectedNetworkConnection.ipv4_prefix = '';
      this.selectedNetworkConnection.ipv4_gateway = '';
    }
    if (method !== 'shared') {
      this.selectedNetworkConnection.shared_dhcp_range_start = '';
      this.selectedNetworkConnection.shared_dhcp_range_end = '';
    }
  }

  cancelNetworkConnectionCreation(): void {
    if (this.networkSaving) {
      return;
    }

    this.networkCreating = false;
    this.networkNewSsid = '';
    this.networkNewPassword = '';
    this.selectedNetworkConnection = null;
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
  }

  selectNetworkConnectionByUuid(uuid: string): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    const statusConnection = this.networkStatusConnections.find(
      (connection) => connection.uuid === uuid
    );
    const connection = this.networkConnections.find((item) => item.uuid === uuid);
    if (
      (statusConnection && this.isNetworkConnectionReadOnly(statusConnection))
      || (connection && this.isNetworkConnectionReadOnly(connection))
    ) {
      this.networkCreating = false;
      this.networkNewSsid = '';
      this.networkNewPassword = '';
      this.selectedNetworkConnection = null;
      return;
    }

    if (!this.networkCreating && this.selectedNetworkConnection?.uuid === uuid) {
      this.selectedNetworkConnection = null;
      this.networkNewPassword = '';
      this.networkSaveMessage = '';
      this.networkDeleteMessage = '';
      return;
    }

    if (connection) {
      this.selectNetworkConnection(connection);
    }
  }

  isNetworkConnectionReadOnly(
    connection: Pick<NetworkConnection, 'id' | 'interface_name'>
  ): boolean {
    return connection.id === 'lo' || connection.interface_name === 'lo';
  }

  get availableNetworkMonitorConnections(): NetworkConnectionStatus[] {
    const monitoredInterfaces = new Set(
      this.monitoredNetworkInterfaces.map((item) => item.interface)
    );
    const availableInterfaces = new Set<string>();

    return this.networkStatusConnections.filter((connection) => {
      const interfaceName = connection.interface_name;
      if (
        !interfaceName
        || this.isNetworkConnectionReadOnly(connection)
        || monitoredInterfaces.has(interfaceName)
        || !!connection.monitor_name
        || availableInterfaces.has(interfaceName)
        || !this.networkMonitorTypeLabel(connection.type)
      ) {
        return false;
      }

      availableInterfaces.add(interfaceName);
      return true;
    });
  }

  networkMonitorTypeLabel(type: string): string {
    if (type === '802-3-ethernet' || type === 'ethernet') {
      return 'Ethernet';
    }
    if (type === '802-11-wireless' || type === 'wireless') {
      return 'Wireless';
    }
    return '';
  }

  addMonitoredNetworkInterface(): void {
    if (!this.networkAdminAuthorized || this.networkMonitorSaving) {
      return;
    }

    const connection = this.availableNetworkMonitorConnections.find(
      (item) => item.interface_name === this.networkMonitorInterfaceToAdd
    );
    if (!connection) {
      this.networkMonitorError = true;
      this.networkMonitorMessage = 'Select an available network interface.';
      return;
    }

    this.saveNetworkMonitorRequest(
      this.http.post<MonitoredNetworkInterface[]>(
        '/api/kestro/configuration/network/interfaces',
        {
          interface: connection.interface_name,
          name: connection.interface_name,
          type: connection.type
        }
      ),
      'Network interface added to monitoring'
    );
  }

  saveMonitoredNetworkInterface(monitor: MonitoredNetworkInterface): void {
    if (!this.networkAdminAuthorized || this.networkMonitorSaving) {
      return;
    }

    const name = monitor.name.trim();
    if (!name) {
      this.networkMonitorError = true;
      this.networkMonitorMessage = 'A display name is required.';
      return;
    }

    monitor.name = name;
    this.saveNetworkMonitorRequest(
      this.http.put<MonitoredNetworkInterface[]>(
        `/api/kestro/configuration/network/interfaces/${encodeURIComponent(monitor.id)}`,
        { name }
      ),
      'Monitor name saved'
    );
  }

  removeMonitoredNetworkInterface(monitor: MonitoredNetworkInterface): void {
    this.saveNetworkMonitorRequest(
      this.http.delete<MonitoredNetworkInterface[]>(
        `/api/kestro/configuration/network/interfaces/${encodeURIComponent(monitor.id)}`
      ),
      'Network interface removed from monitoring'
    );
  }

  activateNetworkConnection(connection: NetworkConnectionStatus): void {
    if (connection.active || this.networkActivatingUuid !== null) {
      return;
    }

    this.networkActivatingUuid = connection.uuid;
    this.networkActivationConnectionUuid = connection.uuid;
    this.networkActivationMessage = '';
    this.networkActivationError = false;
    this.http.post<{ active: boolean }>(
      `/api/kestro/network/${encodeURIComponent(connection.uuid)}/activate`,
      {}
    ).pipe(finalize(() => this.networkActivatingUuid = null)).subscribe({
      next: () => {
        this.networkActivationMessage = 'Activation requested';
      },
      error: (error: HttpErrorResponse) => {
        this.networkActivationError = true;
        this.networkActivationMessage =
          `Could not activate connection: ${this.networkRequestError(error)}`;
      }
    });
  }

  loginNetworkAdmin(): void {
    if (this.networkAdminLoggingIn) {
      return;
    }

    this.networkAdminError = '';
    this.networkAdminLoggingIn = true;
    this.http.post(
      '/api/kestro/network/auth',
      {},
      { headers: this.sudoLoginHeaders() }
    ).subscribe({
      next: () => {
        this.networkAdminLoggingIn = false;
        this.networkAdminAuthorized = true;
        this.networkAdminPassword = '';
        this.showLoginDialog = false;
        this.showUserMenu = false;
        this.refreshNetworkConnections();
      },
      error: (error: HttpErrorResponse) => {
        this.networkAdminLoggingIn = false;
        this.networkAdminPassword = '';
        this.networkAdminError = this.networkRequestError(error);
      }
    });
  }

  logoutNetworkAdmin(): void {
    this.showUserMenu = false;
    this.http.post('/api/kestro/network/logout', {})
      .subscribe({
        next: () => this.clearNetworkAdminState(''),
        error: () => this.clearNetworkAdminState(
          'Could not end the server session. Refresh the page before leaving this device.'
        )
      });
  }

  deleteNetworkConnection(): void {
    if (
      !this.networkAdminAuthorized
      || this.networkCreating
      || !this.selectedNetworkConnection
      || this.isNetworkConnectionReadOnly(this.selectedNetworkConnection)
      || this.networkDeleting
    ) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    if (!window.confirm(`Delete network connection "${connection.id || connection.uuid}"?`)) {
      return;
    }

    this.networkDeleting = true;
    this.networkDeleteMessage = '';
    this.http.delete(`/api/kestro/network/${encodeURIComponent(connection.uuid)}`)
      .pipe(finalize(() => this.networkDeleting = false))
      .subscribe({
        next: () => {
          this.networkConnections = this.networkConnections.filter(
            (item) => item.uuid !== connection.uuid
          );
          this.networkStatusConnections = this.networkStatusConnections.filter(
            (item) => item.uuid !== connection.uuid
          );
          this.selectedNetworkConnection = null;
          this.networkDeleteMessage = 'Connection deleted';
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.expireNetworkAdminSession();
            return;
          }
          this.networkDeleteMessage = `Could not delete connection: ${this.networkRequestError(error)}`;
        }
      });
  }

  saveNetworkConnection(): void {
    if (
      !this.networkAdminAuthorized
      || !this.selectedNetworkConnection
      || this.isNetworkConnectionReadOnly(this.selectedNetworkConnection)
      || this.networkSaving
    ) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    const creating = this.networkCreating;
    const connectionType = this.networkNewType;
    this.networkSaving = true;
    this.networkSaveMessage = '';
    const request = creating
      ? this.http.post<NetworkConnection>('/api/kestro/network', {
        type: connectionType,
        id: connection.id,
        interface_name: connection.interface_name,
        autoconnect: connection.autoconnect,
        ssid: connectionType === 'wifi' ? this.networkNewSsid : '',
        password: connectionType === 'wifi' ? this.networkNewPassword : '',
        ipv4_method: connection.ipv4_method,
        ipv4_address: connection.ipv4_address,
        ipv4_prefix: connection.ipv4_prefix,
        ipv4_gateway: connection.ipv4_gateway,
        shared_dhcp_range_start: connection.shared_dhcp_range_start,
        shared_dhcp_range_end: connection.shared_dhcp_range_end
      })
      : this.http.put<NetworkConnection>(
        `/api/kestro/network/${encodeURIComponent(connection.uuid)}`,
        {
          id: connection.id,
          interface_name: connection.interface_name,
          autoconnect: connection.autoconnect,
          ipv4_method: connection.ipv4_method,
          ipv4_address: connection.ipv4_address,
          ipv4_prefix: connection.ipv4_prefix,
          ipv4_gateway: connection.ipv4_gateway,
          shared_dhcp_range_start: connection.shared_dhcp_range_start,
          shared_dhcp_range_end: connection.shared_dhcp_range_end,
          ...(connection.type === '802-11-wireless'
            ? { ssid: connection.ssid, password: this.networkNewPassword }
            : {})
        }
      );
    request.pipe(finalize(() => this.networkSaving = false)).subscribe({
      next: (updated) => {
        if (creating) {
          this.networkCreating = false;
          this.networkNewSsid = '';
          this.networkNewPassword = '';
          this.networkConnections = [
            ...this.networkConnections.filter((item) => item.uuid !== updated.uuid),
            { ...updated, active: false }
          ];
          this.networkStatusConnections = [
            ...this.networkStatusConnections.filter((item) => item.uuid !== updated.uuid),
            {
              id: updated.id,
              uuid: updated.uuid,
              type: updated.type,
              interface_name: updated.interface_name,
              active: false,
              ip_addresses: []
            }
          ];
          this.selectedNetworkConnection = { ...updated, active: false };
          this.networkSaveMessage = 'Connection created';
          return;
        }

        this.selectedNetworkConnection = { ...updated, active: connection.active };
        this.networkNewPassword = '';
        this.networkConnections = this.networkConnections.map((item) =>
          item.uuid === updated.uuid ? { ...updated, active: connection.active } : item
        );
        this.networkStatusConnections = this.networkStatusConnections.map((item) =>
          item.uuid === updated.uuid
            ? { ...item, id: updated.id, interface_name: updated.interface_name }
            : item
        );
        this.networkSaveMessage = 'Connection saved';
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.expireNetworkAdminSession();
          return;
        }
        this.networkSaveMessage = `Could not save connection: ${this.networkRequestError(error)}`;
      }
    });
  }

  private toPinStatus(pin: GpioPin, kind: PinStatus['kind']): PinStatus {
    return {
      name: pin.pin,
      kind,
      value: this.formatGpioValue(pin.value, kind)
    };
  }

  private sudoLoginHeaders(): HttpHeaders {
    const encodedCredentials = new TextEncoder()
      .encode(`${this.networkAdminUsername}:${this.networkAdminPassword}`);
    const binaryCredentials = Array.from(
      encodedCredentials,
      (byte) => String.fromCharCode(byte)
    ).join('');
    const credentials = btoa(binaryCredentials);
    return new HttpHeaders({ Authorization: `Basic ${credentials}` });
  }

  private networkRequestError(error: HttpErrorResponse): string {
    const body = error.error;
    const message = body !== null
      && typeof body === 'object'
      && 'error' in body
      && typeof body.error === 'string'
      ? body.error
      : '';
    if (error.status === 401) {
      return 'invalid system username/password or the account lacks sudo access';
    }
    if (error.status === 403) {
      return 'request was denied';
    }
    if (error.status === 503) {
      return message || 'NetworkManager operation failed; see Application Logs for details';
    }
    return message || 'request failed; see Application Logs for details';
  }

  private expireNetworkAdminSession(): void {
    this.clearNetworkAdminState('Login session expired. Sign in again.');
    this.showLoginDialog = true;
  }

  onConfigurationSessionExpired(): void {
    this.expireNetworkAdminSession();
  }

  private clearNetworkAdminState(error: string): void {
    this.logRequestGeneration += 1;
    this.networkAdminAuthorized = false;
    this.showLoginDialog = false;
    this.showUserMenu = false;
    this.networkAdminLoggingIn = false;
    this.networkAdminUsername = '';
    this.networkAdminPassword = '';
    this.networkAdminError = error;
    this.applicationRestarting = false;
    this.showLogs = false;
    this.logsUnavailable = false;
    this.logsActionError = '';
    this.applicationLogs = [];
    this.selectedLogLevels = {};
    this.selectedLogCategories = {};
    this.activeLogFilter = null;
    this.clearingLogs = false;
    this.logScrollPending = false;
    this.networkConfigError = false;
    this.networkConnections = [];
    this.selectedNetworkConnection = null;
    this.networkCreating = false;
    this.networkNewSsid = '';
    this.networkNewPassword = '';
    this.networkSaving = false;
    this.networkDeleting = false;
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
    this.monitoredNetworkInterfaces = [];
    this.networkMonitorInterfaceToAdd = '';
    this.networkMonitorLoading = false;
    this.networkMonitorSaving = false;
    this.networkMonitorMessage = '';
    this.networkMonitorError = false;
  }
}
