import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { forkJoin, of, Subject, timer } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';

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

interface PinStatus {
  name: string;
  kind: string;
  value: string;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html'
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly destroyed = new Subject<void>();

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
  applicationRestarting = false;
  applicationRestartMessage = '';
  lastChecked: Date | null = null;
  readings: Reading[] = [];
  pinStatuses: PinStatus[] = [];
  networkConnections: NetworkConnection[] = [];
  selectedNetworkConnection: NetworkConnection | null = null;

  peripheralModules: PeripheralModule[] = [
    { id: 'gpio', name: 'GPIO', description: 'Digital inputs, outputs, and pulse counters', devices: [] },
    { id: 'sensors', name: 'Sensors', description: 'Configured sensor devices', devices: [] },
    { id: 'displays', name: 'Displays', description: 'Configured display devices', devices: [] }
  ];

  constructor(private readonly http: HttpClient) {}

  ngOnInit(): void {
    timer(0, 10_000)
      .pipe(
        switchMap(() => forkJoin({
          application: this.http.get<ApplicationStatus>('/api/kestro/status').pipe(catchError(() => of(null))),
          summary: this.http.get<PeripheralSummary>('/api/kestro/peripherals/summary').pipe(catchError(() => of(null))),
          gpio: this.http.get<GpioStatus>('/api/kestro/peripherals/gpios').pipe(catchError(() => of(null))),
          sensors: this.http.get<Record<string, unknown>>('/api/kestro/peripherals/sensors').pipe(catchError(() => of(null))),
          network: this.http.get<NetworkConnection[]>('/api/kestro/peripherals/network').pipe(catchError(() => of(null)))
        })),
        takeUntil(this.destroyed)
      )
      .subscribe(({ application, summary, gpio, sensors, network }) => {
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
        this.networkError = network === null;
        this.networkConnections = network ?? [];

        if (this.selectedNetworkConnection) {
          const selected = this.networkConnections.find(
            (connection) => connection.uuid === this.selectedNetworkConnection?.uuid
          );
          if (selected) {
            this.selectedNetworkConnection = { ...selected };
          }
        } else if (this.networkConnections.length > 0) {
          this.selectedNetworkConnection = { ...this.networkConnections[0] };
        }
      });
  }

  ngOnDestroy(): void {
    this.destroyed.next();
    this.destroyed.complete();
  }

  restartApplication(): void {
    if (this.applicationRestarting) {
      return;
    }

    this.applicationRestarting = true;
    this.applicationRestartMessage = '';
    this.http.post<{ status: string }>('/api/kestro/restart', {}).subscribe({
      next: () => {
        this.applicationState = 'offline';
        this.applicationRestartMessage = 'Restarting application';
      },
      error: () => {
        this.applicationRestarting = false;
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

  deleteNetworkConnection(): void {
    if (!this.selectedNetworkConnection || this.networkDeleting) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    if (!window.confirm(`Delete network connection "${connection.id || connection.uuid}"?`)) {
      return;
    }

    this.networkDeleting = true;
    this.networkDeleteMessage = '';
    this.http.delete(`/api/kestro/peripherals/network/${encodeURIComponent(connection.uuid)}`)
      .subscribe({
        next: () => {
          this.networkConnections = this.networkConnections.filter(
            (item) => item.uuid !== connection.uuid
          );
          this.selectedNetworkConnection = this.networkConnections.length > 0
            ? { ...this.networkConnections[0] }
            : null;
          this.networkDeleteMessage = 'Connection deleted';
        },
        error: () => {
          this.networkDeleteMessage = 'Could not delete connection';
        },
        complete: () => {
          this.networkDeleting = false;
        }
      });
  }

  saveNetworkConnection(): void {
    if (!this.selectedNetworkConnection) {
      return;
    }

    const connection = this.selectedNetworkConnection;
    this.networkSaving = true;
    this.networkSaveMessage = '';
    this.http.put<NetworkConnection>(
      `/api/kestro/peripherals/network/${encodeURIComponent(connection.uuid)}`,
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
        this.networkSaveMessage = 'Connection saved';
      },
      error: () => {
        this.networkSaveMessage = 'Could not save connection';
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
}
