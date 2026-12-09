import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DashboardRefreshService } from '../../core/dashboard-refresh.service';
import { ThemeService } from '../../core/theme.service';

@Component({
  selector: 'app-dashboard-footer',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './dashboard-footer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardFooterComponent {
  readonly theme = inject(ThemeService);
  readonly refresh = inject(DashboardRefreshService);
}
