import { Injectable, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';

export type RefreshInterval = 1 | 5 | 10 | 15 | 20 | 25 | 30;

@Injectable({ providedIn: 'root' })
export class DashboardRefreshService {
  private readonly intervalSubject = new BehaviorSubject<RefreshInterval>(10);

  readonly intervalSeconds = signal<RefreshInterval>(10);
  readonly interval$ = this.intervalSubject.pipe(distinctUntilChanged());

  setInterval(seconds: RefreshInterval): void {
    this.intervalSeconds.set(seconds);
    this.intervalSubject.next(seconds);
  }
}
