import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DashboardEventsService } from '../../core/dashboard-events.service';
import { ThemeService } from '../../core/theme.service';

@Component({
  selector: 'app-dashboard-footer',
  standalone: true,
  imports: [DatePipe, FormsModule],
  templateUrl: './dashboard-footer.component.html',
  styleUrl: './dashboard-footer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardFooterComponent {
  readonly theme = inject(ThemeService);
  readonly events = inject(DashboardEventsService);

  readonly live = computed(() => this.events.connected() || this.events.lastEventAt() !== null);
}
