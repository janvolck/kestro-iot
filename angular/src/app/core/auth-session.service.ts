import { Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject } from 'rxjs';
import { NetworkApiService } from './api/network-api.service';

export function networkRequestError(error: HttpErrorResponse): string {
  const body = error.error;
  const message = body !== null
    && typeof body === 'object'
    && 'error' in body
    && typeof body.error === 'string'
    ? body.error
    : '';
  if (error.status === 401) {
    return 'invalid system username/password or the account lacks sudo access';
  }
  if (error.status === 403) {
    return 'request was denied';
  }
  if (error.status === 503) {
    return message || 'NetworkManager operation failed; see Application Logs for details';
  }
  return message || 'request failed; see Application Logs for details';
}

@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  readonly authorized = signal(false);
  readonly loginDialogOpen = signal(false);
  readonly loggingIn = signal(false);
  readonly loginError = signal('');
  readonly username = signal('');
  readonly password = signal('');

  private readonly sessionEstablishedSubject = new Subject<void>();
  readonly sessionEstablished$ = this.sessionEstablishedSubject.asObservable();

  constructor(private readonly networkApi: NetworkApiService) {}

  restore(): void {
    this.networkApi.getSession().subscribe({
      next: () => {
        this.authorized.set(true);
        this.sessionEstablishedSubject.next();
      },
      error: (error: HttpErrorResponse) => {
        if (error.status !== 401) {
          this.loginError.set(
            `Could not verify the existing login session: ${networkRequestError(error)}`
          );
        }
      }
    });
  }

  login(): void {
    if (this.loggingIn()) {
      return;
    }

    this.loginError.set('');
    this.loggingIn.set(true);
    this.networkApi.login(this.username(), this.password()).subscribe({
      next: () => {
        this.loggingIn.set(false);
        this.authorized.set(true);
        this.password.set('');
        this.loginDialogOpen.set(false);
        this.sessionEstablishedSubject.next();
      },
      error: (error: HttpErrorResponse) => {
        this.loggingIn.set(false);
        this.password.set('');
        this.loginError.set(networkRequestError(error));
      }
    });
  }

  logout(): void {
    this.networkApi.logout().subscribe({
      next: () => this.clear(''),
      error: () => this.clear(
        'Could not end the server session. Refresh the page before leaving this device.'
      )
    });
  }

  openLoginDialog(): void {
    this.loginDialogOpen.set(true);
  }

  closeLoginDialog(): void {
    if (this.loggingIn()) {
      return;
    }

    this.loginDialogOpen.set(false);
    this.password.set('');
  }

  expire(): void {
    this.clear('Login session expired. Sign in again.');
    this.loginDialogOpen.set(true);
  }

  private clear(error: string): void {
    this.authorized.set(false);
    this.loginDialogOpen.set(false);
    this.loggingIn.set(false);
    this.username.set('');
    this.password.set('');
    this.loginError.set(error);
  }
}
