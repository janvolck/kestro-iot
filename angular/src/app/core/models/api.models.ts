import { PeripheralPinoutChannel } from '../../peripheral-pinout-dialog.component';

export interface ApplicationStatus {
  version: string;
  status: string;
  build_number?: number | null;
  device_model?: string | null;
  dashboard_refresh_interval_seconds?: number | null;
}

export interface PeripheralSummary {
  gpio: string[];
  sensors: string[];
  displays: string[];
  hardware_permission_errors?: string[];
}

export interface PeripheralDeviceSummary {
  id: string;
  type: string;
  settings: Record<string, string | number>;
  pins?: PeripheralPinoutChannel[];
}

export interface PeripheralLiveReading {
  label: string;
  value: string;
}

export interface PeripheralDeviceDetail {
  label: string;
  value: string;
}

export interface PeripheralDeviceView extends PeripheralDeviceSummary {
  summaryDetails: PeripheralDeviceDetail[];
  liveReadings: PeripheralLiveReading[];
  resolvedText: string | null;
  statusUnavailable: boolean;
}

export interface PeripheralDetailsSummary {
  gpio: PeripheralDeviceSummary[];
  sensors: PeripheralDeviceSummary[];
  displays: PeripheralDeviceSummary[];
}

export interface GpioPin {
  pin: string;
  value: unknown;
}

export interface GpioStatus {
  inputs: GpioPin[];
  outputs: GpioPin[];
  pulses: GpioPin[];
}

export interface PeripheralModule {
  id: 'gpio' | 'sensors' | 'displays';
  name: string;
  description: string;
  devices: string[];
  deviceDetails: PeripheralDeviceView[];
}

export interface Reading {
  name: string;
  value: string;
}

export interface NetworkConnection {
  path: string;
  active: boolean;
  id: string;
  uuid: string;
  type: string;
  interface_name: string;
  autoconnect: boolean;
  ipv4_method: string;
  ssid: string;
  ipv4_address: string;
  ipv4_prefix: string;
  ipv4_gateway: string;
  shared_dhcp_range_start: string;
  shared_dhcp_range_end: string;
}

export type NetworkCreationType = 'wifi' | 'ethernet';

export interface NetworkConnectionStatus {
  id: string;
  uuid: string;
  type: string;
  interface_name: string;
  active: boolean;
  ip_addresses: string[];
  monitor_name?: string | null;
}

export interface MonitoredNetworkInterface {
  id: string;
  interface: string;
  name: string;
}

export interface ApplicationLogEntry {
  timestamp: string;
  level: string;
  category: string;
  logger: string;
  message: string;
}

export interface NetworkConnectionCreatePayload {
  type: NetworkCreationType;
  id: string;
  interface_name: string;
  autoconnect: boolean;
  ssid: string;
  password: string;
  ipv4_method: string;
  ipv4_address: string;
  ipv4_prefix: string;
  ipv4_gateway: string;
  shared_dhcp_range_start: string;
  shared_dhcp_range_end: string;
}

export interface NetworkConnectionUpdatePayload {
  id: string;
  interface_name: string;
  autoconnect: boolean;
  ipv4_method: string;
  ipv4_address: string;
  ipv4_prefix: string;
  ipv4_gateway: string;
  shared_dhcp_range_start: string;
  shared_dhcp_range_end: string;
  ssid?: string;
  password?: string;
}
