import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, message } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { WelcomeGallery } from './welcome-gallery';

@Component({
  selector: 'app-welcome',
  imports: [RouterLink, WelcomeGallery],
  styleUrl: './welcome.css',
  template: `
    <section class="welcome">
      <div class="welcome-content">
        <div class="welcome-copy">
          <div class="welcome-heading">
            <h1>{{ i18n.text('welcome.headlineStart') }}<br>{{ i18n.text('welcome.headlineEnd') }}</h1>
            <div class="lens-panel" aria-hidden="true"><div class="lens"></div></div>
          </div>
          <p class="intro">{{ i18n.text('welcome.intro') }}</p>
        </div>
        <div class="welcome-choices" role="group" [attr.aria-label]="i18n.text('welcome.choose')">
          <button class="welcome-card" type="button" [attr.aria-label]="i18n.text('common.single')"
            aria-describedby="welcome-single-description" [disabled]="busy()" (click)="startSingle()">
            <img class="welcome-illustration" src="/assets/welcome/single-photo.svg" alt="" aria-hidden="true" width="300" height="190">
            <span class="welcome-card-copy">
              <span class="welcome-card-title">{{ i18n.text('common.single') }}</span>
              <span id="welcome-single-description" class="welcome-card-description">{{ i18n.text('welcome.singleDescription') }}</span>
            </span>
            <span class="welcome-card-start" aria-hidden="true">{{ i18n.text('welcome.startSingle') }}<span>→</span></span>
          </button>
          <a class="welcome-card" routerLink="/multi-photo-studio" [attr.aria-label]="i18n.text('common.multi')"
            aria-describedby="welcome-multi-description">
            <img class="welcome-illustration" src="/assets/welcome/multi-photo.svg" alt="" aria-hidden="true" width="300" height="190">
            <span class="welcome-card-copy">
              <span class="welcome-card-title">{{ i18n.text('common.multi') }}</span>
              <span id="welcome-multi-description" class="welcome-card-description">{{ i18n.text('welcome.multiDescription') }}</span>
            </span>
            <span class="welcome-card-start" aria-hidden="true">{{ i18n.text('welcome.startMulti') }}<span>→</span></span>
          </a>
        </div>
        @if (error(); as errors) { <p class="error welcome-error" role="alert">{{ i18n.notices(errors) }}</p> }
      </div>
      <app-welcome-gallery class="welcome-gallery" />
    </section>
  `,
})
export class Welcome {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal<UiMessage[] | null>(null);

  async startSingle(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.start('single');
      await this.router.navigateByUrl('/session');
    } catch (error) {
      this.error.set(message(error, 'messages.boothUnavailable'));
    } finally {
      this.busy.set(false);
    }
  }
}
