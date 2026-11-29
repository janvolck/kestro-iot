import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AppComponent } from './app.component';
import { ConfigurationPanelComponent } from './configuration-panel.component';

describe('AppComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FormsModule, HttpClientTestingModule],
      declarations: [AppComponent, ConfigurationPanelComponent],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    window.localStorage.removeItem('kestro-theme');
    document.documentElement.removeAttribute('data-theme');
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
    fixture.destroy();
  });

  it('persists and applies the selected theme', () => {
    const fixture = TestBed.createComponent(AppComponent);

    fixture.componentInstance.setThemePreference('dark');

    expect(window.localStorage.getItem('kestro-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(fixture.componentInstance.brandLogoUrl)
      .toBe('assets/logo/kestro-logo-dark-theme.svg');
    fixture.destroy();
  });

  it('sends credentials once and opens the network tools after login', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.networkAdminUsername = 'jan';
    fixture.componentInstance.networkAdminPassword = 'secret';

    fixture.componentInstance.loginNetworkAdmin();

    const login = httpMock.expectOne('/api/kestro/network/auth');
    expect(login.request.headers.get('Authorization'))
      .toBe(`Basic ${btoa('jan:secret')}`);
    login.flush(null);

    httpMock.expectOne('/api/kestro/network').flush([]);
    expect(fixture.componentInstance.networkAdminAuthorized).toBeTrue();
    expect(fixture.componentInstance.networkAdminPassword).toBe('');
    expect(fixture.componentInstance.showUserMenu).toBeTrue();
    fixture.destroy();
  });

  it('places the show/hide logs action in the account menu', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.componentInstance.networkAdminAuthorized = true;
    fixture.componentInstance.showUserMenu = true;
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const toggle = compiled.querySelector<HTMLButtonElement>('.user-menu .logs-toggle');
    expect(toggle?.textContent).toContain('Show logs');
    expect(compiled.querySelector('.topbar-actions > .logs-toggle')).toBeNull();

    toggle?.click();
    const logsRequest = httpMock.expectOne('/api/kestro/peripherals/logs');
    logsRequest.flush({ logs: [] });
    fixture.detectChanges();

    expect(compiled.querySelector('.user-menu .logs-toggle')?.textContent).toContain('Hide logs');
    expect(compiled.querySelector('#application-logs')).not.toBeNull();
    fixture.destroy();
  });

  it('shows application health, configured devices, and live readings', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    tick();

    httpMock.expectOne('/api/kestro/status').flush({ version: '1.0', status: 'Running' });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: ['board'],
      sensors: ['room'],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [{ pin: 'button', value: true }],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({ 'room.temperature': 21.5 });
    httpMock.expectOne('/api/kestro/network/status').flush([
      {
        id: 'Home WiFi',
        uuid: 'home-uuid',
        type: 'wifi',
        interface_name: 'wlan0',
        active: true
      },
      {
        id: 'Ethernet',
        uuid: 'ethernet-uuid',
        type: 'ethernet',
        interface_name: 'eth0',
        active: false
      }
    ]);

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
    expect(compiled.querySelector('.module-card h3')?.textContent).toContain('GPIO');
    expect(compiled.textContent).toContain('room.temperature');
    expect(compiled.textContent).toContain('21.5');
    expect(compiled.textContent).toContain('button');
    expect(compiled.querySelector('.network-section')).not.toBeNull();
    expect(compiled.textContent).toContain('Home WiFi');
    expect(compiled.textContent).toContain('Active');
    expect(compiled.textContent).toContain('Ethernet');
    expect(compiled.textContent).toContain('Available');
    expect(compiled.querySelector('.network-editor')).toBeNull();
    expect(compiled.querySelector('app-configuration-panel')).toBeNull();
    expect(compiled.querySelector('[role="dialog"]')).toBeNull();

    compiled.querySelector<HTMLButtonElement>('.account-button')?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('[role="dialog"]')).not.toBeNull();
    fixture.destroy();
  }));
});
