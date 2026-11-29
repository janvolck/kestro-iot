import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { BehaviorSubject, forkJoin, of, Subject, timer } from 'rxjs';
import { catchError, distinctUntilChanged, filter, switchMap, takeUntil } from 'rxjs/operators';

type RefreshInterval = 1 | 5 | 10 | 15 | 20 | 25 | 30;
type ThemePreference = 'system' | 'light' | 'dark';

interface ApplicationStatus {
  version: string;
  status: string;
}

interface PeripheralSummary {
  gpio: string[];
  sensors: string[];
  displays: string[];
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
  id: keyof PeripheralSummary;
  name: string;
  description: string;
  devices: string[];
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
}

interface NetworkConnectionStatus {
  id: string;
  uuid: string;
  type: string;
  interface_name: string;
  active: boolean;
}

interface PinStatus {
  name: string;
  kind: string;
  value: string;
}

interface ApplicationLogEntry {
  timestamp: string;
  level: string;
  logger: string;
  message: string;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html'
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly destroyed = new Subject<void>();
  private readonly refreshInterval = new BehaviorSubject<RefreshInterval>(10);
  private systemThemeQuery: MediaQueryList | null = null;

  refreshIntervalSeconds: RefreshInterval = 10;
  themePreference: ThemePreference = 'system';
  brandLogoUrl = 'assets/logo/kestro-logo-light-theme.svg';
  applicationState: 'checking' | 'online' | 'offline' = 'checking';
  applicationVersion = '';
  applicationStatus = '';
  peripheralError = false;
  gpioError = false;
  sensorError = false;
  networkError = false;
  networkSaving = false;
  networkSaveMessage = '';
  networkDeleting = false;
  networkDeleteMessage = '';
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
  applicationLogs: ApplicationLogEntry[] = [];
  lastChecked: Date | null = null;
  readings: Reading[] = [];
  pinStatuses: PinStatus[] = [];
  networkStatusConnections: NetworkConnectionStatus[] = [];
  networkConnections: NetworkConnection[] = [];
  selectedNetworkConnection: NetworkConnection | null = null;

  peripheralModules: PeripheralModule[] = [
    { id: 'gpio', name: 'GPIO', description: 'Digital inputs, outputs, and pulse counters', devices: [] },
    { id: 'sensors', name: 'Sensors', description: 'Configured sensor devices', devices: [] },
    { id: 'displays', name: 'Displays', description: 'Configured display devices', devices: [] }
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

    timer(2_000, 3_000)
      .pipe(
        filter(() => this.showLogs),
        switchMap(() => this.http.get<{ logs: ApplicationLogEntry[] }>('/api/kestro/peripherals/logs')
          .pipe(catchError((error: HttpErrorResponse) => {
            if (error.status === 401) {
              this.expireNetworkAdminSession();
            }
            return of(null);
          }))),
        takeUntil(this.destroyed)
      )
      .subscribe((response) => this.updateLogs(response));

    this.refreshInterval
      .pipe(
        distinctUntilChanged(),
        switchMap((seconds) => timer(0, seconds * 1_000).pipe(
          switchMap(() => forkJoin({
            application: this.http.get<ApplicationStatus>('/api/kestro/status').pipe(catchError(() => of(null))),
            summary: this.http.get<PeripheralSummary>('/api/kestro/peripherals/summary').pipe(catchError(() => of(null))),
            gpio: this.http.get<GpioStatus>('/api/kestro/peripherals/gpios').pipe(catchError(() => of(null))),
            sensors: this.http.get<Record<string, unknown>>('/api/kestro/peripherals/sensors').pipe(catchError(() => of(null))),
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
      .subscribe(({ application, summary, gpio, sensors, networkStatus, network }) => {
        this.applicationState = application ? 'online' : 'offline';
        if (application && this.applicationRestarting) {
          this.applicationRestarting = false;
          this.applicationRestartMessage = 'Application restarted';
        }
        this.applicationVersion = application?.version ?? '';
        this.applicationStatus = application?.status ?? '';
        this.lastChecked = new Date();

        this.peripheralError = summary === null;
        if (summary) {
          this.peripheralModules = this.peripheralModules.map((module) => ({
            ...module,
            devices: summary[module.id] ?? []
          }));
        } else {
          this.peripheralModules = this.peripheralModules.map((module) => ({
            ...module,
            devices: []
          }));
        }

        this.gpioError = gpio === null;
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
          this.networkStatusConnections = networkStatus;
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

  toggleLogs(): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    this.showLogs = !this.showLogs;
    if (this.showLogs) {
      this.refreshLogs();
    }
  }

  toggleAccountMenu(): void {
    if (!this.networkAdminAuthorized) {
      this.showLoginDialog = true;
      this.showUserMenu = false;
      return;
    }

    this.showUserMenu = !this.showUserMenu;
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

  private refreshLogs(): void {
    this.http.get<{ logs: ApplicationLogEntry[] }>('/api/kestro/peripherals/logs')
      .pipe(catchError((error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.expireNetworkAdminSession();
        }
        return of(null);
      }))
      .subscribe((response) => this.updateLogs(response));
  }

  private refreshNetworkConnections(): void {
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

  private updateNetworkConnections(connections: NetworkConnection[]): void {
    this.networkConfigError = false;
    this.networkConnections = connections;
    if (this.selectedNetworkConnection) {
      const selected = connections.find(
        (connection) => connection.uuid === this.selectedNetworkConnection?.uuid
      );
      if (selected) {
        this.selectedNetworkConnection = { ...selected };
      }
    } else if (connections.length > 0) {
      this.selectedNetworkConnection = { ...connections[0] };
    }
  }

  private updateLogs(response: { logs: ApplicationLogEntry[] } | null): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    this.logsUnavailable = response === null;
    if (response) {
      this.applicationLogs = response.logs;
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

  selectNetworkConnection(connection: NetworkConnection): void {
    this.selectedNetworkConnection = { ...connection };
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
  }

  selectNetworkConnectionByUuid(uuid: string): void {
    if (!this.networkAdminAuthorized) {
      return;
    }

    const connection = this.networkConnections.find((item) => item.uuid === uuid);
    if (connection) {
      this.selectNetworkConnection(connection);
    }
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
        this.showUserMenu = true;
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
    if (!this.networkAdminAuthorized || !this.selectedNetworkConnection || this.networkDeleting) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    if (!window.confirm(`Delete network connection "${connection.id || connection.uuid}"?`)) {
      return;
    }

    this.networkDeleting = true;
    this.networkDeleteMessage = '';
    this.http.delete(
      `/api/kestro/network/${encodeURIComponent(connection.uuid)}`
    )
      .subscribe({
        next: () => {
          this.networkConnections = this.networkConnections.filter(
            (item) => item.uuid !== connection.uuid
          );
          this.networkStatusConnections = this.networkStatusConnections.filter(
            (item) => item.uuid !== connection.uuid
          );
          this.selectedNetworkConnection = this.networkConnections.length > 0
            ? { ...this.networkConnections[0] }
            : null;
          this.networkDeleteMessage = 'Connection deleted';
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.expireNetworkAdminSession();
            return;
          }
          this.networkDeleteMessage = `Could not delete connection: ${this.networkRequestError(error)}`;
        },
        complete: () => {
          this.networkDeleting = false;
        }
      });
  }

  saveNetworkConnection(): void {
    if (!this.networkAdminAuthorized || !this.selectedNetworkConnection) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    this.networkSaving = true;
    this.networkSaveMessage = '';
    this.http.put<NetworkConnection>(
      `/api/kestro/network/${encodeURIComponent(connection.uuid)}`,
      {
        id: connection.id,
        interface_name: connection.interface_name,
        autoconnect: connection.autoconnect,
        ipv4_method: connection.ipv4_method
      }
    ).subscribe({
      next: (updated) => {
        this.selectedNetworkConnection = { ...updated, active: connection.active };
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
      },
      complete: () => {
        this.networkSaving = false;
      }
    });
  }

  private toPinStatus(pin: GpioPin, kind: string): PinStatus {
    return {
      name: pin.pin,
      kind,
      value: this.formatValue(pin.value)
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
    if (error.status === 401) {
      return 'invalid system username/password or the account lacks sudo access';
    }
    if (error.status === 403) {
      return 'request was denied';
    }
    if (error.status === 503) {
      return 'system sudo authentication is unavailable';
    }
    return 'request failed; see Application Logs for details';
  }

  private expireNetworkAdminSession(): void {
    this.clearNetworkAdminState('Login session expired. Sign in again.');
    this.showLoginDialog = true;
  }

  onConfigurationSessionExpired(): void {
    this.expireNetworkAdminSession();
  }

  private clearNetworkAdminState(error: string): void {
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
    this.applicationLogs = [];
    this.networkConfigError = false;
    this.networkConnections = [];
    this.selectedNetworkConnection = null;
    this.networkSaving = false;
    this.networkDeleting = false;
    this.networkSaveMessage = '';
    this.networkDeleteMessage = '';
  }
}
