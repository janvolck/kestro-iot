import { Injectable, signal } from '@angular/core';
import {
  PeripheralPinoutChannel
} from '../peripheral-pinout-dialog.component';

export interface PeripheralPinoutTarget {
  settings: Record<string, string | number>;
  pins?: PeripheralPinoutChannel[];
}

@Injectable({ providedIn: 'root' })
export class PinoutDialogService {
  readonly hostVisible = signal(false);
  readonly peripheralType = signal<string | null>(null);
  readonly peripheralDevice = signal<PeripheralPinoutTarget | null>(null);

  openHost(): void {
    this.hostVisible.set(true);
  }

  closeHost(): void {
    this.hostVisible.set(false);
  }

  openPeripheral(type: string, device: PeripheralPinoutTarget | null = null): void {
    this.peripheralType.set(type);
    this.peripheralDevice.set(device);
  }

  closePeripheral(): void {
    this.peripheralType.set(null);
    this.peripheralDevice.set(null);
  }

  openHostFromPeripheral(): void {
    this.closePeripheral();
    this.openHost();
  }
}
