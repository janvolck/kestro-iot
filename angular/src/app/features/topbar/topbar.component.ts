import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  model,
  signal
} from '@angular/core';
import { AuthSessionService } from '../../core/auth-session.service';
import { SystemStatusService } from '../../core/system-status.service';
import { ThemeService } from '../../core/theme.service';

@Component({
  selector: 'app-topbar',
  standalone: true,
  templateUrl: './topbar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TopbarComponent {
  readonly auth = inject(AuthSessionService);
  readonly status = inject(SystemStatusService);
  readonly theme = inject(ThemeService);

  readonly logsVisible = model(false);
  readonly userMenuOpen = signal(false);

  constructor() {
    effect(() => {
      if (!this.auth.authorized()) {
        this.userMenuOpen.set(false);
      }
    });
  }

  toggleAccountMenu(): void {
    if (!this.auth.authorized()) {
      this.auth.openLoginDialog();
      this.userMenuOpen.set(false);
      return;
    }

    this.userMenuOpen.update((open) => !open);
  }

  toggleLogs(): void {
    this.logsVisible.set(!this.logsVisible());
  }

  restartApplication(): void {
    this.status.restart();
  }

  logout(): void {
    this.auth.logout();
  }
}
