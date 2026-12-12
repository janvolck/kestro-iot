import { Injectable, NgZone, inject, signal } from '@angular/core';
import { BehaviorSubject, Observable, Subject, merge, timer } from 'rxjs';
import { distinctUntilChanged, map, shareReplay, switchMap, take } from 'rxjs/operators';

const KNOWN_TOPICS = ['hello', 'peripherals', 'network', 'configuration', 'status', 'logs'] as const;

const MIN_INTERVAL_SECONDS = 1;
const MAX_INTERVAL_SECONDS = 60;

const BURST_INTERVAL_MS = 250;
const BURST_TICKS = 8; // 8 x 250ms = 2s of rapid refresh after an event

/**
 * Event-driven dashboard updates with a configurable fallback interval.
 *
 * The backend pushes change notifications over a server-sent events stream
 * (`/api/kestro/events`). Every event triggers an immediate tick plus a short
 * burst (every 250ms for 2s) so state that settles asynchronously — for example
 * after a service restart — is picked up quickly. Between events, `ticks$`
 * falls back to a periodic tick using the configured interval (minimum 1s).
 */
@Injectable({ providedIn: 'root' })
export class DashboardEventsService {
  readonly connected = signal(false);
  readonly lastEventAt = signal<Date | null>(null);

  private readonly intervalSubject = new BehaviorSubject<number>(10);
  readonly intervalSeconds = signal<number>(10);

  private readonly topicSubject = new Subject<string>();
  private readonly burstSubject = new Subject<void>();

  readonly ticks$: Observable<string> = merge(
    this.topicSubject,
    this.burstSubject.pipe(
      switchMap(() => timer(BURST_INTERVAL_MS, BURST_INTERVAL_MS).pipe(
        take(BURST_TICKS),
        map(() => 'burst')
      ))
    ),
    this.intervalSubject.pipe(
      distinctUntilChanged(),
      switchMap((seconds) => timer(0, seconds * 1_000).pipe(map(() => 'fallback')))
    )
  ).pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor() {
    if (typeof EventSource === 'undefined') {
      return;
    }
    const zone = inject(NgZone);
    const source = new EventSource('/api/kestro/events');
    source.onopen = () => zone.run(() => this.connected.set(true));
    source.onerror = () => zone.run(() => this.connected.set(false));
    for (const topic of KNOWN_TOPICS) {
      source.addEventListener(topic, () => zone.run(() => {
        this.connected.set(true);
        this.lastEventAt.set(new Date());
        this.topicSubject.next(topic);
        this.burstSubject.next();
      }));
    }
  }

  setInterval(seconds: number): void {
    if (!Number.isFinite(seconds)) {
      return;
    }
    const clamped = Math.round(
      Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, seconds))
    );
    this.intervalSeconds.set(clamped);
    this.intervalSubject.next(clamped);
  }
}
