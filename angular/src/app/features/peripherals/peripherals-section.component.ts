import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import {
  GpioPin,
  GpioStatus,
  PeripheralDeviceDetail,
  PeripheralDeviceSummary,
  PeripheralDeviceView,
  PeripheralLiveReading,
  PeripheralModule,
  Reading
} from '../../core/models/api.models';
import { AuthSessionService } from '../../core/auth-session.service';
import { ConfigurationApiService } from '../../core/api/configuration-api.service';
import { PeripheralsApiService } from '../../core/api/peripherals-api.service';
import { DashboardEventsService } from '../../core/dashboard-events.service';
import { PinoutDialogService } from '../../core/pinout-dialog.service';
import { SystemStatusService } from '../../core/system-status.service';
import { ConfigurationPanelComponent } from '../../configuration-panel.component';

interface PinStatus {
  name: string;
  kind: 'Input' | 'Output' | 'Pulse';
  value: string;
}

@Component({
  selector: 'app-peripherals-section',
  standalone: true,
  imports: [ConfigurationPanelComponent],
  templateUrl: './peripherals-section.component.html',
  styleUrl: './peripherals-section.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PeripheralsSectionComponent {
  readonly authorized = inject(AuthSessionService).authorized;
  readonly status = inject(SystemStatusService);
  private readonly auth = inject(AuthSessionService);
  private readonly pinouts = inject(PinoutDialogService);
  private readonly peripheralsApi = inject(PeripheralsApiService);
  private readonly configurationApi = inject(ConfigurationApiService);
  private readonly events = inject(DashboardEventsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly lastChecked = signal<Date | null>(null);
  readonly readings = signal<Reading[]>([]);
  readonly pinStatuses = signal<PinStatus[]>([]);
  readonly gpioError = signal(false);
  readonly gpioActionError = signal('');
  readonly gpioTogglePending = signal<Record<string, boolean>>({});
  readonly sensorError = signal(false);
  readonly peripheralDetailsError = signal(false);
  readonly displayError = signal(false);
  readonly displayDevices = computed<PeripheralDeviceView[]>(
    () => this.peripheralModules().find((module) => module.id === 'displays')?.deviceDetails ?? []
  );
  readonly peripheralModules = signal<PeripheralModule[]>([
    { id: 'gpio', name: 'GPIO', description: 'Digital inputs, outputs, and pulse counters', devices: [], deviceDetails: [] },
    { id: 'sensors', name: 'Sensors', description: 'Configured sensor devices', devices: [], deviceDetails: [] },
    { id: 'displays', name: 'Displays', description: 'Configured display devices', devices: [], deviceDetails: [] }
  ]);

  constructor() {
    this.events.ticks$
      .pipe(
        switchMap(() =>
          forkJoin({
            details: this.configurationApi.getPeripheralDetailsSummary()
              .pipe(catchError(() => of(null))),
            gpio: this.peripheralsApi.getGpioStatus().pipe(catchError(() => of(null))),
            sensors: this.peripheralsApi.getSensors().pipe(catchError(() => of(null))),
            displayStatus: this.peripheralsApi.getDisplayStatus()
              .pipe(catchError(() => of(null)))
          })
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ details, gpio, sensors, displayStatus }) => {
        this.lastChecked.set(new Date());

        this.peripheralDetailsError.set(details === null);
        this.peripheralModules.update((modules) => modules.map((module) => ({
          ...module,
          devices: this.status.peripheralSummary()?.[module.id] ?? [],
          deviceDetails: this.getPeripheralDeviceViews(
            module.id,
            details?.[module.id] ?? [],
            gpio,
            sensors,
            displayStatus
          )
        })));

        this.gpioError.set(gpio === null);
        this.pinStatuses.set(gpio
          ? [
              ...gpio.inputs.map((pin) => this.toPinStatus(pin, 'Input')),
              ...gpio.outputs.map((pin) => this.toPinStatus(pin, 'Output')),
              ...gpio.pulses.map((pin) => this.toPinStatus(pin, 'Pulse'))
            ]
          : []);

        this.sensorError.set(sensors === null);
        this.displayError.set(displayStatus === null);
        this.readings.set(sensors
          ? Object.entries(sensors).map(([name, value]) => ({
              name,
              value: this.formatReading(name, value)
            }))
          : []);
      });
  }

  toggleGpioOutput(pin: PinStatus): void {
    if (pin.kind !== 'Output' || this.gpioTogglePending()[pin.name]) {
      return;
    }

    const previousValue = pin.value;
    const toggledValue = previousValue === 'High' ? 'Low' : 'High';
    this.gpioActionError.set('');
    this.gpioTogglePending.update((pending) => ({ ...pending, [pin.name]: true }));
    this.peripheralsApi.toggleGpio(pin.name).subscribe({
      next: () => {
        this.pinStatuses.update((statuses) => statuses.map((status) =>
          status.name === pin.name && status.value === previousValue
            ? { ...status, value: toggledValue }
            : status
        ));
        this.gpioTogglePending.update((pending) => ({ ...pending, [pin.name]: false }));
      },
      error: () => {
        this.gpioTogglePending.update((pending) => ({ ...pending, [pin.name]: false }));
        this.gpioActionError.set(`Could not toggle GPIO output "${pin.name}".`);
      }
    });
  }

  openPeripheralPinout(
    event: { type: string; device: PeripheralDeviceSummary | null }
  ): void {
    this.pinouts.openPeripheral(event.type, event.device);
  }

  onConfigurationSessionExpired(): void {
    this.auth.expire();
  }

  formatReading(name: string, value: unknown): string {
    if (typeof value === 'number' && Number.isFinite(value) && this.isPowerSensorReading(name)) {
      return value.toFixed(3);
    }
    return this.formatValue(value);
  }

  private isPowerSensorReading(name: string): boolean {
    const deviceId = name.slice(0, name.lastIndexOf('.'));
    return this.peripheralModules()
      .find((module) => module.id === 'sensors')
      ?.deviceDetails.some((device) => device.id === deviceId && device.type === 'ina260')
      ?? false;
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

  private toPinStatus(pin: GpioPin, kind: PinStatus['kind']): PinStatus {
    return {
      name: pin.pin,
      kind,
      value: this.formatGpioValue(pin.value, kind)
    };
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
      const kind = livePin?.kind ?? (mode ? this.capitalize(String(mode)) : 'I/O');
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
        const measurement = device.type === 'ina260' && typeof value === 'number' && Number.isFinite(value)
          ? value.toFixed(3)
          : this.formatMeasurement(value);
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
      details.push({ label, value: String(value) });
    }

    if (device.type === 'ssd1306' || device.type === 'hd44780') {
      details.push({
        label: 'Text template',
        value: String(settings['text_format'] || 'Not configured')
      });
    }
    return details;
  }
}
