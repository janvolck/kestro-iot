import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

import { LogsSectionComponent } from './features/logs/logs-section.component';
import { AuthSessionService } from './core/auth-session.service';

describe('LogsSectionComponent', () => {
    let httpMock: HttpTestingController;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [LogsSectionComponent],
            providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
        }).compileComponents();

        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        vi.useRealTimers();
        httpMock.verify();
    });

    function create(): {
        fixture: ComponentFixture<LogsSectionComponent>;
        component: LogsSectionComponent;
        auth: AuthSessionService;
    } {
        const fixture = TestBed.createComponent(LogsSectionComponent);
        return {
            fixture,
            component: fixture.componentInstance,
            auth: TestBed.inject(AuthSessionService)
        };
    }

    it('filters log entries by checkbox-selected severity and category', () => {
        const { component, fixture } = create();
        component.logs.set([
            {
                timestamp: '2026-12-06T15:00:00+01:00',
                level: 'DEBUG',
                category: 'gpio',
                logger: 'kestro_iot.peripherals.gpio',
                message: 'refresh started'
            },
            {
                timestamp: '2026-12-06T15:00:01+01:00',
                level: 'INFO',
                category: 'gpio',
                logger: 'kestro_iot.peripherals.gpio',
                message: 'pin changed'
            },
            {
                timestamp: '2026-12-06T15:00:02+01:00',
                level: 'WARNING',
                category: 'network',
                logger: 'kestro_iot.network',
                message: 'network refresh failed'
            }
        ]);

        component.selectedLogLevels.set({ DEBUG: false, WARNING: false, ERROR: false });
        expect(component.filteredApplicationLogs().map((entry) => entry.message))
            .toEqual(['pin changed']);

        component.selectedLogLevels.set({});
        component.selectedLogCategories.set({ gpio: false });
        expect(component.filteredApplicationLogs().map((entry) => entry.message))
            .toEqual(['network refresh failed']);
        expect(component.availableLogCategories()).toEqual(['gpio', 'network']);
        fixture.destroy();
    });

    it('shows four log columns and keeps filter controls available when all levels are hidden', async () => {
        vi.useFakeTimers();
        const { fixture, component, auth } = create();
        auth.authorized.set(true);
        fixture.componentRef.setInput('visible', true);
        fixture.detectChanges();
        httpMock.expectOne((request) => request.url === '/api/kestro/peripherals/logs' && request.method === 'GET').flush({ logs: [] });
        await vi.advanceTimersByTimeAsync(2000);

        httpMock.expectOne('/api/kestro/peripherals/logs')
            .flush({ logs: [] });
        component.logs.set([{
                timestamp: '2026-12-06T15:00:00+01:00',
                level: 'INFO',
                category: 'api',
                logger: 'kestro_iot.webapp',
                message: 'request completed'
            }]);
        fixture.detectChanges();

        const compiled = fixture.nativeElement as HTMLElement;
        expect(Array.from(compiled.querySelectorAll('.log-table thead th'))
            .map((heading) => heading.textContent?.trim().replace(/\s+/g, ' ')))
            .toEqual(['Timestamp', 'Level', 'Category', 'Message']);
        expect(compiled.querySelector('.log-table time')?.textContent)
            .toMatch(/\.\d{3}/);

        compiled.querySelector<HTMLButtonElement>('[aria-label="Filter by level"]')?.click();
        fixture.detectChanges();
        const infoCheckbox = compiled.querySelectorAll<HTMLInputElement>('.log-filter-menu input')[1];
        expect(infoCheckbox).toBeDefined();
        if (infoCheckbox) {
            infoCheckbox.checked = false;
            infoCheckbox.dispatchEvent(new Event('change'));
        }
        fixture.detectChanges();

        expect(component.filteredApplicationLogs()).toEqual([]);
        expect(compiled.querySelector('.log-table-scroll')).not.toBeNull();
        expect(compiled.querySelector('[aria-label="Filter by level"]')).not.toBeNull();
        fixture.destroy();
        vi.useRealTimers();
    });

    it('clears logs and ignores a GET response that was already in flight', async () => {
        vi.useFakeTimers();
        const { fixture, component, auth } = create();
        auth.authorized.set(true);
        fixture.componentRef.setInput('visible', true);
        fixture.detectChanges();
        httpMock.expectOne((request) => request.url === '/api/kestro/peripherals/logs' && request.method === 'GET').flush({ logs: [] });
        await vi.advanceTimersByTimeAsync(2000);
        const pendingLogs = httpMock.expectOne((request) => request.url === '/api/kestro/peripherals/logs' && request.method === 'GET');

        component.clearLogs();
        const clearRequest = httpMock.expectOne((request) => request.url === '/api/kestro/peripherals/logs' && request.method === 'DELETE');
        expect(clearRequest.request.method).toBe('DELETE');
        clearRequest.flush(null);
        pendingLogs.flush({
            logs: [{
                    timestamp: '2026-12-06T15:00:00+01:00',
                    level: 'INFO',
                    category: 'api',
                    logger: 'kestro_iot.webapp',
                    message: 'stale response'
                }]
        });

        expect(component.logs()).toEqual([]);
        expect(component.clearingLogs()).toBe(false);
        fixture.destroy();
        vi.useRealTimers();
    });

    it('toggles scroll lock and identifies the enabled state', () => {
        const { component, fixture } = create();

        expect(component.scrollLockEnabled()).toBe(true);
        component.toggleScrollLock();
        expect(component.scrollLockEnabled()).toBe(false);
        component.toggleScrollLock();
        expect(component.scrollLockEnabled()).toBe(true);
        fixture.destroy();
    });
});
