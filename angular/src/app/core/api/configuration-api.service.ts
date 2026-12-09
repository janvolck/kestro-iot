import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { PeripheralDetailsSummary } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class ConfigurationApiService {
  constructor(private readonly http: HttpClient) {}

  getPeripheralDetailsSummary(): Observable<PeripheralDetailsSummary> {
    return this.http.get<PeripheralDetailsSummary>(
      '/api/kestro/configuration/peripherals/summary'
    );
  }

  getPeripheralConfigurations(): Observable<
    Record<'gpio' | 'sensors' | 'displays', never[]>
  > {
    return this.http.get<Record<'gpio' | 'sensors' | 'displays', never[]>>(
      '/api/kestro/configuration/peripherals'
    );
  }
}
