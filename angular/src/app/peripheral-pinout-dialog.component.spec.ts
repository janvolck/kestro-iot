import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PeripheralPinoutDialogComponent } from './peripheral-pinout-dialog.component';

describe('PeripheralPinoutDialogComponent', () => {
  let fixture: ComponentFixture<PeripheralPinoutDialogComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [PeripheralPinoutDialogComponent]
    }).compileComponents();
    fixture = TestBed.createComponent(PeripheralPinoutDialogComponent);
  });

  it('provides a pinout for every supported driver', () => {
    const supportedDrivers = [
      'board',
      'mcp23017',
      'dht22',
      'hc-sr04',
      'ina260',
      'ssd1306',
      'hd44780'
    ];

    for (const driver of supportedDrivers) {
      fixture.componentInstance.deviceType = driver;
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.peripheral-pinout-dialog'))
        .withContext(driver)
        .not.toBeNull();
    }
  });

  it('shows physical signals and their configured board-pin values', () => {
    fixture.componentInstance.deviceType = 'ssd1306';
    fixture.componentInstance.settings = {
      connection: 'spi',
      pin_dc: 'D22'
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.configured-interface')?.textContent)
      .toContain('SPI connection');
    expect(fixture.nativeElement.textContent).toContain('DC');
    expect(fixture.nativeElement.textContent).toContain('MOSI / D1');
    expect(fixture.nativeElement.textContent).toContain('Kestro board pin: D22');
    expect(fixture.nativeElement.querySelector('.peripheral-wiring-diagram')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('no universal connector pin 1');
    expect(fixture.nativeElement.textContent).toContain('board.SPI() · SCK');
  });

  it('maps MCP23017 DIP pins to the configured Kestro GPIO channels', () => {
    fixture.componentInstance.deviceType = 'mcp23017';
    fixture.componentInstance.settings = { address: '0x22' };
    fixture.componentInstance.configuredPins = [{
      pin: 'gpa0',
      id: 'room.light',
      settings: { mode: 'output' }
    }];
    fixture.detectChanges();

    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('tbody tr') as NodeListOf<HTMLTableRowElement>
    );
    const textForPin = (physicalPin: string): string =>
      rows.find((row) => row.cells[0].textContent?.trim() === physicalPin)?.textContent ?? '';

    expect(rows.slice(0, 28).map((row) => row.cells[0].textContent?.trim()))
      .toEqual(Array.from({ length: 28 }, (_, index) => `#${index + 1}`));
    expect(textForPin('#1')).toContain('GPB0');
    expect(textForPin('#21')).toContain('GPA0');
    expect(textForPin('#21')).toContain('Kestro GPIO channel: room.light (output)');
    expect(textForPin('#14')).toContain('NC');
    expect(textForPin('#15')).toContain('A0');
    expect(fixture.nativeElement.textContent).toContain('configured I²C address: 0x22');
    expect(fixture.nativeElement.querySelector('.dip28-pin.pin-one')?.textContent)
      .toContain('PIN 1');
    const configuredPackagePin = fixture.nativeElement.querySelector('.dip28-pin-configured');
    expect(configuredPackagePin?.textContent).toContain('#21');
    expect(configuredPackagePin?.textContent).toContain('GPA0');
    expect(configuredPackagePin?.getAttribute('title')).toBe('room.light');
  });

  it('draws configured peripheral pins to their mapped SBC header pins', () => {
    const component = fixture.componentInstance;

    component.deviceType = 'board';
    component.configuredPins = [{
      pin: 'D4',
      id: 'room.light',
      settings: { mode: 'output' }
    }];
    component.hostPins = [{
      number: 7,
      label: 'GPIO4',
      kind: 'gpio',
      boardAliases: ['D4']
    }];
    expect(component.peripheralToSbcWires).toContain(
      jasmine.objectContaining({
        peripheralPin: 'Configured GPIO channel',
        peripheralSignal: 'room.light',
        hostPhysicalPin: 7,
        hostIdentifier: 'D4'
      })
    );

    component.deviceType = 'dht22';
    component.settings = { pin: 'D5' };
    component.hostPins = [{
      number: 29,
      label: 'GPIO5',
      kind: 'gpio',
      boardAliases: ['D5']
    }];
    expect(component.peripheralToSbcWires).toContain(
      jasmine.objectContaining({
        peripheralPin: '#2',
        peripheralSignal: 'DATA',
        hostPhysicalPin: 29,
        hostPinLabel: 'GPIO5',
        hostIdentifier: 'D5',
        tone: 'data'
      })
    );

    component.deviceType = 'hc-sr04';
    component.settings = { trigger_pin: 'D6', echo_pin: 'D7' };
    component.hostPins = [
      { number: 31, label: 'GPIO6', kind: 'gpio', boardAliases: ['D6'] },
      { number: 26, label: 'GPIO7', kind: 'gpio', boardAliases: ['D7'] }
    ];
    expect(component.peripheralToSbcWires
      .filter((wire) => wire.status === 'configured')
      .map((wire) => wire.hostPhysicalPin))
      .toEqual([31, 26]);

    component.deviceType = 'ina260';
    component.hostPins = [
      { number: 3, label: 'GPIO2 · SDA1', kind: 'gpio', busSignals: ['i2c-sda'] },
      { number: 5, label: 'GPIO3 · SCL1', kind: 'gpio', busSignals: ['i2c-scl'] }
    ];
    expect(component.peripheralToSbcWires
      .filter((wire) => wire.status === 'configured')
      .map((wire) => wire.hostPhysicalPin))
      .toEqual([3, 5]);

    component.deviceType = 'ssd1306';
    component.settings = { connection: 'spi', pin_dc: 'D8' };
    component.hostPins = [
      { number: 19, label: 'GPIO10 · MOSI', kind: 'gpio', busSignals: ['spi-mosi'] },
      { number: 23, label: 'GPIO11 · SCLK', kind: 'gpio', busSignals: ['spi-sck'] },
      { number: 24, label: 'GPIO8 · CE0', kind: 'gpio', boardAliases: ['D8'] }
    ];
    expect(component.peripheralToSbcWires
      .filter((wire) => wire.status === 'configured')
      .map((wire) => wire.hostPhysicalPin))
      .toEqual([23, 19, 24]);
  });

  it('shows suggested VCC and ground rails without presenting them as configured', () => {
    const component = fixture.componentInstance;
    component.deviceType = 'dht22';
    component.hostPins = [
      { number: 1, label: '3.3V', kind: 'power' },
      { number: 2, label: '5V', kind: 'power' },
      { number: 6, label: 'GND', kind: 'ground' }
    ];

    const dhtPowerWires = component.peripheralToSbcWires.filter(
      (wire) => wire.status === 'suggested'
    );
    expect(dhtPowerWires.map((wire) => wire.hostPhysicalPin)).toEqual([1, 6]);
    expect(dhtPowerWires.map((wire) => wire.tone)).toEqual(['power', 'ground']);

    component.deviceType = 'hc-sr04';
    const ultrasonicPowerWire = component.peripheralToSbcWires.find(
      (wire) => wire.tone === 'power'
    );
    expect(ultrasonicPowerWire?.hostPhysicalPin).toBe(2);
    expect(ultrasonicPowerWire?.status).toBe('suggested');
  });

  it('shows the active HD44780 bus width without marking unused pins missing', () => {
    const component = fixture.componentInstance;
    component.deviceType = 'hd44780';
    component.settings = {
      rs: 'D1',
      enable: 'D2',
      db4: 'D4',
      db5: 'D5',
      db6: 'D6',
      db7: 'D7'
    };

    const fourBitWires = component.peripheralToSbcWires;
    expect(fourBitWires.some((wire) => wire.peripheralPin === '#11' && wire.peripheralSignal === 'DB4'))
      .toBeTrue();
    expect(fourBitWires.some((wire) => wire.peripheralSignal === 'DB0')).toBeFalse();
    expect(component.configuredHostWires.some((wire) => wire.peripheralSignal === 'DB0')).toBeFalse();

    component.settings = {
      ...component.settings,
      db0: 'D10',
      db1: 'D11',
      db2: 'D12',
      db3: 'D13'
    };
    expect(component.peripheralToSbcWires.some((wire) => wire.peripheralPin === '#7' && wire.peripheralSignal === 'DB0'))
      .toBeTrue();
    expect(component.configuredHostWires.some((wire) => wire.peripheralSignal === 'DB0')).toBeTrue();
  });

  it('shows bare DHT22 package orientation and maps its data pin setting', () => {
    fixture.componentInstance.deviceType = 'dht22';
    fixture.componentInstance.settings = { pin: 'D4' };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('front grille with its leads pointing down');
    expect(text).toContain('#2');
    expect(text).toContain('DATA');
    expect(text).toContain('Kestro board pin: D4');
    expect(fixture.nativeElement.querySelector('.dht22-lead.pin-one')?.textContent)
      .toContain('PIN 1');
  });

  it('marks pin 1 at the end of the standard LCD header', () => {
    fixture.componentInstance.deviceType = 'hd44780';
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.lcd16-contact.pin-one')?.textContent)
      .toContain('PIN 1');
    expect(fixture.nativeElement.querySelectorAll('.lcd16-contact').length).toBe(16);
  });

  it('shows the chip pin, colored wire, and physical SBC pin together', () => {
    fixture.componentInstance.deviceType = 'dht22';
    fixture.componentInstance.settings = { pin: 'D4' };
    fixture.componentInstance.hostBoardLabel = 'Raspberry Pi 4';
    fixture.componentInstance.hostPins = [{
      number: 7,
      label: 'GPIO4',
      kind: 'gpio',
      boardAliases: ['D4']
    }];
    fixture.detectChanges();

    const wire = fixture.nativeElement.querySelector('.peripheral-to-sbc-wire.wiring-signal');
    expect(wire?.querySelector('.wiring-source')?.textContent).toContain('#2');
    expect(wire?.querySelector('.wiring-source')?.textContent).toContain('DATA');
    expect(wire?.querySelector('.wiring-destination')?.textContent).toContain('Physical pin #7');
    expect(wire?.querySelector('.wiring-destination')?.textContent).toContain('GPIO4');
    expect(wire?.querySelector('.wiring-destination')?.textContent).toContain('D4');
    expect(wire?.querySelector('.wiring-line')?.classList.contains('wire-data')).toBeTrue();
  });

  it('draws configured I2C peripheral pins to their mapped SBC pins', () => {
    fixture.componentInstance.deviceType = 'ina260';
    fixture.componentInstance.hostBoardLabel = 'Raspberry Pi 4';
    fixture.componentInstance.hostPins = [
      { number: 3, label: 'GPIO2 · SDA1', kind: 'gpio', busSignals: ['i2c-sda'] },
      { number: 5, label: 'GPIO3 · SCL1', kind: 'gpio', busSignals: ['i2c-scl'] }
    ];
    fixture.detectChanges();

    expect(fixture.componentInstance.resolvedHostWires.map((wire) => wire.physicalPin))
      .toEqual([3, 5]);
    const rows = Array.from(
      fixture.nativeElement.querySelectorAll('.peripheral-to-sbc-wire.wiring-signal') as NodeListOf<HTMLElement>
    );
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('.wiring-destination')?.textContent).toContain('Physical pin #3');
    expect(rows[1].querySelector('.wiring-destination')?.textContent).toContain('Physical pin #5');
    expect(rows.map((row) => row.querySelector('.wiring-line')?.classList.contains('wire-data')))
      .toContain(true);
    expect(rows.map((row) => row.querySelector('.wiring-line')?.classList.contains('wire-clock')))
      .toContain(true);
  });

  it('does not guess a physical header pin for an unverified alias', () => {
    fixture.componentInstance.deviceType = 'dht22';
    fixture.componentInstance.settings = { pin: 'D5' };
    fixture.componentInstance.hostBoardLabel = 'ASUS Tinker Board';
    fixture.componentInstance.hostPins = [{
      number: 29,
      label: 'GPIO5B5',
      kind: 'gpio'
    }];
    fixture.detectChanges();

    expect(fixture.componentInstance.resolvedHostWires).toEqual([]);
    expect(fixture.nativeElement.querySelector(
      '.peripheral-to-sbc-wire.wiring-signal .wiring-destination.wiring-unmapped'
    )?.textContent)
      .toContain('D5');
    expect(fixture.nativeElement.querySelector(
      '.peripheral-to-sbc-wire.wiring-signal .wiring-line.wiring-unmapped'
    )).not.toBeNull();
  });
});
