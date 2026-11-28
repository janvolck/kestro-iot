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
  lastChecked: Date | null = null;
  readings: Reading[] = [];
  pinStatuses: PinStatus[] = [];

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
          sensors: this.http.get<Record<string, unknown>>('/api/kestro/peripherals/sensors').pipe(catchError(() => of(null)))
        })),
        takeUntil(this.destroyed)
      )
      .subscribe(({ application, summary, gpio, sensors }) => {
        this.applicationState = application ? 'online' : 'offline';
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
      });
  }

  ngOnDestroy(): void {
    this.destroyed.next();
    this.destroyed.complete();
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

  private toPinStatus(pin: GpioPin, kind: string): PinStatus {
    return {
      name: pin.pin,
      kind,
      value: this.formatValue(pin.value)
    };
  }
}
