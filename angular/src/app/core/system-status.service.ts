import { Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, of, Subject } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';
import { StatusApiService } from './api/status-api.service';
import { PeripheralsApiService } from './api/peripherals-api.service';
import { AuthSessionService } from './auth-session.service';
import { DashboardEventsService } from './dashboard-events.service';
import { PeripheralSummary } from './models/api.models';

@Injectable({ providedIn: 'root' })
export class SystemStatusService {
  readonly applicationState = signal<'checking' | 'online' | 'offline'>('checking');
  readonly applicationVersion = signal('');
  readonly applicationBuildNumber = signal<number | null>(null);
  readonly applicationStatus = signal('');
  readonly deviceModel = signal<string | null>(null);
  readonly hardwarePermissionErrors = signal<string[]>([]);
  readonly peripheralSummary = signal<PeripheralSummary | null>(null);
  readonly summaryUnavailable = signal(false);
  readonly lastChecked = signal<Date | null>(null);
  readonly restarting = signal(false);
  readonly restartMessage = signal('');

  private readonly destroyed = new Subject<void>();
  private polling = false;

  constructor(
    private readonly statusApi: StatusApiService,
    private readonly peripheralsApi: PeripheralsApiService,
    private readonly auth: AuthSessionService,
    private readonly events: DashboardEventsService
  ) {}

  start(): void {
    if (this.polling) {
      return;
    }
    this.polling = true;

    this.events.ticks$
      .pipe(
        switchMap(() =>
          forkJoin({
            application: this.statusApi.getApplicationStatus()
              .pipe(catchError(() => of(null))),
            summary: this.peripheralsApi.getSummary()
              .pipe(catchError(() => of(null)))
          })
        ),
        takeUntil(this.destroyed)
      )
      .subscribe(({ application, summary }) => {
        this.applicationState.set(application ? 'online' : 'offline');
        if (application && this.restarting()) {
          this.restarting.set(false);
          this.restartMessage.set('Application restarted');
        }
        this.applicationVersion.set(application?.version ?? '');
        const configuredInterval = application?.dashboard_refresh_interval_seconds;
        if (typeof configuredInterval === 'number') {
          this.events.setInterval(configuredInterval);
        }
        this.applicationBuildNumber.set(application?.build_number ?? null);
        this.applicationStatus.set(application?.status ?? '');
        this.lastChecked.set(new Date());
        this.deviceModel.set(application?.device_model ?? null);

        this.summaryUnavailable.set(summary === null);
        this.hardwarePermissionErrors.set(summary?.hardware_permission_errors ?? []);
        this.peripheralSummary.set(summary);
      });
  }

  stop(): void {
    this.destroyed.next();
    this.polling = false;
  }

  restart(): void {
    if (!this.auth.authorized() || this.restarting()) {
      return;
    }

    this.restarting.set(true);
    this.restartMessage.set('');
    this.statusApi.restart().subscribe({
      next: () => {
        this.applicationState.set('offline');
        this.restartMessage.set('Restarting application');
      },
      error: (error: HttpErrorResponse) => {
        this.restarting.set(false);
        if (error.status === 401) {
          this.auth.expire();
          return;
        }
        this.restartMessage.set('Could not restart application');
      }
    });
  }
}
