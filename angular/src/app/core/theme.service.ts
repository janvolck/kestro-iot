import { Injectable, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly preference = signal<ThemePreference>('system');
  readonly brandLogoUrl = signal('assets/logo/kestro-logo-light-theme.svg');

  private systemThemeQuery: MediaQueryList | null = null;

  private readonly onSystemThemeChange = (): void => {
    if (this.preference() === 'system') {
      this.apply();
    }
  };

  init(): void {
    const storedTheme = window.localStorage.getItem('kestro-theme');
    if (storedTheme === 'system' || storedTheme === 'light' || storedTheme === 'dark') {
      this.preference.set(storedTheme);
    }
    this.systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemThemeQuery.addEventListener('change', this.onSystemThemeChange);
    this.apply();
  }

  setPreference(preference: ThemePreference): void {
    this.preference.set(preference);
    window.localStorage.setItem('kestro-theme', preference);
    this.apply();
  }

  destroy(): void {
    this.systemThemeQuery?.removeEventListener('change', this.onSystemThemeChange);
  }

  private apply(): void {
    const isDark = this.preference() === 'dark' ||
      (this.preference() === 'system' && this.systemThemeQuery?.matches === true);
    const theme = isDark ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    this.brandLogoUrl.set(`assets/logo/kestro-logo-${theme}-theme.svg`);

    const favicon = document.querySelector<HTMLLinkElement>('#app-favicon');
    if (favicon) {
      favicon.href = `assets/logo/kestro-favicon-${theme}-theme.svg`;
    }
  }
}
