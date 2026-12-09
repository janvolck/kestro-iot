import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApplicationStatus } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class StatusApiService {
  constructor(private readonly http: HttpClient) {}

  getApplicationStatus(): Observable<ApplicationStatus> {
    return this.http.get<ApplicationStatus>('/api/kestro/status');
  }

  restart(): Observable<{ status: string }> {
    return this.http.post<{ status: string }>('/api/kestro/restart', {});
  }
}
