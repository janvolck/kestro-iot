import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Observable, Subject, merge, timer } from 'rxjs';
import { map, shareReplay } from 'rxjs/operators';

const KNOWN_TOPICS = ['hello', 'peripherals', 'network', 'configuration', 'status', 'logs'] as const;

/**
 * Event-driven dashboard updates.
 *
 * The backend pushes change notifications over a server-sent events stream
 * (`/api/kestro/events`). `ticks$` emits one item per backend event so
 * dashboard sections can refresh without a polling interval. A slow fallback timer keeps the dashboard roughly current
 * when the event stream is unavailable (for example in unit tests or behind
 * a proxy that does not support SSE).
 */
@Injectable({ providedIn: 'root' })
export class DashboardEventsService {
  readonly connected = signal(false);
  readonly lastEventAt = signal<Date | null>(null);

  private readonly topicSubject = new Subject<string>();

  readonly ticks$: Observable<string> = merge(
    this.topicSubject,
    timer(0, 60_000).pipe(map(() => 'fallback'))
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
      }));
    }
  }
}
