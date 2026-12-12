import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { LowerCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ChangeDetectionStrategy
} from '@angular/core';
import { Subscription } from 'rxjs';

type ConfigurationCategoryId = 'gpio' | 'sensors' | 'displays';
type SettingControl = 'text' | 'number' | 'select';

interface GpioPinConfiguration {
  pin: string;
  id: string;
  settings: Record<string, string | number>;
}

interface PeripheralDeviceConfiguration {
  id: string;
  type: string;
  enabled: boolean;
  settings: Record<string, string | number>;
  pins?: GpioPinConfiguration[];
}

interface PeripheralLiveReading {
  label: string;
  value: string;
}

interface PeripheralDeviceSummary {
  id: string;
  type: string;
  settings: Record<string, string | number>;
  pins?: GpioPinConfiguration[];
  summaryDetails?: { label: string; value: string }[];
  liveReadings?: PeripheralLiveReading[];
  resolvedText?: string | null;
  statusUnavailable?: boolean;
}

interface PeripheralModuleSummary {
  id: ConfigurationCategoryId;
  devices: string[];
  deviceDetails: PeripheralDeviceSummary[];
}

interface PeripheralDeviceRow extends PeripheralDeviceConfiguration {
  liveReadings?: PeripheralLiveReading[];
  resolvedText?: string | null;
  statusUnavailable?: boolean;
}

interface ConfigurationCategory {
  id: ConfigurationCategoryId;
  label: string;
  devices: PeripheralDeviceConfiguration[];
}

interface SettingField {
  name: string;
  label: string;
  control?: SettingControl;
  options?: { value: string; label: string }[];
}

@Component({
    selector: 'app-configuration-panel',
    standalone: true,
    imports: [FormsModule, LowerCasePipe],
    templateUrl: './configuration-panel.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./configuration-panel.component.css']
})
export class ConfigurationPanelComponent implements OnChanges {
  @Output() readonly sessionExpired = new EventEmitter<void>();
  @Output() readonly pinoutRequested = new EventEmitter<{
    type: string;
    device: PeripheralDeviceRow | null;
  }>();

  @Input() modules: PeripheralModuleSummary[] = [];
  @Input() adminAuthorized = false;

  private readonly settingFieldsCache = new WeakMap<
    PeripheralDeviceConfiguration,
    {
      categoryId: ConfigurationCategoryId;
      type: string;
      connection: string | number | undefined;
      fields: SettingField[];
    }
  >();
  private configurationRequest: Subscription | null = null;

  loading = false;
  saving = false;
  message = '';
  messageIsError = false;
  configurationError = false;
  displayPropertiesVisibleFor: PeripheralDeviceConfiguration | null = null;
  displayPropertiesLoading = false;
  displayPropertiesError = '';
  displayProperties: { name: string; value: string }[] = [];
  expandedDeviceIds: Record<ConfigurationCategoryId, string | null> = {
    gpio: null,
    sensors: null,
    displays: null
  };

  private readonly boardGpioHardwarePins = Array.from(
    { length: 128 },
    (_, index) => `d${index + 1}`
  );
  private readonly mcp23017HardwarePins = [
    ...Array.from({ length: 8 }, (_, index) => `gpa${index}`),
    ...Array.from({ length: 8 }, (_, index) => `gpb${index}`)
  ];

  readonly deviceTypes: Record<ConfigurationCategoryId, { value: string; label: string }[]> = {
    gpio: [
      { value: 'board', label: 'Board GPIO' },
      { value: 'mcp23017', label: 'MCP23017 expander' }
    ],
    sensors: [
      { value: 'dht22', label: 'DHT22 temperature / humidity' },
      { value: 'hc-sr04', label: 'HC-SR04 distance' },
      { value: 'ina260', label: 'INA260 power' }
    ],
    displays: [
      { value: 'ssd1306', label: 'SSD1306 OLED' },
      { value: 'hd44780', label: 'HD44780 LCD' }
    ]
  };

  categories: ConfigurationCategory[] = [
    { id: 'gpio', label: 'GPIO', devices: [] },
    { id: 'sensors', label: 'Sensors', devices: [] },
    { id: 'displays', label: 'Displays', devices: [] }
  ];

  readonly expandedCategories: Record<ConfigurationCategoryId, boolean> = {
    gpio: true,
    sensors: true,
    displays: true
  };

  constructor(private readonly http: HttpClient) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['adminAuthorized']) {
      return;
    }

    if (this.adminAuthorized) {
      this.loadConfiguration();
      return;
    }

    this.configurationRequest?.unsubscribe();
    this.configurationRequest = null;
    this.categories = this.categories.map((category) => ({
      ...category,
      devices: []
    }));
    this.expandedDeviceIds = { gpio: null, sensors: null, displays: null };
    this.displayPropertiesVisibleFor = null;
    this.configurationError = false;
    this.loading = false;
    this.saving = false;
    this.message = '';
    this.messageIsError = false;
  }

  private loadConfiguration(): void {
    this.configurationRequest?.unsubscribe();
    this.loading = true;
    this.configurationError = false;
    this.message = '';
    this.messageIsError = false;
    this.configurationRequest = this.http.get<
      Record<ConfigurationCategoryId, PeripheralDeviceConfiguration[]>
    >(
      '/api/kestro/configuration/peripherals'
    ).subscribe({
      next: (configuration) => {
        this.configurationRequest = null;
        this.categories = this.categories.map((category) => ({
          ...category,
          devices: configuration[category.id] ?? []
        }));
        this.loading = false;
      },
      error: (error: HttpErrorResponse) => {
        this.configurationRequest = null;
        this.loading = false;
        this.configurationError = true;
        this.messageIsError = true;
        this.message = 'Could not load peripheral configuration.';
        if (error.status === 401) {
          this.sessionExpired.emit();
        }
      }
    });
  }

  devicesFor(category: ConfigurationCategory): PeripheralDeviceRow[] {
    if (this.adminAuthorized && !this.loading && !this.configurationError) {
      return category.devices;
    }

    const module = this.modules.find((item) => item.id === category.id);
    if (module?.deviceDetails.length) {
      return module.deviceDetails.map((device) => ({
        ...device,
        enabled: true,
        settings: device.settings
      }));
    }

    return (module?.devices ?? []).map((id) => ({
      id,
      type: '',
      enabled: true,
      settings: {},
      pins: [],
      statusUnavailable: true
    }));
  }

  liveDevice(categoryId: ConfigurationCategoryId, deviceId: string): PeripheralDeviceSummary | undefined {
    return this.modules
      .find((module) => module.id === categoryId)
      ?.deviceDetails.find((device) => device.id === deviceId);
  }

  deviceIsActive(category: ConfigurationCategory, device: PeripheralDeviceRow): boolean {
    if (this.adminAuthorized && !this.loading && !this.configurationError) {
      return category.devices.find((item) => item.id === device.id)?.enabled ?? false;
    }
    return true;
  }

  settingEntries(device: PeripheralDeviceRow): { name: string; value: string }[] {
    return Object.entries(device.settings).map(([name, value]) => ({
      name: name.replace(/_/g, ' '),
      value: String(value)
    }));
  }

  toggleDeviceRow(category: ConfigurationCategory, device: PeripheralDeviceRow): void {
    this.expandedDeviceIds[category.id] =
      this.expandedDeviceIds[category.id] === device.id ? null : device.id;
  }

  updateDeviceId(
    category: ConfigurationCategory,
    device: PeripheralDeviceConfiguration,
    id: string
  ): void {
    device.id = id;
    this.expandedDeviceIds[category.id] = id;
    this.message = '';
  }

  trackByDeviceIndex(index: number, _device: PeripheralDeviceRow): number {
    return index;
  }

  addDevice(category: ConfigurationCategory): void {
    const type = this.deviceTypes[category.id][0].value;
    const id = this.nextDeviceId(category);
    category.devices.push({
      id,
      type,
      enabled: true,
      settings: this.defaultSettings(category.id, type),
      ...(category.id === 'gpio' ? { pins: [] } : {})
    });
    this.expandedDeviceIds[category.id] = id;
    this.expandedCategories[category.id] = true;
    this.message = '';
  }

  toggleCategory(categoryId: ConfigurationCategoryId): void {
    this.expandedCategories[categoryId] = !this.expandedCategories[categoryId];
  }

  requestPinout(type: string, device: PeripheralDeviceRow | null = null): void {
    this.pinoutRequested.emit({ type, device });
  }

  appendDisplayProperty(device: PeripheralDeviceConfiguration, propertyName: string): void {
    const current = String(device.settings['text_format'] ?? '');
    const placeholder = `{{ ${propertyName} }}`;
    // text_format stores newlines as literal backslash-n sequences (see kestro.ini)
    const separator = current ? '\\n' : '';
    device.settings['text_format'] = current + separator + placeholder;
    this.message = '';
  }

  toggleDisplayProperties(device: PeripheralDeviceConfiguration): void {
    if (this.displayPropertiesVisibleFor === device) {
      this.displayPropertiesVisibleFor = null;
      return;
    }

    this.displayPropertiesVisibleFor = device;
    this.refreshDisplayProperties();
  }

  refreshDisplayProperties(): void {
    this.displayPropertiesLoading = true;
    this.displayPropertiesError = '';
    this.http.get<Record<string, string>>('/api/kestro/peripherals/display-properties').subscribe({
      next: (properties) => {
        this.displayProperties = Object.entries(properties)
          .map(([name, value]) => ({ name, value }))
          .sort((left, right) => left.name.localeCompare(right.name));
        this.displayPropertiesLoading = false;
      },
      error: (error: HttpErrorResponse) => {
        this.displayPropertiesLoading = false;
        this.displayPropertiesError = 'Could not load current display properties.';
        if (error.status === 401) {
          this.sessionExpired.emit();
        }
      }
    });
  }

  removeDevice(category: ConfigurationCategory, index: number): void {
    const removed = category.devices[index];
    category.devices.splice(index, 1);
    if (removed && this.expandedDeviceIds[category.id] === removed.id) {
      this.expandedDeviceIds[category.id] = null;
    }
    this.message = '';
  }

  changeDeviceType(
    category: ConfigurationCategory,
    device: PeripheralDeviceConfiguration,
    type: string
  ): void {
    device.type = type;
    device.settings = this.defaultSettings(category.id, type);
    if (category.id === 'gpio') {
      device.pins = [];
    }
    this.message = '';
  }

  fieldsFor(category: ConfigurationCategory, device: PeripheralDeviceConfiguration): SettingField[] {
    const connection = device.settings['connection'];
    const cached = this.settingFieldsCache.get(device);
    if (
      cached?.categoryId === category.id &&
      cached.type === device.type &&
      cached.connection === connection
    ) {
      return cached.fields;
    }

    const fields = this.createFieldsFor(category, device);
    this.settingFieldsCache.set(device, {
      categoryId: category.id,
      type: device.type,
      connection,
      fields
    });
    return fields;
  }

  trackByFieldName(_index: number, field: SettingField): string {
    return field.name;
  }

  private createFieldsFor(
    category: ConfigurationCategory,
    device: PeripheralDeviceConfiguration
  ): SettingField[] {
    if (category.id === 'gpio') {
      return device.type === 'mcp23017'
        ? [{ name: 'address', label: 'I²C address (for example 0x20)' }]
        : [];
    }
    if (category.id === 'sensors') {
      if (device.type === 'dht22') {
        return [{ name: 'pin', label: 'Board pin (for example D7)' }];
      }
      if (device.type === 'hc-sr04') {
        return [
          { name: 'trigger_pin', label: 'Trigger pin' },
          { name: 'echo_pin', label: 'Echo pin' }
        ];
      }
      return [{ name: 'address', label: 'I²C address (decimal, for example 64)' }];
    }
    if (device.type === 'hd44780') {
      return [
        ...['rs', 'enable', 'db0', 'db1', 'db2', 'db3', 'db4', 'db5', 'db6', 'db7']
          .map((name) => ({ name, label: `${name.toUpperCase()} board pin` })),
        { name: 'cols', label: 'Columns', control: 'number' },
        { name: 'rows', label: 'Rows', control: 'number' },
        { name: 'text_format', label: 'Display text format' }
      ];
    }

    const fields: SettingField[] = [
      {
        name: 'connection',
        label: 'Connection',
        control: 'select',
        options: [
          { value: 'i2c', label: 'I²C' },
          { value: 'spi', label: 'SPI' }
        ]
      },
      { name: 'address', label: 'I²C address', control: 'text' },
      { name: 'width', label: 'Width', control: 'number' },
      { name: 'height', label: 'Height', control: 'number' },
      { name: 'brightness', label: 'Brightness (0–1)', control: 'number' }
    ];
    if (device.settings['connection'] === 'spi') {
      fields.push(
        { name: 'pin_cs', label: 'Chip select pin' },
        { name: 'pin_dc', label: 'Data / command pin' },
        { name: 'pin_reset', label: 'Reset pin' }
      );
    }
    fields.push({ name: 'text_format', label: 'Display text format' });
    return fields;
  }

  addGpioPin(device: PeripheralDeviceConfiguration): void {
    device.pins ??= [];
    const candidates = device.type === 'mcp23017'
      ? this.mcp23017HardwarePins
      : this.boardGpioHardwarePins;
    const usedPins = new Set(device.pins.map((pin) => pin.pin.toLowerCase()));
    const hardwarePin = candidates.find((candidate) => !usedPins.has(candidate)) ?? '';
    device.pins.push({
      pin: hardwarePin,
      id: '',
      settings: { mode: 'output', state: '', value: 'false', invert_value: 'false' }
    });
    this.message = '';
  }

  removeGpioPin(device: PeripheralDeviceConfiguration, index: number): void {
    device.pins?.splice(index, 1);
    this.message = '';
  }

  availableGpioHardwarePins(
    device: PeripheralDeviceConfiguration,
    pin: GpioPinConfiguration
  ): string[] {
    const candidates = device.type === 'mcp23017'
      ? this.mcp23017HardwarePins
      : this.boardGpioHardwarePins;
    const currentPin = pin.pin.toLowerCase();
    const usedPins = new Set(
      device.pins
        ?.filter((configuredPin) => configuredPin !== pin)
        .map((configuredPin) => configuredPin.pin.toLowerCase())
    );
    const availablePins = candidates.filter(
      (candidate) => !usedPins.has(candidate) || candidate === currentPin
    );
    if (currentPin && !candidates.includes(currentPin)) {
      availablePins.unshift(currentPin);
    }
    return availablePins;
  }

  hasAvailableGpioHardwarePin(device: PeripheralDeviceConfiguration): boolean {
    const candidates = device.type === 'mcp23017'
      ? this.mcp23017HardwarePins
      : this.boardGpioHardwarePins;
    const usedPins = new Set(device.pins?.map((pin) => pin.pin.toLowerCase()));
    return candidates.some((candidate) => !usedPins.has(candidate));
  }

  setPinBoolean(pin: GpioPinConfiguration, setting: 'value' | 'invert_value', event: Event): void {
    const input = event.target as HTMLInputElement;
    pin.settings[setting] = input.checked ? 'true' : 'false';
    this.message = '';
  }

  save(): void {
    if (this.loading || this.saving) {
      return;
    }

    this.saving = true;
    this.message = '';
    this.messageIsError = false;
    const configuration = Object.fromEntries(
      this.categories.map((category) => [
        category.id,
        category.devices.map((device) => ({
          ...device,
          settings: this.toStringSettings(device.settings),
          pins: device.pins?.map((pin) => ({
            ...pin,
            settings: this.toStringSettings(pin.settings)
          }))
        }))
      ])
    );
    this.http.put<{ status: string; restart_required: boolean }>(
      '/api/kestro/configuration/peripherals',
      configuration
    ).subscribe({
      next: (response) => {
        this.message = response.restart_required
          ? 'Configuration saved. Restart Kestro from the account menu to apply changes.'
          : 'Configuration saved.';
        this.saving = false;
      },
      error: (error: HttpErrorResponse) => {
        this.saving = false;
        this.messageIsError = true;
        this.message = error.status === 400
          ? (error.error?.description ?? 'The configuration contains invalid values.')
          : 'Could not save peripheral configuration.';
        if (error.status === 401) {
          this.sessionExpired.emit();
        }
      }
    });
  }

  private nextDeviceId(category: ConfigurationCategory): string {
    let number = category.devices.length + 1;
    let id = `new.${category.id}.${number}`;
    while (category.devices.some((device) => device.id === id)) {
      number += 1;
      id = `new.${category.id}.${number}`;
    }
    return id;
  }

  private defaultSettings(category: ConfigurationCategoryId, type: string): Record<string, string> {
    if (category === 'gpio' && type === 'mcp23017') {
      return { address: '0x20' };
    }
    if (category === 'sensors' && type === 'ina260') {
      return { address: '64' };
    }
    if (category === 'displays' && type === 'ssd1306') {
      return {
        connection: 'i2c',
        address: '0x3C',
        width: '128',
        height: '64',
        brightness: '1.0',
        text_format: ''
      };
    }
    if (category === 'displays' && type === 'hd44780') {
      return { cols: '16', rows: '2', text_format: '' };
    }
    return {};
  }

  private toStringSettings(settings: Record<string, string | number>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(settings)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([name, value]) => [name, String(value)])
    );
  }
}
