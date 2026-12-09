import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import {
  MonitoredNetworkInterface,
  NetworkConnection,
  NetworkConnectionCreatePayload,
  NetworkConnectionStatus,
  NetworkConnectionUpdatePayload
} from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class NetworkApiService {
  constructor(private readonly http: HttpClient) {}

  getStatus(): Observable<NetworkConnectionStatus[]> {
    return this.http.get<NetworkConnectionStatus[]>('/api/kestro/network/status');
  }

  getConnections(): Observable<NetworkConnection[]> {
    return this.http.get<NetworkConnection[]>('/api/kestro/network');
  }

  getMonitoredInterfaces(): Observable<MonitoredNetworkInterface[]> {
    return this.http.get<MonitoredNetworkInterface[]>(
      '/api/kestro/configuration/network/interfaces'
    );
  }

  addMonitoredInterface(payload: {
    interface: string;
    name: string;
    type: string;
  }): Observable<MonitoredNetworkInterface[]> {
    return this.http.post<MonitoredNetworkInterface[]>(
      '/api/kestro/configuration/network/interfaces',
      payload
    );
  }

  renameMonitoredInterface(id: string, name: string): Observable<MonitoredNetworkInterface[]> {
    return this.http.put<MonitoredNetworkInterface[]>(
      `/api/kestro/configuration/network/interfaces/${encodeURIComponent(id)}`,
      { name }
    );
  }

  removeMonitoredInterface(id: string): Observable<MonitoredNetworkInterface[]> {
    return this.http.delete<MonitoredNetworkInterface[]>(
      `/api/kestro/configuration/network/interfaces/${encodeURIComponent(id)}`
    );
  }

  activateConnection(uuid: string): Observable<{ active: boolean }> {
    return this.http.post<{ active: boolean }>(
      `/api/kestro/network/${encodeURIComponent(uuid)}/activate`,
      {}
    );
  }

  deleteConnection(uuid: string): Observable<void> {
    return this.http.delete<void>(`/api/kestro/network/${encodeURIComponent(uuid)}`);
  }

  createConnection(payload: NetworkConnectionCreatePayload): Observable<NetworkConnection> {
    return this.http.post<NetworkConnection>('/api/kestro/network', payload);
  }

  updateConnection(
    uuid: string,
    payload: NetworkConnectionUpdatePayload
  ): Observable<NetworkConnection> {
    return this.http.put<NetworkConnection>(
      `/api/kestro/network/${encodeURIComponent(uuid)}`,
      payload
    );
  }

  getSession(): Observable<void> {
    return this.http.get<void>('/api/kestro/network/session');
  }

  login(username: string, password: string): Observable<void> {
    return this.http.post<void>(
      '/api/kestro/network/auth',
      {},
      { headers: this.basicAuthHeaders(username, password) }
    );
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/kestro/network/logout', {});
  }

  private basicAuthHeaders(username: string, password: string): HttpHeaders {
    const encodedCredentials = new TextEncoder()
      .encode(`${username}:${password}`);
    const binaryCredentials = Array.from(
      encodedCredentials,
      (byte) => String.fromCharCode(byte)
    ).join('');
    const credentials = btoa(binaryCredentials);
    return new HttpHeaders({ Authorization: `Basic ${credentials}` });
  }
}
