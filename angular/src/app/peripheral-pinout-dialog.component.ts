import { Component, EventEmitter, Input, Output } from '@angular/core';

interface PeripheralPinoutSignal {
  physicalPin: string;
  signal: string;
  connectTo: string;
  setting?: string;
  channel?: string;
  optional?: boolean;
}

interface PeripheralPinoutGroup {
  title: string;
  connection?: string;
  signals: PeripheralPinoutSignal[];
}

interface PeripheralPinoutDefinition {
  title: string;
  description: string;
  groups: PeripheralPinoutGroup[];
  notes: string[];
}

interface PeripheralPinoutWire {
  source: string;
  destination: string;
  tone: 'power' | 'ground' | 'clock' | 'data' | 'control';
}

export interface PeripheralPinoutChannel {
  pin: string;
  id: string;
  settings: Record<string, string>;
}

const mcp23017Channels: PeripheralPinoutSignal[] = [
  ...Array.from({ length: 8 }, (_, index) => ({
    physicalPin: `#${21 + index}`,
    signal: `GPA${index}`,
    connectTo: 'Kestro GPIO channel',
    channel: `gpa${index}`
  })),
  ...Array.from({ length: 8 }, (_, index) => ({
    physicalPin: `#${index + 1}`,
    signal: `GPB${index}`,
    connectTo: 'Kestro GPIO channel',
    channel: `gpb${index}`
  }))
].sort((left, right) => Number(left.physicalPin.slice(1)) - Number(right.physicalPin.slice(1)));

const PERIPHERAL_PINOUTS: Record<string, PeripheralPinoutDefinition> = {
  board: {
    title: 'Board GPIO',
    description: 'Uses GPIO pins exposed by the host board through CircuitPython.',
    groups: [{
      title: 'Host-board connection',
      signals: [
        {
          physicalPin: 'Configured header pin',
          signal: 'board.Dn',
          connectTo: 'Use each configured Hardware pin shown below with the selected host-board header map.'
        }
      ]
    }],
    notes: [
      'There is no universal physical pin number for board.Dn. Pin names and header positions depend on the host board.'
    ]
  },
  mcp23017: {
    title: 'MCP23017 GPIO expander',
    description: 'Physical pin numbers below are for the standard 28-pin DIP IC package.',
    groups: [
      {
        title: 'MCP23017 DIP-28 pin map',
        signals: [
          { physicalPin: '#9', signal: 'VDD', connectTo: 'Supply for the IC / breakout; check its voltage rating.' },
          { physicalPin: '#10', signal: 'VSS', connectTo: 'Ground.' },
          { physicalPin: '#11', signal: 'NC', connectTo: 'Leave unconnected.' },
          { physicalPin: '#12', signal: 'SCL', connectTo: 'Host board I²C clock.' },
          { physicalPin: '#13', signal: 'SDA', connectTo: 'Host board I²C data.' },
          { physicalPin: '#14', signal: 'NC', connectTo: 'Leave unconnected.' },
          { physicalPin: '#15', signal: 'A0', connectTo: 'Address strap; match configured I²C address', setting: 'address' },
          { physicalPin: '#16', signal: 'A1', connectTo: 'Address strap; match configured I²C address', setting: 'address' },
          { physicalPin: '#17', signal: 'A2', connectTo: 'Address strap; match configured I²C address', setting: 'address' },
          { physicalPin: '#18', signal: 'RESET', connectTo: 'Hold high for normal operation; breakouts may include a pull-up.' },
          { physicalPin: '#19', signal: 'INTB', connectTo: 'Not used by this driver.' },
          { physicalPin: '#20', signal: 'INTA', connectTo: 'Not used by this driver.' },
          ...mcp23017Channels,
        ].sort((left, right) => Number(left.physicalPin.slice(1)) - Number(right.physicalPin.slice(1)))
      }
    ],
    notes: [
      'A2:A0 select addresses 0x20–0x27. The configured I²C address must match these straps. Breakout-board header positions differ from the IC package numbers; use its printed labels.'
    ]
  },
  dht22: {
    title: 'DHT22 temperature / humidity',
    description: 'Bare AM2302/DHT22 package, viewed from the front grille with its leads pointing down.',
    groups: [{
      title: 'Physical package pins',
      signals: [
        { physicalPin: '#1', signal: 'VCC', connectTo: 'Sensor supply; use the sensor specification.' },
        { physicalPin: '#2', signal: 'DATA', connectTo: 'Kestro board pin', setting: 'pin' },
        { physicalPin: '#3', signal: 'NC', connectTo: 'Leave unconnected.' },
        { physicalPin: '#4', signal: 'GND', connectTo: 'Host-board ground.' }
      ]
    }],
    notes: [
      'The configured pin value is the CircuitPython board pin name (for example D4), not the header position. Breakout boards may have different pin order or onboard pull-ups; follow their labels.'
    ]
  },
  'hc-sr04': {
    title: 'HC-SR04 distance sensor',
    description: 'Use the connector labels printed on the common four-pin HC-SR04 module.',
    groups: [{
      title: 'Physical connector labels',
      signals: [
        { physicalPin: 'VCC', signal: 'Power', connectTo: '5 V supply; follow the module specification.' },
        { physicalPin: 'TRIG', signal: 'Trigger input', connectTo: 'Kestro board pin', setting: 'trigger_pin' },
        { physicalPin: 'ECHO', signal: 'Echo output', connectTo: 'Kestro board pin', setting: 'echo_pin' },
        { physicalPin: 'GND', signal: 'Ground', connectTo: 'Host-board ground.' }
      ]
    }],
    notes: [
      'The HC-SR04 ECHO signal can be 5 V. Use suitable level shifting before connecting it to a 3.3 V-only host GPIO.'
    ]
  },
  ina260: {
    title: 'INA260 power sensor',
    description: 'Reads voltage and current over I²C while measuring current in series with a load.',
    groups: [
      {
        title: 'Common breakout labels',
        signals: [
          { physicalPin: 'VCC / VIN', signal: 'Module supply', connectTo: 'Supply required by the exact breakout board.' },
          { physicalPin: 'GND', signal: 'Ground', connectTo: 'Host-board ground.' },
          { physicalPin: 'SCL', signal: 'I²C clock', connectTo: 'Host board I²C clock (board.I2C()).' },
          { physicalPin: 'SDA', signal: 'I²C data', connectTo: 'Host board I²C data (board.I2C()).' },
          { physicalPin: 'VIN+', signal: 'Current-sense input +', connectTo: 'Supply side of the circuit being measured.' },
          { physicalPin: 'VIN−', signal: 'Current-sense input −', connectTo: 'Load side of the circuit being measured.' }
        ]
      }
    ],
    notes: [
      'These are common breakout labels, not IC package pin numbers. Connector order and supply requirements vary; use the silkscreen and configured I²C address.'
    ]
  },
  ssd1306: {
    title: 'SSD1306 OLED display',
    description: 'The configured connection selects I²C or four-wire SPI.',
    groups: [
      {
        title: 'I²C connection',
        connection: 'i2c',
        signals: [
          { physicalPin: 'SDA', signal: 'I²C data', connectTo: 'Host board I²C data (board.I2C()).' },
          { physicalPin: 'SCL', signal: 'I²C clock', connectTo: 'Host board I²C clock (board.I2C()).' },
          {
            physicalPin: 'RES / RST',
            signal: 'Reset',
            connectTo: 'Kestro board pin',
            setting: 'pin_reset',
            optional: true
          },
          { physicalPin: 'VCC', signal: 'Power', connectTo: 'Supply required by the exact display module.' },
          { physicalPin: 'GND', signal: 'Ground', connectTo: 'Host-board ground.' }
        ]
      },
      {
        title: 'SPI connection',
        connection: 'spi',
        signals: [
          { physicalPin: 'SCK / D0', signal: 'SPI clock', connectTo: 'Host board SPI clock (board.SPI()).' },
          { physicalPin: 'MOSI / D1', signal: 'SPI data in', connectTo: 'Host board SPI MOSI (board.SPI()); MISO is unused.' },
          { physicalPin: 'DC', signal: 'Data / command', connectTo: 'Kestro board pin', setting: 'pin_dc' },
          {
            physicalPin: 'CS',
            signal: 'Chip select',
            connectTo: 'Kestro board pin',
            setting: 'pin_cs',
            optional: true
          },
          {
            physicalPin: 'RES / RST',
            signal: 'Reset',
            connectTo: 'Kestro board pin',
            setting: 'pin_reset',
            optional: true
          },
          { physicalPin: 'VCC', signal: 'Power', connectTo: 'Supply required by the exact display module.' },
          { physicalPin: 'GND', signal: 'Ground', connectTo: 'Host-board ground.' }
        ]
      }
    ],
    notes: [
      'Select the matching I²C or SPI module in Kestro. SSD1306 breakout pin labels and physical order vary; use the silkscreen.'
    ]
  },
  hd44780: {
    title: 'HD44780 character LCD',
    description: 'A direct parallel GPIO connection; the driver supports four-bit and eight-bit data modes.',
    groups: [
      {
        title: 'Standard 16-pin LCD header',
        signals: [
          { physicalPin: '#1', signal: 'VSS', connectTo: 'Ground.' },
          { physicalPin: '#2', signal: 'VDD', connectTo: 'LCD supply; follow the module specification.' },
          { physicalPin: '#3', signal: 'V0', connectTo: 'Contrast potentiometer wiper.' },
          { physicalPin: '#4', signal: 'RS', connectTo: 'Kestro board pin', setting: 'rs' },
          { physicalPin: '#5', signal: 'R/W', connectTo: 'Ground for write-only operation; not controlled by this driver.' },
          { physicalPin: '#6', signal: 'E', connectTo: 'Kestro board pin', setting: 'enable' },
          { physicalPin: '#7', signal: 'DB0', connectTo: 'Optional Kestro pin for 8-bit mode.', setting: 'db0', optional: true },
          { physicalPin: '#8', signal: 'DB1', connectTo: 'Optional Kestro pin for 8-bit mode.', setting: 'db1', optional: true },
          { physicalPin: '#9', signal: 'DB2', connectTo: 'Optional Kestro pin for 8-bit mode.', setting: 'db2', optional: true },
          { physicalPin: '#10', signal: 'DB3', connectTo: 'Optional Kestro pin for 8-bit mode.', setting: 'db3', optional: true },
          { physicalPin: '#11', signal: 'DB4', connectTo: 'Kestro board pin', setting: 'db4' },
          { physicalPin: '#12', signal: 'DB5', connectTo: 'Kestro board pin', setting: 'db5' },
          { physicalPin: '#13', signal: 'DB6', connectTo: 'Kestro board pin', setting: 'db6' },
          { physicalPin: '#14', signal: 'DB7', connectTo: 'Kestro board pin', setting: 'db7' },
          { physicalPin: '#15', signal: 'A / LED+', connectTo: 'Backlight anode; follow the LCD module specification.' },
          { physicalPin: '#16', signal: 'K / LED−', connectTo: 'Backlight cathode; follow the LCD module specification.' }
        ]
      }
    ],
    notes: [
      'This is the common 16-pin HD44780 header numbering. The driver requires DB4–DB7 for four-bit mode; DB0–DB3 are only used when all four are configured. I²C backpacks are not supported.'
    ]
  }
};

@Component({
  selector: 'app-peripheral-pinout-dialog',
  templateUrl: './peripheral-pinout-dialog.component.html',
  styleUrls: ['./peripheral-pinout-dialog.component.css']
})
export class PeripheralPinoutDialogComponent {
  @Input() deviceType = '';
  @Input() settings: Record<string, string | number> = {};
  @Input() configuredPins: PeripheralPinoutChannel[] = [];
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly showHostPinout = new EventEmitter<void>();

  get pinout(): PeripheralPinoutDefinition | null {
    return PERIPHERAL_PINOUTS[this.deviceType] ?? null;
  }

  get visualSignals(): PeripheralPinoutSignal[] {
    return this.activeGroup?.signals ?? [];
  }

  get mcp23017LeftPins(): PeripheralPinoutSignal[] {
    return this.numberedPinsBetween(1, 14);
  }

  get mcp23017RightPins(): PeripheralPinoutSignal[] {
    return this.numberedPinsBetween(15, 28).reverse();
  }

  get ssd1306Wires(): PeripheralPinoutWire[] {
    if (this.settings['connection'] === 'spi') {
      return [
        { source: 'Module-rated supply', destination: 'VCC', tone: 'power' },
        { source: 'Host ground', destination: 'GND', tone: 'ground' },
        { source: 'board.SPI() · SCK', destination: 'SCK / D0', tone: 'clock' },
        { source: 'board.SPI() · MOSI', destination: 'MOSI / D1', tone: 'data' },
        { source: this.configuredPinSource('pin_dc'), destination: 'DC', tone: 'control' },
        { source: this.configuredPinSource('pin_cs', true), destination: 'CS', tone: 'control' },
        { source: this.configuredPinSource('pin_reset', true), destination: 'RES / RST', tone: 'control' }
      ];
    }

    return [
      { source: 'Module-rated supply', destination: 'VCC', tone: 'power' },
      { source: 'Host ground', destination: 'GND', tone: 'ground' },
      { source: 'board.I2C() · SDA', destination: 'SDA', tone: 'data' },
      { source: 'board.I2C() · SCL', destination: 'SCL', tone: 'clock' },
      { source: this.configuredPinSource('pin_reset', true), destination: 'RES / RST', tone: 'control' }
    ];
  }

  get numberedSignals(): PeripheralPinoutSignal[] {
    return this.visualSignals.filter((signal) => /^#\d+$/.test(signal.physicalPin));
  }

  connectionFor(signal: PeripheralPinoutSignal): string {
    if (signal.setting) {
      const configuredPin = this.settings[signal.setting];
      if (configuredPin !== undefined && String(configuredPin).trim()) {
        return `${signal.connectTo}: ${configuredPin}`;
      }
      return signal.optional
        ? 'Not configured (optional for this mode).'
        : `Configure "${signal.setting}" in Peripheral configuration.`;
    }

    if (signal.channel) {
      const configuredChannel = this.configuredPins.find(
        (pin) => pin.pin.toLowerCase() === signal.channel?.toLowerCase()
      );
      if (configuredChannel) {
        const mode = configuredChannel.settings['mode'];
        return `${signal.connectTo}: ${configuredChannel.id}${mode ? ` (${mode})` : ''}`;
      }
      return `Configure GPIO channel "${signal.channel}" in Peripheral configuration.`;
    }

    return signal.connectTo;
  }

  isConfiguredConnection(connection?: string): boolean {
    return connection !== undefined && this.settings['connection'] === connection;
  }

  private get activeGroup(): PeripheralPinoutGroup | undefined {
    return this.pinout?.groups.find((group) => this.isConfiguredConnection(group.connection))
      ?? this.pinout?.groups[0];
  }

  private numberedPinsBetween(first: number, last: number): PeripheralPinoutSignal[] {
    return this.numberedSignals.filter((signal) => {
      const pinNumber = Number(signal.physicalPin.slice(1));
      return pinNumber >= first && pinNumber <= last;
    });
  }

  private configuredPinSource(setting: string, optional = false): string {
    const pin = this.settings[setting];
    if (pin !== undefined && String(pin).trim()) {
      return `Kestro board pin ${pin}`;
    }
    return optional ? `Optional; ${setting} not configured` : `Configure ${setting} in Kestro`;
  }
}
