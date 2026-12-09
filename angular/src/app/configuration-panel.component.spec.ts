import { FormsModule } from '@angular/forms';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConfigurationPanelComponent } from './configuration-panel.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('ConfigurationPanelComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
    declarations: [ConfigurationPanelComponent],
    imports: [FormsModule],
    providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
}).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('loads structured peripheral settings and saves them for an explicit restart', () => {
    const fixture = TestBed.createComponent(ConfigurationPanelComponent);
    fixture.componentRef.setInput('adminAuthorized', true);
    fixture.detectChanges();

    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [{
        id: 'board.io',
        type: 'board',
        enabled: true,
        settings: {},
        pins: [{
          pin: 'd5',
          id: 'room.light',
          settings: { mode: 'output', value: 'false' }
        }]
      }],
      sensors: [{
        id: 'room',
        type: 'dht22',
        enabled: false,
        settings: { pin: 'd4' }
      }],
      displays: []
    });
    fixture.detectChanges();
    const gpioRow = fixture.nativeElement.querySelector(
      '.configuration-category:first-of-type .peripheral-row-toggle'
    ) as HTMLButtonElement;
    gpioRow.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('room.light');
    const expandedGpioRow = gpioRow.closest('.peripheral-device-row') as HTMLElement;
    expect(expandedGpioRow.querySelector('.device-status-label')?.textContent)
      .toContain('Active');
    expect(expandedGpioRow.querySelector('.configuration-device')).not.toBeNull();
    expect(fixture.nativeElement.querySelector(
      '.configuration-category:nth-of-type(2) .device-status-label'
    )?.textContent).toContain('Disabled');
    expect(fixture.nativeElement.textContent).toContain('Changes require an application restart');
    const pinoutButtons = fixture.nativeElement.querySelectorAll(
      '.supported-driver-pinout'
    ) as NodeListOf<HTMLButtonElement>;
    expect(pinoutButtons.length).toBe(7);
    const requestedPinouts: { type: string; device: unknown }[] = [];
    fixture.componentInstance.pinoutRequested.subscribe((event) => requestedPinouts.push(event));
    const hcSr04Pinout = Array.from(pinoutButtons)
      .find((button) => button.textContent?.includes('HC-SR04'));
    hcSr04Pinout?.click();
    expect(requestedPinouts).toEqual([{ type: 'hc-sr04', device: null }]);

    const gpioToggle = fixture.nativeElement.querySelector(
      '.configuration-category-toggle[aria-controls="configuration-category-gpio"]'
    ) as HTMLButtonElement;
    const gpioContent = fixture.nativeElement.querySelector(
      '#configuration-category-gpio'
    ) as HTMLDivElement;
    const sensorsContent = fixture.nativeElement.querySelector(
      '#configuration-category-sensors'
    ) as HTMLDivElement;
    expect(gpioToggle.getAttribute('aria-expanded')).toBe('true');
    gpioToggle.click();
    fixture.detectChanges();
    expect(gpioToggle.getAttribute('aria-expanded')).toBe('false');
    expect(gpioContent.hidden).toBeTrue();
    expect(sensorsContent.hidden).toBeFalse();
    gpioToggle.click();
    fixture.detectChanges();

    fixture.componentInstance.categories[2].devices.push({
      id: 'oled',
      type: 'ssd1306',
      enabled: false,
      settings: { width: 128 }
    });
    fixture.componentInstance.save();
    const saveRequest = httpMock.expectOne('/api/kestro/configuration/peripherals');
    expect(saveRequest.request.method).toBe('PUT');
    expect(saveRequest.request.body.gpio[0].pins[0].id).toBe('room.light');
    expect(saveRequest.request.body.displays[0].settings.width).toBe('128');
    saveRequest.flush({ status: 'saved', restart_required: true });

    expect(fixture.componentInstance.message).toContain('Restart Kestro');
    fixture.destroy();
  });

  it('reuses display fields until the connection changes', () => {
    const fixture = TestBed.createComponent(ConfigurationPanelComponent);
    const component = fixture.componentInstance;
    const displays = component.categories[2];
    component.addDevice(displays);
    const device = displays.devices[0];

    const i2cFields = component.fieldsFor(displays, device);
    expect(component.fieldsFor(displays, device)).toBe(i2cFields);

    device.settings['connection'] = 'spi';
    const spiFields = component.fieldsFor(displays, device);
    expect(spiFields).not.toBe(i2cFields);
    expect(spiFields.map((field) => field.name)).toContain('pin_cs');
    expect(component.fieldsFor(displays, device)).toBe(spiFields);
    fixture.destroy();
  });

  it('shows available display property names and their current values', () => {
    const fixture = TestBed.createComponent(ConfigurationPanelComponent);
    fixture.componentRef.setInput('adminAuthorized', true);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [],
      sensors: [],
      displays: [{
        id: 'main.display',
        type: 'ssd1306',
        enabled: true,
        settings: { text_format: '' }
      }]
    });
    fixture.detectChanges();
    const displayRow = fixture.nativeElement.querySelector(
      '.configuration-category:last-of-type .peripheral-row-toggle'
    ) as HTMLButtonElement;
    displayRow.click();
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll(
      'button'
    ) as NodeListOf<HTMLButtonElement>;
    const showButton = Array.from(buttons).find((button) =>
      button.textContent?.includes('Show available properties and values') === true
    );
    expect(showButton).toBeDefined();
    showButton?.click();
    const propertiesRequest = httpMock.expectOne('/api/kestro/peripherals/display-properties');
    expect(propertiesRequest.request.method).toBe('GET');
    propertiesRequest.flush({ local_address: 'eth0: 192.0.2.1', room_temperature: '20' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Current display properties');
    expect(fixture.nativeElement.textContent).toContain('room_temperature');
    expect(fixture.nativeElement.textContent).toContain('20');
    expect(fixture.nativeElement.textContent).toContain('eth0: 192.0.2.1');
    fixture.destroy();
  });

  it('offers only unused hardware pins supported by each GPIO device type', () => {
    const fixture = TestBed.createComponent(ConfigurationPanelComponent);
    fixture.componentRef.setInput('adminAuthorized', true);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [{
        id: 'board.io',
        type: 'board',
        enabled: true,
        settings: {},
        pins: [
          { pin: 'd1', id: 'light.one', settings: {} },
          { pin: 'd2', id: 'light.two', settings: {} }
        ]
      }, {
        id: 'mcp.io',
        type: 'mcp23017',
        enabled: true,
        settings: {},
        pins: [{ pin: 'gpa0', id: 'light.three', settings: {} }]
      }],
      sensors: [],
      displays: []
    });
    fixture.detectChanges();
    const rowToggles = fixture.nativeElement.querySelectorAll(
      '.configuration-category:first-of-type .peripheral-row-toggle'
    ) as NodeListOf<HTMLButtonElement>;
    rowToggles[0].click();
    fixture.detectChanges();

    const boardEditor = fixture.nativeElement.querySelector(
      '.configuration-category:first-of-type .configuration-device'
    ) as HTMLElement;
    const boardPinSelects = boardEditor.querySelectorAll(
      '.gpio-channel label:first-of-type select'
    ) as NodeListOf<HTMLSelectElement>;
    expect(boardPinSelects.length).toBe(2);
    expect(boardPinSelects[0].querySelector('option[value="d1"]')).not.toBeNull();
    expect(boardPinSelects[0].querySelector('option[value="d2"]')).toBeNull();
    expect(boardPinSelects[0].querySelectorAll('option').length).toBe(127);

    rowToggles[0].click();
    rowToggles[1].click();
    fixture.detectChanges();
    const expanderEditor = fixture.nativeElement.querySelector(
      '.configuration-category:first-of-type .configuration-device'
    ) as HTMLElement;
    const expanderPinSelect = expanderEditor.querySelector(
      '.gpio-channel select'
    ) as HTMLSelectElement;

    expect(expanderPinSelect.querySelector('option[value="gpa0"]')).not.toBeNull();
    expect(expanderPinSelect.querySelector('option[value="d1"]')).toBeNull();
    expect(expanderPinSelect.querySelectorAll('option').length).toBe(16);
    fixture.destroy();
  });

  it('shows the input pull setting only for input-capable GPIO modes', () => {
    const fixture = TestBed.createComponent(ConfigurationPanelComponent);
    fixture.componentRef.setInput('adminAuthorized', true);
    fixture.detectChanges();
    httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
      gpio: [{
        id: 'board.io',
        type: 'board',
        enabled: true,
        settings: {},
        pins: [
          { pin: 'd1', id: 'light.out', settings: { mode: 'output' } },
          { pin: 'd2', id: 'button.in', settings: { mode: 'input' } },
          { pin: 'd3', id: 'counter', settings: { mode: 'pulses' } }
        ]
      }],
      sensors: [],
      displays: []
    });
    fixture.detectChanges();
    const rowToggle = fixture.nativeElement.querySelector(
      '.configuration-category:first-of-type .peripheral-row-toggle'
    ) as HTMLButtonElement;
    rowToggle.click();
    fixture.detectChanges();

    const channels = fixture.nativeElement.querySelectorAll(
      '.gpio-channel'
    ) as NodeListOf<HTMLElement>;
    expect(channels[0].textContent).not.toContain('Input pull');
    expect(channels[1].textContent).toContain('Input pull');
    expect(channels[2].textContent).toContain('Input pull');
    fixture.destroy();
  });
});
