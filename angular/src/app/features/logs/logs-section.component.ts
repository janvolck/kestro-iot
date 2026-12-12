import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild
} from '@angular/core';
import { DatePipe, NgClass, TitleCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, filter, map, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApplicationLogEntry } from '../../core/models/api.models';
import { AuthSessionService } from '../../core/auth-session.service';
import { LogsApiService } from '../../core/api/logs-api.service';
import { DashboardEventsService } from '../../core/dashboard-events.service';

@Component({
  selector: 'app-logs-section',
  standalone: true,
  imports: [DatePipe, NgClass, TitleCasePipe],
  templateUrl: './logs-section.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LogsSectionComponent implements AfterViewChecked {
  readonly visible = input(false);

  readonly authorized = inject(AuthSessionService).authorized;
  private readonly logsApi = inject(LogsApiService);
  private readonly auth = inject(AuthSessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly events = inject(DashboardEventsService);
  private logRequestGeneration = 0;
  private logScrollPending = false;

  readonly logs = signal<ApplicationLogEntry[]>([]);
  readonly logsUnavailable = signal(false);
  readonly logsActionError = signal('');
  readonly selectedLogLevels = signal<Record<string, boolean>>({});
  readonly selectedLogCategories = signal<Record<string, boolean>>({});
  readonly activeLogFilter = signal<'level' | 'category' | null>(null);
  readonly clearingLogs = signal(false);
  readonly scrollLockEnabled = signal(true);
  readonly logLevels = ['DEBUG', 'INFO', 'WARNING', 'ERROR'];

  readonly availableLogCategories = computed<string[]>(() =>
    [...new Set(this.logs().map((entry) => entry.category))]
      .sort((left, right) => left.localeCompare(right))
  );

  readonly filteredApplicationLogs = computed<ApplicationLogEntry[]>(() =>
    this.logs().filter((entry) =>
      this.isLogLevelSelected(entry.level) && this.isLogCategorySelected(entry.category)
    )
  );

  readonly logScrollContainer =
    viewChild<ElementRef<HTMLDivElement>>('logScrollContainer');

  constructor() {
    this.events.ticks$
      .pipe(
        filter(() => this.authorized() && this.visible()),
        switchMap(() => this.fetchLogs()),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ response, generation }) => {
        if (generation === this.logRequestGeneration) {
          this.updateLogs(response);
        }
      });

    effect(() => {
      if (this.authorized() && this.visible()) {
        this.refreshLogs();
      }
    });

    effect(() => {
      if (!this.authorized()) {
        this.reset();
      }
    });
  }

  private reset(): void {
    this.logs.set([]);
    this.logsUnavailable.set(false);
    this.logsActionError.set('');
    this.selectedLogLevels.set({});
    this.selectedLogCategories.set({});
    this.activeLogFilter.set(null);
    this.clearingLogs.set(false);
    this.logScrollPending = false;
  }

  isLogLevelSelected(level: string): boolean {
    return this.selectedLogLevels()[level] !== false;
  }

  isLogCategorySelected(category: string): boolean {
    return this.selectedLogCategories()[category] !== false;
  }

  setLogLevelSelected(level: string, event: Event): void {
    const selected = (event.target as HTMLInputElement).checked;
    this.selectedLogLevels.update((current) => ({ ...current, [level]: selected }));
  }

  setLogCategorySelected(category: string, event: Event): void {
    const selected = (event.target as HTMLInputElement).checked;
    this.selectedLogCategories.update((current) => ({ ...current, [category]: selected }));
  }

  toggleLogFilter(filterName: 'level' | 'category'): void {
    this.activeLogFilter.update((current) => (current === filterName ? null : filterName));
  }

  toggleScrollLock(): void {
    this.scrollLockEnabled.update((enabled) => !enabled);
    if (this.scrollLockEnabled()) {
      this.logScrollPending = true;
    }
  }

  clearLogs(): void {
    if (!this.authorized() || this.clearingLogs()) {
      return;
    }

    this.clearingLogs.set(true);
    this.logsActionError.set('');
    const generation = ++this.logRequestGeneration;
    this.logsApi.clearApplicationLogs().subscribe({
      next: () => {
        if (generation !== this.logRequestGeneration) {
          return;
        }
        this.logRequestGeneration += 1;
        this.logs.set([]);
        this.logsUnavailable.set(false);
        this.logsActionError.set('');
        this.activeLogFilter.set(null);
        this.logScrollPending = false;
        this.clearingLogs.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.clearingLogs.set(false);
        if (error.status === 401) {
          this.auth.expire();
          return;
        }
        this.logsActionError.set('Could not clear application logs.');
      }
    });
  }

  private fetchLogs(): Observable<{
    response: { logs: ApplicationLogEntry[] } | null;
    generation: number;
  }> {
    const generation = this.logRequestGeneration;
    return this.logsApi.getApplicationLogs()
      .pipe(
        map((response) => ({ response, generation })),
        catchError((error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.auth.expire();
          }
          return of({ response: null, generation });
        })
      );
  }

  private refreshLogs(): void {
    this.fetchLogs().subscribe(({ response, generation }) => {
      if (generation === this.logRequestGeneration) {
        this.updateLogs(response);
      }
    });
  }

  private updateLogs(response: { logs: ApplicationLogEntry[] } | null): void {
    if (!this.authorized()) {
      return;
    }

    this.logsUnavailable.set(response === null);
    if (response) {
      this.logs.set(response.logs);
      this.logsActionError.set('');
      this.logScrollPending = true;
    }
  }

  ngAfterViewChecked(): void {
    if (!this.scrollLockEnabled() || !this.logScrollPending) {
      return;
    }

    const container = this.logScrollContainer()?.nativeElement;
    if (!container) {
      return;
    }
    container.scrollTop = container.scrollHeight;
    this.logScrollPending = false;
  }
}
