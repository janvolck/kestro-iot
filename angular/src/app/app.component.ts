import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  OnDestroy,
  computed,
  inject,
  signal
} from '@angular/core';
import { TopbarComponent } from './features/topbar/topbar.component';
import { LoginDialogComponent } from './features/login-dialog/login-dialog.component';
import { HostPinoutDialogComponent, pinoutProfileForModel } from './features/host-pinout-dialog/host-pinout-dialog.component';
import { OverviewComponent } from './features/overview/overview.component';
import { LogsSectionComponent } from './features/logs/logs-section.component';
import { PeripheralsSectionComponent } from './features/peripherals/peripherals-section.component';
import { NetworkSectionComponent } from './features/network/network-section.component';
import { DashboardFooterComponent } from './features/dashboard-footer/dashboard-footer.component';
import { PeripheralPinoutDialogComponent } from './peripheral-pinout-dialog.component';
import { PinoutDialogService } from './core/pinout-dialog.service';
import { SystemStatusService } from './core/system-status.service';
import { ThemeService } from './core/theme.service';
import { AuthSessionService } from './core/auth-session.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    TopbarComponent,
    LoginDialogComponent,
    HostPinoutDialogComponent,
    PeripheralPinoutDialogComponent,
    OverviewComponent,
    LogsSectionComponent,
    PeripheralsSectionComponent,
    NetworkSectionComponent,
    DashboardFooterComponent
  ],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit, OnDestroy {
  readonly pinouts = inject(PinoutDialogService);
  readonly status = inject(SystemStatusService);
  private readonly theme = inject(ThemeService);
  private readonly auth = inject(AuthSessionService);

  readonly logsVisible = signal(false);

  readonly activePinoutProfile = computed(() =>
    pinoutProfileForModel(this.status.deviceModel())
  );

  ngOnInit(): void {
    this.theme.init();
    this.status.start();
    this.auth.restore();
  }

  ngOnDestroy(): void {
    this.theme.destroy();
    this.status.stop();
  }
}
