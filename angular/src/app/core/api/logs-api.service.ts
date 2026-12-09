import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApplicationLogEntry } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class LogsApiService {
  constructor(private readonly http: HttpClient) {}

  getApplicationLogs(): Observable<{ logs: ApplicationLogEntry[] }> {
    return this.http.get<{ logs: ApplicationLogEntry[] }>('/api/kestro/peripherals/logs');
  }

  clearApplicationLogs(): Observable<void> {
    return this.http.delete<void>('/api/kestro/peripherals/logs');
  }
}
