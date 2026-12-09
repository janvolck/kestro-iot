import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { NgClass } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PeripheralPinoutHostPin } from '../../peripheral-pinout-dialog.component';
import { PinoutDialogService } from '../../core/pinout-dialog.service';
import { SystemStatusService } from '../../core/system-status.service';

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

export interface PinoutProfile {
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

export function detectPinoutProfile(model: string): PinoutProfileId | null {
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

export function pinoutProfileForModel(model: string | null): PinoutProfile | null {
  if (!model) {
    return null;
  }
  const profileId = detectPinoutProfile(model);
  return PINOUT_PROFILES.find((profile) => profile.id === profileId) ?? null;
}

@Component({
  selector: 'app-host-pinout-dialog',
  standalone: true,
  imports: [FormsModule, NgClass],
  templateUrl: './host-pinout-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HostPinoutDialogComponent {
  private readonly status = inject(SystemStatusService);
  private readonly pinouts = inject(PinoutDialogService);

  readonly visible = this.pinouts.hostVisible;
  readonly deviceModel = this.status.deviceModel;
  readonly pinoutProfiles = PINOUT_PROFILES;

  readonly pinoutProfileId = signal<PinoutProfileId | null>(null);

  readonly activePinoutProfile = computed<PinoutProfile | null>(
    () => PINOUT_PROFILES.find((profile) => profile.id === this.pinoutProfileId()) ?? null
  );

  readonly pinoutRows = computed<PinoutRow[]>(() => {
    const profile = PINOUT_PROFILES.find((item) => item.id === this.pinoutProfileId());
    if (!profile) {
      return [];
    }

    const rows: PinoutRow[] = [];
    for (let index = 0; index < profile.pins.length; index += 2) {
      rows.push({ left: profile.pins[index], right: profile.pins[index + 1] });
    }
    return rows;
  });

  constructor() {
    effect(() => {
      const model = this.deviceModel();
      this.pinoutProfileId.set(model ? detectPinoutProfile(model) : null);
    });
  }

  close(): void {
    this.pinouts.closeHost();
  }

  selectProfile(profileId: PinoutProfileId | null): void {
    this.pinoutProfileId.set(profileId);
  }
}
