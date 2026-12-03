import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { Location } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { bootstrapApplication } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router, RouterLink, RouterOutlet } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { MultiPhotoStudio } from './app/customer/multi-photo-studio';
import { SessionPage } from './app/customer/session';
import { Welcome } from './app/customer/welcome';
import { I18n, languages } from './app/shared/i18n';
import { DeveloperState, TestModeBadge } from './app/shared/developer-state';
import { KioskState } from './app/shared/kiosk-state';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, TestModeBadge],
  template: `
    <app-test-mode-badge [enabled]="developer.status().enabled" [source]="developer.source()" />
    @if (kiosk.status()?.locked === false) {
      <aside class="kiosk-maintenance" role="status">
        <strong>{{ i18n.text('kiosk.unlocked') }}</strong>
        <a routerLink="/admin">{{ i18n.text('common.admin') }}</a>
        <button type="button" class="primary" (click)="returnToCustomer()">{{ i18n.text('kiosk.lock') }}</button>
        @if (lockFailed) { <span role="alert">{{ i18n.text('kiosk.lockFailed') }}</span> }
      </aside>
    }
    <header class="site-header">
      <a class="brand" routerLink="/">
        <span class="brand-mark" aria-hidden="true"></span>{{ i18n.text('common.brandHeading') }}
      </a>
      <div class="site-tools">
        <div class="language-switch" role="group" [attr.aria-label]="i18n.text('common.language')">
          @for (language of languages; track language.code) {
            <button type="button" [attr.lang]="language.code" [attr.aria-pressed]="i18n.locale() === language.code"
                    (click)="i18n.select(language.code)">{{ language.name }}</button>
          }
        </div>
        <a class="quiet-link" routerLink="/admin">{{ i18n.text('common.admin') }}</a>
      </div>
    </header>
    <main id="content" class="shell"><router-outlet /></main>
  `,
})
class App {
  protected readonly i18n = inject(I18n);
  protected readonly languages = languages;
  protected readonly developer = inject(DeveloperState);
  protected readonly kiosk = inject(KioskState);
  protected lockFailed = false;

  protected async returnToCustomer(): Promise<void> {
    this.lockFailed = false;
    try { await this.kiosk.lock(); } catch { this.lockFailed = true; }
  }

  constructor() {
    this.kiosk.start();
    void this.developer.refresh();
    const developerTimer = setInterval(() => void this.developer.refresh(), 5000);
    inject(DestroyRef).onDestroy(() => clearInterval(developerTimer));
    this.useRouteLanguage(inject(Location).path());
    inject(Router).events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(event => this.useRouteLanguage(event.urlAfterRedirects));
  }

  private useRouteLanguage(url: string): void {
    this.i18n.enter(url.split(/[?#]/, 1)[0].replace(/\/$/, '') === '/admin' ? 'admin' : 'kiosk');
  }
}

bootstrapApplication(App, {
  providers: [
    provideTranslateService(),
    provideRouter([
      { path: '', component: Welcome },
      { path: 'multi-photo-studio', component: MultiPhotoStudio },
      { path: 'session', component: SessionPage },
      { path: 'admin', loadComponent: () => import('./app/admin/admin').then(module => module.Admin) },
      { path: '**', redirectTo: '' },
    ]),
    provideHttpClient(withInterceptors([
      (request, next) => next(request.url.startsWith('/api/') && request.method !== 'GET'
        ? request.clone({ setHeaders: { 'X-Booth-Request': '1' } }) : request),
    ])),
  ],
}).catch(error => console.error(error));
