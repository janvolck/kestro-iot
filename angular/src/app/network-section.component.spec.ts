import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

import { NetworkSectionComponent } from './features/network/network-section.component';
import { AuthSessionService } from './core/auth-session.service';
import { MonitoredNetworkInterface, NetworkConnection, NetworkConnectionStatus } from './core/models/api.models';

describe('NetworkSectionComponent', () => {
  let httpMock: HttpTestingController;
  let auth: AuthSessionService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NetworkSectionComponent],
      providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthSessionService);
  });

  afterEach(() => {
    httpMock.verify();
  });

  function create(): NetworkSectionComponent {
    return TestBed.createComponent(NetworkSectionComponent).componentInstance;
  }

  const wifiConnection: NetworkConnection = {
    path: '/org/freedesktop/NetworkManager/Settings/2',
    active: false,
    id: 'Home Wi-Fi',
    uuid: 'home-uuid',
    type: '802-11-wireless',
    interface_name: 'wlan0',
    autoconnect: true,
    ssid: 'Home',
    ipv4_method: 'auto',
    ipv4_address: '',
    ipv4_prefix: '',
    ipv4_gateway: '',
    shared_dhcp_range_start: '',
    shared_dhcp_range_end: ''
  };

  it('adds, renames, and removes monitored network interfaces', () => {
    const component = create();
    auth.authorized.set(true);
    component.networkStatusConnections.set([{
      id: 'Wired',
      uuid: 'wired-uuid',
      type: '802-3-ethernet',
      interface_name: 'end0',
      active: true,
      ip_addresses: []
    }]);
    component.networkMonitorInterfaceToAdd.set('end0');

    component.addMonitoredNetworkInterface();
    const addRequest = httpMock.expectOne('/api/kestro/configuration/network/interfaces');
    expect(addRequest.request.method).toBe('POST');
    expect(addRequest.request.body).toEqual({
      interface: 'end0',
      name: 'end0',
      type: '802-3-ethernet'
    });
    addRequest.flush([{
      id: 'odroidc4.network.ethernet',
      interface: 'end0',
      name: 'end0'
    } as MonitoredNetworkInterface]);
    expect(component.networkStatusConnections()[0].monitor_name).toBe('end0');

    const monitor = component.monitoredNetworkInterfaces()[0];
    monitor.name = 'lan';
    component.saveMonitoredNetworkInterface(monitor);
    const renameRequest = httpMock.expectOne(
      '/api/kestro/configuration/network/interfaces/odroidc4.network.ethernet'
    );
    expect(renameRequest.request.method).toBe('PUT');
    expect(renameRequest.request.body).toEqual({ name: 'lan' });
    renameRequest.flush([{
      id: monitor.id,
      interface: 'end0',
      name: 'lan'
    }]);
    expect(component.networkStatusConnections()[0].monitor_name).toBe('lan');

    component.removeMonitoredNetworkInterface(monitor);
    const removeRequest = httpMock.expectOne(
      '/api/kestro/configuration/network/interfaces/odroidc4.network.ethernet'
    );
    expect(removeRequest.request.method).toBe('DELETE');
    removeRequest.flush([]);
    expect(component.networkStatusConnections()[0].monitor_name).toBeNull();
  });

  it('marks monitored interfaces in the network connections overview', () => {
    const fixture = TestBed.createComponent(NetworkSectionComponent);
    const component = fixture.componentInstance;
    component.networkStatusConnections.set([{
      id: 'Wired',
      uuid: 'wired-uuid',
      type: '802-3-ethernet',
      interface_name: 'end0',
      active: true,
      ip_addresses: [],
      monitor_name: 'lan'
    }]);
    fixture.detectChanges();

    const label = (fixture.nativeElement as HTMLElement)
      .querySelector('.network-interface-label.monitored');
    expect(label?.textContent).toContain('end0');
    expect(label?.textContent).toContain('Monitored: lan');
    fixture.destroy();
  });

  it('expands and collapses an admin connection row when selected repeatedly', () => {
    const component = create();
    auth.authorized.set(true);
    component.networkConnections.set([wifiConnection]);

    component.selectNetworkConnectionByUuid('home-uuid');
    expect(component.selectedNetworkConnection()?.uuid).toBe('home-uuid');

    component.selectNetworkConnectionByUuid('home-uuid');
    expect(component.selectedNetworkConnection()).toBeNull();
  });

  it('marks loopback connections read-only and does not open their editor', () => {
    const component = create();
    auth.authorized.set(true);
    component.networkStatusConnections.set([{
      id: 'Loopback',
      uuid: 'loopback-uuid',
      type: 'loopback',
      interface_name: 'lo',
      active: false,
      ip_addresses: []
    }]);
    component.networkConnections.set([{
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Loopback',
      uuid: 'loopback-uuid',
      type: 'loopback',
      interface_name: 'lo',
      autoconnect: false,
      ssid: '',
      ipv4_method: 'disabled',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    }]);

    component.selectNetworkConnectionByUuid('loopback-uuid');

    expect(component.isNetworkConnectionReadOnly(
      component.networkStatusConnections()[0]
    )).toBe(true);
    expect(component.selectedNetworkConnection()).toBeNull();
  });

  it('creates Wi-Fi connections with credentials and clears the password on success', () => {
    const component = create();
    auth.authorized.set(true);
    component.networkExpanded.set(false);
    component.startNetworkConnectionCreation();
    expect(component.networkExpanded()).toBe(true);
    component.patchSelected('id', 'Home Wi-Fi');
    component.networkNewSsid.set('Home');
    component.networkNewPassword.set('secure-password');

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      type: 'wifi',
      id: 'Home Wi-Fi',
      interface_name: '',
      autoconnect: true,
      ssid: 'Home',
      password: 'secure-password',
      ipv4_method: 'auto',
      ipv4_address: '',
      ipv4_prefix: '',
      ipv4_gateway: '',
      shared_dhcp_range_start: '',
      shared_dhcp_range_end: ''
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'new-uuid',
      type: '802-11-wireless',
      interface_name: '',
      autoconnect: true,
      ipv4_method: 'auto'
    });

    expect(component.networkCreating()).toBe(false);
    expect(component.networkNewPassword()).toBe('');
    expect(component.selectedNetworkConnection()?.uuid).toBe('new-uuid');
    expect(component.networkSaveMessage()).toBe('Connection created');
  });

  it('creates shared connections with a custom IPv4 address and DHCP range', () => {
    const component = create();
    auth.authorized.set(true);
    component.startNetworkConnectionCreation();
    component.setNetworkCreationType('ethernet');
    component.setNetworkIpv4Method('shared');
    component.patchSelected('ipv4_address', '192.0.2.1');
    component.patchSelected('ipv4_prefix', '24');
    component.patchSelected('shared_dhcp_range_start', '192.0.2.100');
    component.patchSelected('shared_dhcp_range_end', '192.0.2.200');

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network');
    expect(request.request.body).toEqual({
      type: 'ethernet',
      id: '',
      interface_name: '',
      autoconnect: true,
      ssid: '',
      password: '',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Shared connection',
      uuid: 'shared-uuid',
      type: '802-3-ethernet',
      interface_name: '',
      autoconnect: true,
      ipv4_method: 'shared'
    });

    expect(component.networkSaveMessage()).toBe('Connection created');
  });

  it('saves editable Wi-Fi and IPv4 fields for an existing connection', () => {
    const component = create();
    auth.authorized.set(true);
    component.selectNetworkConnection({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'home-uuid',
      type: '802-11-wireless',
      interface_name: 'wlan0',
      autoconnect: true,
      ssid: 'Old SSID',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });
    component.patchSelected('ssid', 'New SSID');
    component.networkNewPassword.set('new-password');

    component.saveNetworkConnection();

    const request = httpMock.expectOne('/api/kestro/network/home-uuid');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      id: 'Home Wi-Fi',
      interface_name: 'wlan0',
      autoconnect: true,
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200',
      ssid: 'New SSID',
      password: 'new-password'
    });
    request.flush({
      path: '/org/freedesktop/NetworkManager/Settings/2',
      active: false,
      id: 'Home Wi-Fi',
      uuid: 'home-uuid',
      type: '802-11-wireless',
      interface_name: 'wlan0',
      autoconnect: true,
      ssid: 'New SSID',
      ipv4_method: 'shared',
      ipv4_address: '192.0.2.1',
      ipv4_prefix: '24',
      ipv4_gateway: '',
      shared_dhcp_range_start: '192.0.2.100',
      shared_dhcp_range_end: '192.0.2.200'
    });

    expect(component.networkNewPassword()).toBe('');
    expect(component.networkSaveMessage()).toBe('Connection saved');
  });

  it('lets user mode request activation of an available saved connection', () => {
    const component = create();
    const connection: NetworkConnectionStatus = {
      id: 'Home WiFi',
      uuid: 'home-uuid',
      type: 'wifi',
      interface_name: 'wlan0',
      active: false,
      ip_addresses: []
    };

    component.activateNetworkConnection(connection);

    const request = httpMock.expectOne('/api/kestro/network/home-uuid/activate');
    expect(request.request.method).toBe('POST');
    request.flush({ active: true });

    expect(component.networkActivationMessage()).toBe('Activation requested');
    expect(component.networkActivationError()).toBe(false);
    expect(component.networkActivatingUuid()).toBeNull();
  });

  it('shows server creation errors and re-enables the create action', () => {
    const component = create();
    auth.authorized.set(true);
    component.startNetworkConnectionCreation();
    component.networkNewSsid.set('Home');
    component.networkNewPassword.set('secure-password');

    component.saveNetworkConnection();
    httpMock.expectOne('/api/kestro/network').flush(
      { error: 'Could not create connection: NetworkManager permission denied' },
      { status: 503, statusText: 'Service Unavailable' }
    );

    expect(component.networkSaving()).toBe(false);
    expect(component.networkSaveMessage())
      .toContain('NetworkManager permission denied');
  });
});
