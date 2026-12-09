import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, forkJoin, of, timer } from 'rxjs';
import { catchError, finalize, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  MonitoredNetworkInterface,
  NetworkConnection,
  NetworkConnectionStatus,
  NetworkCreationType
} from '../../core/models/api.models';
import {
  AuthSessionService,
  networkRequestError
} from '../../core/auth-session.service';
import { NetworkApiService } from '../../core/api/network-api.service';
import { DashboardRefreshService } from '../../core/dashboard-refresh.service';

type NetworkIpv4Method = 'auto' | 'manual' | 'link-local' | 'disabled' | 'shared';

const EMPTY_CONNECTION: NetworkConnection = {
  path: '',
  active: false,
  id: '',
  uuid: '',
  type: '802-11-wireless',
  interface_name: '',
  autoconnect: true,
  ipv4_method: 'auto',
  ssid: '',
  ipv4_address: '',
  ipv4_prefix: '',
  ipv4_gateway: '',
  shared_dhcp_range_start: '',
  shared_dhcp_range_end: ''
};

@Component({
  selector: 'app-network-section',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './network-section.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NetworkSectionComponent {
  readonly authorized = inject(AuthSessionService).authorized;
  private readonly auth = inject(AuthSessionService);
  private readonly networkApi = inject(NetworkApiService);
  private readonly refresh = inject(DashboardRefreshService);
  private readonly destroyRef = inject(DestroyRef);

  readonly networkError = signal(false);
  readonly networkConfigError = signal(false);
  readonly lastChecked = signal<Date | null>(null);
  readonly networkStatusConnections = signal<NetworkConnectionStatus[]>([]);
  readonly networkConnections = signal<NetworkConnection[]>([]);
  readonly monitoredNetworkInterfaces = signal<MonitoredNetworkInterface[]>([]);
  readonly networkMonitorInterfaceToAdd = signal('');
  readonly networkMonitorLoading = signal(false);
  readonly networkMonitorSaving = signal(false);
  readonly networkMonitorMessage = signal('');
  readonly networkMonitorError = signal(false);
  readonly selectedNetworkConnection = signal<NetworkConnection | null>(null);
  readonly networkExpanded = signal(true);
  readonly networkCreating = signal(false);
  readonly networkNewType = signal<NetworkCreationType>('wifi');
  readonly networkNewSsid = signal('');
  readonly networkNewPassword = signal('');
  readonly networkSaving = signal(false);
  readonly networkSaveMessage = signal('');
  readonly networkDeleting = signal(false);
  readonly networkDeleteMessage = signal('');
  readonly networkActivatingUuid = signal<string | null>(null);
  readonly networkActivationConnectionUuid = signal('');
  readonly networkActivationMessage = signal('');
  readonly networkActivationError = signal(false);

  readonly availableNetworkMonitorConnections = computed<NetworkConnectionStatus[]>(() => {
    const monitoredInterfaces = new Set(
      this.monitoredNetworkInterfaces().map((item) => item.interface)
    );
    const availableInterfaces = new Set<string>();

    return this.networkStatusConnections().filter((connection) => {
      const interfaceName = connection.interface_name;
      if (
        !interfaceName
        || this.isNetworkConnectionReadOnly(connection)
        || monitoredInterfaces.has(interfaceName)
        || !!connection.monitor_name
        || availableInterfaces.has(interfaceName)
        || !this.networkMonitorTypeLabel(connection.type)
      ) {
        return false;
      }

      availableInterfaces.add(interfaceName);
      return true;
    });
  });

  constructor() {
    this.auth.sessionEstablished$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshNetworkConnections());

    effect(() => {
      if (!this.authorized()) {
        this.clearState();
      }
    });

    this.refresh.interval$
      .pipe(
        switchMap((seconds) => timer(0, seconds * 1_000).pipe(
          switchMap(() => forkJoin({
            networkStatus: this.networkApi.getStatus().pipe(catchError(() => of(null))),
            network: this.authorized()
              ? this.networkApi.getConnections()
                .pipe(catchError((error: HttpErrorResponse) => {
                  if (error.status === 401) {
                    this.auth.expire();
                  }
                  return of(null);
                }))
              : of(null)
          }))
        )),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ networkStatus, network }) => {
        this.lastChecked.set(new Date());
        this.networkError.set(networkStatus === null);
        if (networkStatus !== null) {
          this.networkStatusConnections.update((current) =>
            this.preserveNetworkConnectionOrder(current, networkStatus)
          );
        }
        this.networkConfigError.set(this.authorized() && network === null);
        if (this.authorized() && network !== null) {
          this.updateNetworkConnections(network);
        }
      });
  }

  patchSelected<K extends keyof NetworkConnection>(
    key: K,
    value: NetworkConnection[K]
  ): void {
    const current = this.selectedNetworkConnection();
    if (!current) {
      return;
    }
    this.selectedNetworkConnection.set({ ...current, [key]: value });
  }

  selectNetworkConnection(connection: NetworkConnection): void {
    this.networkCreating.set(false);
    this.networkNewSsid.set('');
    this.networkNewPassword.set('');
    this.selectedNetworkConnection.set({ ...connection });
    this.networkSaveMessage.set('');
    this.networkDeleteMessage.set('');
  }

  startNetworkConnectionCreation(): void {
    if (!this.authorized() || this.networkSaving()) {
      return;
    }

    this.networkExpanded.set(true);
    this.networkCreating.set(true);
    this.networkNewType.set('wifi');
    this.networkNewSsid.set('');
    this.networkNewPassword.set('');
    this.selectedNetworkConnection.set({ ...EMPTY_CONNECTION });
    this.networkSaveMessage.set('');
    this.networkDeleteMessage.set('');
  }

  setNetworkCreationType(type: NetworkCreationType): void {
    this.networkNewType.set(type);
    this.networkNewSsid.set('');
    this.networkNewPassword.set('');
    const current = this.selectedNetworkConnection();
    if (current) {
      this.selectedNetworkConnection.set({
        ...current,
        type: type === 'wifi' ? '802-11-wireless' : '802-3-ethernet'
      });
    }
  }

  setNetworkIpv4Method(method: NetworkIpv4Method): void {
    const current = this.selectedNetworkConnection();
    if (!current) {
      return;
    }

    const updated: NetworkConnection = { ...current, ipv4_method: method };
    if (method !== 'manual' && method !== 'shared') {
      updated.ipv4_address = '';
      updated.ipv4_prefix = '';
      updated.ipv4_gateway = '';
    }
    if (method !== 'shared') {
      updated.shared_dhcp_range_start = '';
      updated.shared_dhcp_range_end = '';
    }
    this.selectedNetworkConnection.set(updated);
  }

  cancelNetworkConnectionCreation(): void {
    if (this.networkSaving()) {
      return;
    }

    this.networkCreating.set(false);
    this.networkNewSsid.set('');
    this.networkNewPassword.set('');
    this.selectedNetworkConnection.set(null);
    this.networkSaveMessage.set('');
    this.networkDeleteMessage.set('');
  }

  selectNetworkConnectionByUuid(uuid: string): void {
    if (!this.authorized()) {
      return;
    }

    const statusConnection = this.networkStatusConnections().find(
      (connection) => connection.uuid === uuid
    );
    const connection = this.networkConnections().find((item) => item.uuid === uuid);
    if (
      (statusConnection && this.isNetworkConnectionReadOnly(statusConnection))
      || (connection && this.isNetworkConnectionReadOnly(connection))
    ) {
      this.networkCreating.set(false);
      this.networkNewSsid.set('');
      this.networkNewPassword.set('');
      this.selectedNetworkConnection.set(null);
      return;
    }

    if (!this.networkCreating() && this.selectedNetworkConnection()?.uuid === uuid) {
      this.selectedNetworkConnection.set(null);
      this.networkNewPassword.set('');
      this.networkSaveMessage.set('');
      this.networkDeleteMessage.set('');
      return;
    }

    if (connection) {
      this.selectNetworkConnection(connection);
    }
  }

  isNetworkConnectionReadOnly(
    connection: Pick<NetworkConnection, 'id' | 'interface_name'>
  ): boolean {
    return connection.id === 'lo' || connection.interface_name === 'lo';
  }

  networkMonitorTypeLabel(type: string): string {
    if (type === '802-3-ethernet' || type === 'ethernet') {
      return 'Ethernet';
    }
    if (type === '802-11-wireless' || type === 'wireless') {
      return 'Wireless';
    }
    return '';
  }

  addMonitoredNetworkInterface(): void {
    if (!this.authorized() || this.networkMonitorSaving()) {
      return;
    }

    const connection = this.availableNetworkMonitorConnections().find(
      (item) => item.interface_name === this.networkMonitorInterfaceToAdd()
    );
    if (!connection) {
      this.networkMonitorError.set(true);
      this.networkMonitorMessage.set('Select an available network interface.');
      return;
    }

    this.saveNetworkMonitorRequest(
      this.networkApi.addMonitoredInterface({
        interface: connection.interface_name,
        name: connection.interface_name,
        type: connection.type
      }),
      'Network interface added to monitoring'
    );
  }

  saveMonitoredNetworkInterface(monitor: MonitoredNetworkInterface): void {
    if (!this.authorized() || this.networkMonitorSaving()) {
      return;
    }

    const name = monitor.name.trim();
    if (!name) {
      this.networkMonitorError.set(true);
      this.networkMonitorMessage.set('A display name is required.');
      return;
    }

    monitor.name = name;
    this.saveNetworkMonitorRequest(
      this.networkApi.renameMonitoredInterface(monitor.id, name),
      'Monitor name saved'
    );
  }

  removeMonitoredNetworkInterface(monitor: MonitoredNetworkInterface): void {
    this.saveNetworkMonitorRequest(
      this.networkApi.removeMonitoredInterface(monitor.id),
      'Network interface removed from monitoring'
    );
  }

  activateNetworkConnection(connection: NetworkConnectionStatus): void {
    if (connection.active || this.networkActivatingUuid() !== null) {
      return;
    }

    this.networkActivatingUuid.set(connection.uuid);
    this.networkActivationConnectionUuid.set(connection.uuid);
    this.networkActivationMessage.set('');
    this.networkActivationError.set(false);
    this.networkApi.activateConnection(connection.uuid)
      .pipe(finalize(() => this.networkActivatingUuid.set(null)))
      .subscribe({
        next: () => {
          this.networkActivationMessage.set('Activation requested');
        },
        error: (error: HttpErrorResponse) => {
          this.networkActivationError.set(true);
          this.networkActivationMessage.set(
            `Could not activate connection: ${networkRequestError(error)}`
          );
        }
      });
  }

  deleteNetworkConnection(): void {
    const connection = this.selectedNetworkConnection();
    if (
      !this.authorized()
      || this.networkCreating()
      || !connection
      || this.isNetworkConnectionReadOnly(connection)
      || this.networkDeleting()
    ) {
      return;
    }

    if (!window.confirm(`Delete network connection "${connection.id || connection.uuid}"?`)) {
      return;
    }

    this.networkDeleting.set(true);
    this.networkDeleteMessage.set('');
    this.networkApi.deleteConnection(connection.uuid)
      .pipe(finalize(() => this.networkDeleting.set(false)))
      .subscribe({
        next: () => {
          this.networkConnections.update((items) =>
            items.filter((item) => item.uuid !== connection.uuid)
          );
          this.networkStatusConnections.update((items) =>
            items.filter((item) => item.uuid !== connection.uuid)
          );
          this.selectedNetworkConnection.set(null);
          this.networkDeleteMessage.set('Connection deleted');
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.auth.expire();
            return;
          }
          this.networkDeleteMessage.set(
            `Could not delete connection: ${networkRequestError(error)}`
          );
        }
      });
  }

  saveNetworkConnection(): void {
    const connection = this.selectedNetworkConnection();
    if (
      !this.authorized()
      || !connection
      || this.isNetworkConnectionReadOnly(connection)
      || this.networkSaving()
    ) {
      return;
    }

    const creating = this.networkCreating();
    const connectionType = this.networkNewType();
    this.networkSaving.set(true);
    this.networkSaveMessage.set('');
    const request = creating
      ? this.networkApi.createConnection({
        type: connectionType,
        id: connection.id,
        interface_name: connection.interface_name,
        autoconnect: connection.autoconnect,
        ssid: connectionType === 'wifi' ? this.networkNewSsid() : '',
        password: connectionType === 'wifi' ? this.networkNewPassword() : '',
        ipv4_method: connection.ipv4_method,
        ipv4_address: connection.ipv4_address,
        ipv4_prefix: connection.ipv4_prefix,
        ipv4_gateway: connection.ipv4_gateway,
        shared_dhcp_range_start: connection.shared_dhcp_range_start,
        shared_dhcp_range_end: connection.shared_dhcp_range_end
      })
      : this.networkApi.updateConnection(connection.uuid, {
        id: connection.id,
        interface_name: connection.interface_name,
        autoconnect: connection.autoconnect,
        ipv4_method: connection.ipv4_method,
        ipv4_address: connection.ipv4_address,
        ipv4_prefix: connection.ipv4_prefix,
        ipv4_gateway: connection.ipv4_gateway,
        shared_dhcp_range_start: connection.shared_dhcp_range_start,
        shared_dhcp_range_end: connection.shared_dhcp_range_end,
        ...(connection.type === '802-11-wireless'
          ? { ssid: connection.ssid, password: this.networkNewPassword() }
          : {})
      });
    request.pipe(finalize(() => this.networkSaving.set(false))).subscribe({
      next: (updated) => {
        if (creating) {
          this.networkCreating.set(false);
          this.networkNewSsid.set('');
          this.networkNewPassword.set('');
          this.networkConnections.update((items) => [
            ...items.filter((item) => item.uuid !== updated.uuid),
            { ...updated, active: false }
          ]);
          this.networkStatusConnections.update((items) => [
            ...items.filter((item) => item.uuid !== updated.uuid),
            {
              id: updated.id,
              uuid: updated.uuid,
              type: updated.type,
              interface_name: updated.interface_name,
              active: false,
              ip_addresses: []
            }
          ]);
          this.selectedNetworkConnection.set({ ...updated, active: false });
          this.networkSaveMessage.set('Connection created');
          return;
        }

        this.selectedNetworkConnection.set({ ...updated, active: connection.active });
        this.networkNewPassword.set('');
        this.networkConnections.update((items) => items.map((item) =>
          item.uuid === updated.uuid ? { ...updated, active: connection.active } : item
        ));
        this.networkStatusConnections.update((items) => items.map((item) =>
          item.uuid === updated.uuid
            ? { ...item, id: updated.id, interface_name: updated.interface_name }
            : item
        ));
        this.networkSaveMessage.set('Connection saved');
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.auth.expire();
          return;
        }
        this.networkSaveMessage.set(
          `Could not save connection: ${networkRequestError(error)}`
        );
      }
    });
  }

  private refreshNetworkConnections(): void {
    this.refreshNetworkMonitors();
    this.networkApi.getConnections()
      .subscribe({
        next: (connections) => {
          if (this.authorized()) {
            this.updateNetworkConnections(connections);
          }
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.auth.expire();
            return;
          }
          this.networkConfigError.set(true);
        }
      });
  }

  private refreshNetworkMonitors(): void {
    this.networkMonitorLoading.set(true);
    this.networkMonitorError.set(false);
    this.networkMonitorMessage.set('');
    this.networkApi.getMonitoredInterfaces()
      .pipe(finalize(() => this.networkMonitorLoading.set(false)))
      .subscribe({
        next: (interfaces) => {
          if (!this.authorized()) {
            return;
          }
          this.monitoredNetworkInterfaces.set(interfaces);
          this.applyMonitoredNetworkInterfaces();
          if (!this.availableNetworkMonitorConnections().some(
            (connection) =>
              connection.interface_name === this.networkMonitorInterfaceToAdd()
          )) {
            this.networkMonitorInterfaceToAdd.set('');
          }
        },
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) {
            this.auth.expire();
            return;
          }
          this.networkMonitorError.set(true);
          this.networkMonitorMessage.set(
            `Could not load monitored interfaces: ${networkRequestError(error)}`
          );
        }
      });
  }

  private saveNetworkMonitorRequest(
    request: Observable<MonitoredNetworkInterface[]>,
    successMessage: string
  ): void {
    if (!this.authorized() || this.networkMonitorSaving()) {
      return;
    }

    this.networkMonitorSaving.set(true);
    this.networkMonitorError.set(false);
    this.networkMonitorMessage.set('');
    request.pipe(finalize(() => this.networkMonitorSaving.set(false))).subscribe({
      next: (interfaces) => {
        if (!this.authorized()) {
          return;
        }
        this.monitoredNetworkInterfaces.set(interfaces);
        this.networkMonitorInterfaceToAdd.set('');
        this.applyMonitoredNetworkInterfaces();
        this.networkMonitorMessage.set(successMessage);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.auth.expire();
          return;
        }
        this.networkMonitorError.set(true);
        this.networkMonitorMessage.set(
          `Could not update monitored interfaces: ${networkRequestError(error)}`
        );
      }
    });
  }

  private applyMonitoredNetworkInterfaces(): void {
    const namesByInterface = new Map(
      this.monitoredNetworkInterfaces().map((item) => [item.interface, item.name])
    );
    this.networkStatusConnections.update((connections) => connections.map((connection) => ({
      ...connection,
      monitor_name: namesByInterface.get(connection.interface_name) ?? null
    })));
  }

  private updateNetworkConnections(connections: NetworkConnection[]): void {
    this.networkConfigError.set(false);
    this.networkConnections.update((current) =>
      this.preserveNetworkConnectionOrder(current, connections)
    );
    const selected = this.selectedNetworkConnection();
    const selectedConnection = selected
      ? connections.find((connection) => connection.uuid === selected.uuid)
      : undefined;
    if (
      !this.networkCreating()
      && selected
      && (!selectedConnection || this.isNetworkConnectionReadOnly(selectedConnection))
    ) {
      this.selectedNetworkConnection.set(null);
    }
  }

  private preserveNetworkConnectionOrder<T extends { uuid: string }>(
    current: T[],
    incoming: T[]
  ): T[] {
    const incomingByUuid = new Map(incoming.map((connection) => [connection.uuid, connection]));
    const existing = current
      .map((connection) => incomingByUuid.get(connection.uuid))
      .filter((connection): connection is T => connection !== undefined);
    const existingUuids = new Set(existing.map((connection) => connection.uuid));
    return [...existing, ...incoming.filter((connection) => !existingUuids.has(connection.uuid))];
  }

  private clearState(): void {
    this.networkConfigError.set(false);
    this.networkConnections.set([]);
    this.selectedNetworkConnection.set(null);
    this.networkCreating.set(false);
    this.networkNewSsid.set('');
    this.networkNewPassword.set('');
    this.networkSaving.set(false);
    this.networkDeleting.set(false);
    this.networkSaveMessage.set('');
    this.networkDeleteMessage.set('');
    this.monitoredNetworkInterfaces.set([]);
    this.networkMonitorInterfaceToAdd.set('');
    this.networkMonitorLoading.set(false);
    this.networkMonitorSaving.set(false);
    this.networkMonitorMessage.set('');
    this.networkMonitorError.set(false);
  }
}
