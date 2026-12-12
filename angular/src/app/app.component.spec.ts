import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { By } from '@angular/platform-browser';

import { AppComponent } from './app.component';
import { ThemeService } from './core/theme.service';
import { AuthSessionService } from './core/auth-session.service';
import { TopbarComponent } from './features/topbar/topbar.component';

describe('AppComponent', () => {
    let httpMock: HttpTestingController;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
        }).compileComponents();

        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        vi.useRealTimers();
        httpMock.verify();
        window.localStorage.removeItem('kestro-theme');
        document.documentElement.removeAttribute('data-theme');
    });

    it('should create the app', () => {
        const fixture = TestBed.createComponent(AppComponent);
        expect(fixture.componentInstance).toBeTruthy();
        fixture.destroy();
    });

    it('logs in and loads network tools with the account menu closed', () => {
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/network/session')
            .flush(null, { status: 401, statusText: 'Unauthorized' });

        const auth = TestBed.inject(AuthSessionService);
        auth.username.set('jan');
        auth.password.set('secret');
        auth.openLoginDialog();

        auth.login();

        const login = httpMock.expectOne('/api/kestro/network/auth');
        expect(login.request.headers.get('Authorization'))
            .toBe(`Basic ${btoa('jan:secret')}`);
        login.flush(null);

        httpMock.expectOne('/api/kestro/network').flush([]);
        httpMock.expectOne('/api/kestro/configuration/network/interfaces').flush([]);
        expect(auth.authorized()).toBe(true);
        expect(auth.password()).toBe('');
        expect(auth.loginDialogOpen()).toBe(false);
        fixture.destroy();
    });

    it('persists and applies the selected theme', () => {
        const theme = TestBed.inject(ThemeService);

        theme.setPreference('dark');

        expect(window.localStorage.getItem('kestro-theme')).toBe('dark');
        expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
        expect(theme.brandLogoUrl()).toBe('assets/logo/kestro-logo-dark-theme.svg');
    });

    it('places the show/hide logs action in the account menu', async () => {
        vi.useFakeTimers();
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/network/session')
            .flush(null, { status: 401, statusText: 'Unauthorized' });

        TestBed.inject(AuthSessionService).authorized.set(true);
        const topbar = fixture.debugElement.query(By.directive(TopbarComponent)).componentInstance as TopbarComponent;
        topbar.userMenuOpen.set(true);
        await vi.advanceTimersByTimeAsync(0);
        flushDashboardPoll(httpMock, { authorizedConnections: true });
        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
            gpio: [],
            sensors: [],
            displays: []
        });
        fixture.detectChanges();

        const compiled = fixture.nativeElement as HTMLElement;
        const toggle = compiled.querySelector<HTMLButtonElement>('.user-menu .logs-toggle');
        expect(toggle?.textContent).toContain('Show logs');
        expect(compiled.querySelector('.topbar-actions > .logs-toggle')).toBeNull();

        toggle?.click();
        fixture.detectChanges();
        const logsRequest = httpMock.expectOne((request) => request.url === '/api/kestro/peripherals/logs' && request.method === 'GET');
        logsRequest.flush({ logs: [] });
        fixture.detectChanges();

        expect(compiled.querySelector('.user-menu .logs-toggle')?.textContent).toContain('Hide logs');
        expect(compiled.querySelector('#application-logs')).not.toBeNull();
        fixture.destroy();
        vi.useRealTimers();
    });

    it('shows application health, configured devices, and live readings', async () => {
        vi.useFakeTimers();
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/network/session')
            .flush(null, { status: 401, statusText: 'Unauthorized' });
        await vi.advanceTimersByTimeAsync(0);

        flushDashboardPoll(httpMock, {
            status: {
                version: '1.0',
                status: 'Running',
                build_number: 27,
                device_model: 'Hardkernel ODROID-C4'
            },
            summary: {
                gpio: ['board'],
                sensors: ['room', 'power'],
                displays: ['oled']
            },
            details: {
                gpio: [{
                        id: 'board',
                        type: 'board',
                        settings: {},
                        pins: [
                            { pin: 'GPIO17', id: 'button', settings: { mode: 'input' } },
                            { pin: 'GPIO18', id: 'relay', settings: { mode: 'output' } }
                        ]
                    }],
                sensors: [
                    { id: 'room', type: 'dht22', settings: { pin: 'D4' } },
                    { id: 'power', type: 'ina260', settings: { address: '64' } }
                ],
                displays: [{
                        id: 'oled',
                        type: 'ssd1306',
                        settings: {
                            connection: 'i2c',
                            address: '0x3C',
                            width: '128',
                            height: '64',
                            text_format: '{{ local_address }}'
                        }
                    }]
            },
            gpio: {
                inputs: [{ pin: 'button', value: true }],
                outputs: [{ pin: 'relay', value: false }],
                pulses: []
            },
            sensors: {
                'room.temperature': 21.5,
                'room.humidity': 50,
                'power.voltage': 5,
                'power.current': 0.2
            },
            displays: { oled: 'Kestro 192.168.1.20' },
            networkStatus: [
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
            ]
        });

        fixture.detectChanges();
        const compiled = fixture.nativeElement as HTMLElement;
        expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
        expect(compiled.querySelector('.health-detail')?.textContent).toContain('Build #27');
        expect(compiled.querySelector('.device-model')?.textContent).toContain('Hardkernel ODROID-C4');
        const peripheralTables = compiled.querySelectorAll('.configuration-category');
        expect(peripheralTables.length).toBe(3);
        expect(peripheralTables[0].textContent).toContain('GPIO');
        expect(peripheralTables[1].textContent).toContain('Sensors');
        expect(peripheralTables[2].textContent).toContain('Displays');
        expect(compiled.querySelectorAll('.peripheral-device-row').length).toBe(4);
        expect(compiled.querySelector('.device-status-label')?.textContent).toContain('Active');
        expect(compiled.textContent).toContain('room.temperature');
        expect(compiled.textContent).toContain('21.5');
        expect(compiled.textContent).toContain('ssd1306');
        const gpioRow = peripheralTables[0].querySelector<HTMLButtonElement>('.peripheral-row-toggle');
        gpioRow?.click();
        fixture.detectChanges();
        expect(compiled.textContent).toContain('button · Input: High');
        expect(compiled.textContent).toContain('relay · Output: Low');
        expect(compiled.textContent).toContain('GPIO17 → button');

        const sensorRows = Array.from(peripheralTables[1].querySelectorAll<HTMLButtonElement>('.peripheral-row-toggle'));
        sensorRows[0]?.click();
        fixture.detectChanges();
        expect(compiled.textContent).toContain('Temperature: 21.5 °C');
        expect(compiled.textContent).toContain('Humidity: 50%');
        sensorRows[1]?.click();
        fixture.detectChanges();
        expect(compiled.textContent).toContain('Voltage: 5.000 V');
        expect(compiled.textContent).toContain('Current: 0.200 A');

        const displayRow = peripheralTables[2].querySelector<HTMLButtonElement>('.peripheral-row-toggle');
        displayRow?.click();
        fixture.detectChanges();
        expect(compiled.textContent).toContain('I²C address: 0x3C');
        expect(compiled.textContent).toContain('Resolution: 128 × 64 px');
        expect(compiled.textContent).toContain('Text template: {{ local_address }}');
        expect(compiled.querySelector('.display-preview')?.textContent?.trim())
            .toBe('Kestro 192.168.1.20');
        expect(compiled.querySelector('.network-section')).not.toBeNull();
        const networkCollapse = compiled.querySelector<HTMLButtonElement>('.network-section .section-collapse-toggle');
        const networkContent = compiled.querySelector<HTMLDivElement>('#network-connections-content');
        expect(networkCollapse?.getAttribute('aria-expanded')).toBe('true');
        networkCollapse?.click();
        fixture.detectChanges();
        expect(networkCollapse?.getAttribute('aria-expanded')).toBe('false');
        expect(networkContent?.hidden).toBe(true);
        networkCollapse?.click();
        fixture.detectChanges();
        expect(compiled.textContent).toContain('Home WiFi');
        expect(compiled.textContent).toContain('Active');
        expect(compiled.textContent).toContain('Ethernet');
        expect(compiled.textContent).toContain('Available');
        expect(compiled.querySelector('.network-editor')).toBeNull();
        expect(compiled.querySelector('.configuration-device')).toBeNull();
        expect(compiled.querySelector('app-configuration-panel')).not.toBeNull();
        expect(compiled.querySelector('[role="dialog"]')).toBeNull();

        const outputToggle = compiled.querySelector<HTMLButtonElement>('.gpio-output-toggle');
        expect(compiled.querySelectorAll('.gpio-output-toggle').length).toBe(1);
        expect(outputToggle?.getAttribute('aria-label'))
            .toBe('Toggle relay output (currently Low)');
        expect(outputToggle?.getAttribute('aria-pressed')).toBe('false');
        expect(outputToggle?.textContent).toContain('Click to toggle');
        expect(outputToggle?.querySelector('.gpio-switch')?.textContent).toContain('OFF');
        outputToggle?.click();
        const toggleRequest = httpMock.expectOne('/api/kestro/peripherals/gpios/relay/toggle');
        expect(toggleRequest.request.method).toBe('POST');
        toggleRequest.flush(null);
        fixture.detectChanges();
        expect(outputToggle?.textContent).toContain('High');
        expect(outputToggle?.getAttribute('aria-pressed')).toBe('true');
        expect(outputToggle?.querySelector('.gpio-switch')?.classList.contains('is-on')).toBe(true);
        expect(outputToggle?.querySelector('.gpio-switch')?.textContent).toContain('ON');

        const displayDriver = Array.from(compiled.querySelectorAll<HTMLButtonElement>('.device-driver')).find((button) => button.getAttribute('aria-label') === 'Show pinout for ssd1306');
        displayDriver?.click();
        fixture.detectChanges();
        expect(compiled.querySelector('.peripheral-pinout-dialog')?.textContent)
            .toContain('I²C connection');
        expect(compiled.querySelector('.peripheral-pinout-dialog')?.textContent)
            .toContain('Configured I²C address: 0x3C');
        compiled.querySelector<HTMLButtonElement>('.peripheral-pinout-dialog [aria-label="Close peripheral pinout"]')?.click();
        fixture.detectChanges();

        compiled.querySelector<HTMLButtonElement>('.account-button')?.click();
        fixture.detectChanges();
        expect(compiled.querySelector('[role="dialog"]')).not.toBeNull();
        fixture.destroy();
        vi.useRealTimers();
    });

    it('keeps the dashboard available and explains hardware permission recovery', async () => {
        vi.useFakeTimers();
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/network/session')
            .flush(null, { status: 401, statusText: 'Unauthorized' });
        await vi.advanceTimersByTimeAsync(0);

        flushDashboardPoll(httpMock, {
            status: {
                version: '1.0',
                status: 'Running'
            },
            summary: {
                gpio: [],
                sensors: [],
                displays: [],
                hardware_permission_errors: ['GPIO', 'Sensors']
            }
        });

        fixture.detectChanges();
        const compiled = fixture.nativeElement as HTMLElement;
        expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
        expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
            .toContain('Permission was denied');
        expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
            .toContain('./11_setup_target.sh');
        expect(compiled.querySelector('.hardware-permission-alert')?.textContent)
            .toContain('udev');
        fixture.destroy();
        vi.useRealTimers();
    });

    it('restores an authenticated server session on page load', async () => {
        vi.useFakeTimers();
        const fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();

        httpMock.expectOne('/api/kestro/network/session').flush(null);
        expect(TestBed.inject(AuthSessionService).authorized()).toBe(true);
        httpMock.expectOne('/api/kestro/network').flush([]);
        httpMock.expectOne('/api/kestro/configuration/network/interfaces').flush([]);

        await vi.advanceTimersByTimeAsync(0);
        flushDashboardPoll(httpMock, {
            authorizedConnections: true
        });

        fixture.detectChanges();
        httpMock.expectOne('/api/kestro/configuration/peripherals').flush({
            gpio: [],
            sensors: [],
            displays: []
        });
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.logs-raw-link')).not.toBeNull();
        fixture.destroy();
        vi.useRealTimers();
    });
});

interface DashboardPollResponses {
    status?: Record<string, unknown>;
    summary?: Record<string, unknown>;
    details?: Record<string, unknown>;
    gpio?: Record<string, unknown>;
    sensors?: Record<string, unknown>;
    displays?: Record<string, unknown>;
    networkStatus?: unknown[];
    authorizedConnections?: boolean;
}

function flushDashboardPoll(httpMock: HttpTestingController, responses: DashboardPollResponses = {}): void {
    httpMock.expectOne('/api/kestro/status')
        .flush(responses.status ?? { version: '1.0', status: 'Running' });
    httpMock.expectOne('/api/kestro/peripherals/summary')
        .flush(responses.summary ?? { gpio: [], sensors: [], displays: [] });
    httpMock.expectOne('/api/kestro/configuration/peripherals/summary')
        .flush(responses.details ?? { gpio: [], sensors: [], displays: [] });
    httpMock.expectOne('/api/kestro/peripherals/gpios')
        .flush(responses.gpio ?? { inputs: [], outputs: [], pulses: [] });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush(responses.sensors ?? {});
    httpMock.expectOne('/api/kestro/peripherals/displays').flush(responses.displays ?? {});
    httpMock.expectOne('/api/kestro/network/status').flush(responses.networkStatus ?? []);
    if (responses.authorizedConnections) {
        httpMock.expectOne('/api/kestro/network').flush([]);
    }
}
