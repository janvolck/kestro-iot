import { TestBed, ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { HostPinoutDialogComponent } from './features/host-pinout-dialog/host-pinout-dialog.component';
import { SystemStatusService } from './core/system-status.service';
import { PinoutDialogService } from './core/pinout-dialog.service';

describe('HostPinoutDialogComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostPinoutDialogComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()]
    }).compileComponents();
  });

  function setup(): {
    fixture: ComponentFixture<HostPinoutDialogComponent>;
    component: HostPinoutDialogComponent;
    status: SystemStatusService;
    pinouts: PinoutDialogService;
  } {
    const fixture = TestBed.createComponent(HostPinoutDialogComponent);
    const component = fixture.debugElement
      .query(By.directive(HostPinoutDialogComponent))?.componentInstance
      ?? (fixture.componentInstance as HostPinoutDialogComponent);
    return {
      fixture,
      component,
      status: TestBed.inject(SystemStatusService),
      pinouts: TestBed.inject(PinoutDialogService)
    };
  }

  it('opens the autodetected ODROID-C4 pinout and lists its 40 header pins', () => {
    const { fixture, component, status, pinouts } = setup();
    status.deviceModel.set('Hardkernel ODROID-C4');
    pinouts.openHost();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('#pinout-title')?.textContent).toContain('Header pinout');
    expect(component.pinoutProfileId()).toBe('odroid-c4');
    const odroidRows = compiled.querySelectorAll('.pinout-odroid-row');
    expect(odroidRows.length).toBe(20);
    expect(odroidRows[1].querySelectorAll('span')[1].textContent).toContain('GPIOX.17 (#493)');
    expect(odroidRows[1].querySelectorAll('span')[2].textContent).toContain('I2C0_SDA');
    expect(compiled.textContent).toContain('I2C1_SCL');
    expect(compiled.textContent).toContain('SPI0_MOSI');
    expect(compiled.textContent).toContain('PWM_A');
    expect(odroidRows[18].querySelectorAll('span')[2].textContent).toContain('ADC.AIN2');
    expect(odroidRows[19].querySelectorAll('span')[5].textContent).toContain('ADC.AIN0');
    expect(compiled.textContent).toContain('I(P/D)');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 3)?.boardAliases).toContain('D3');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 3)?.busSignals).toContain('i2c-sda');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 24)?.busSignals).toContain('spi-cs0');
    fixture.destroy();
  });

  it('selects the ASUS Tinker Board RK3288 profile from its detected model', () => {
    const { fixture, component, status } = setup();
    status.deviceModel.set('Tinker-RK3288');
    fixture.detectChanges();

    expect(component.pinoutProfileId()).toBe('asus-tinker-board-rk3288');
    expect(component.pinoutRows().length).toBe(20);
    expect(component.pinoutRows()[1].left.label).toContain('SDA.1');
    expect(component.pinoutRows()[19].right.label).toContain('GPIO6A4');

    component.selectProfile('raspberry-pi-40');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 15)?.boardAliases).toContain('D22');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 3)?.busSignals).toContain('i2c-sda');

    component.selectProfile('raspberry-pi-26');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 3)?.boardAliases).not.toContain('D2');
    expect(component.activePinoutProfile()?.pins
      .find((pin) => pin.number === 3)?.label).toContain('Rev 1');
    fixture.destroy();
  });
});
