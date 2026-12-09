import { Injectable } from '@angular/core';
import { Observable, of, timer } from 'rxjs';
import { catchError, distinctUntilChanged, map, switchMap } from 'rxjs/operators';

/**
 * Periodic data fetching with per-resource error isolation.
 *
 * Each polled resource emits `null` when its request fails so that one
 * unavailable backend endpoint cannot blank unrelated dashboard sections.
 */
@Injectable({ providedIn: 'root' })
export class PollingService {
  /**
   * Polls `fetch` on an interval. `intervalMs` is observed so a new interval
   * value restarts the timer; each tick emits the fetch result, or `null`
   * when the request failed.
   */
  poll<T>(fetch: () => Observable<T>, intervalMs: Observable<number>): Observable<T | null> {
    return intervalMs.pipe(
      distinctUntilChanged(),
      switchMap((ms) => timer(0, ms)),
      switchMap(() => fetch().pipe(catchError(() => of(null)))),
      map((value) => value as T | null)
    );
  }
}
