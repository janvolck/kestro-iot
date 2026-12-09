import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PinoutDialogService } from '../../core/pinout-dialog.service';
import { SystemStatusService } from '../../core/system-status.service';

@Component({
  selector: 'app-overview',
  standalone: true,
  templateUrl: './overview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OverviewComponent {
  readonly status = inject(SystemStatusService);
  private readonly pinouts = inject(PinoutDialogService);

  openHostPinout(): void {
    this.pinouts.openHost();
  }
}
