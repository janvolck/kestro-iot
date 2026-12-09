import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { GpioStatus, PeripheralSummary } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class PeripheralsApiService {
  constructor(private readonly http: HttpClient) {}

  getSummary(): Observable<PeripheralSummary> {
    return this.http.get<PeripheralSummary>('/api/kestro/peripherals/summary');
  }

  getGpioStatus(): Observable<GpioStatus> {
    return this.http.get<GpioStatus>('/api/kestro/peripherals/gpios');
  }

  getSensors(): Observable<Record<string, unknown>> {
    return this.http.get<Record<string, unknown>>('/api/kestro/peripherals/sensors');
  }

  getDisplayStatus(): Observable<Record<string, string | null>> {
    return this.http.get<Record<string, string | null>>('/api/kestro/peripherals/displays');
  }

  toggleGpio(pinName: string): Observable<void> {
    return this.http.post<void>(
      `/api/kestro/peripherals/gpios/${encodeURIComponent(pinName)}/toggle`,
      null
    );
  }
}
