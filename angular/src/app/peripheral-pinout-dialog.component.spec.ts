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
    expect(fixture.nativeElement.querySelector('.ssd1306-wiring-diagram')).not.toBeNull();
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
});
