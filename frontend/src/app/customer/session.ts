import { BirthdayDialog } from './birthday-dialog';
import { Component, computed, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, CameraStatus, Composition, message, Photo, Session } from '../shared/api';
import { AIPhotography } from './ai-photography';
import { PhotoPrintAction } from './photo-print';
import { PhoneDownloadAction } from './phone-download';
import { I18n, legacyKey, UiMessage } from '../shared/i18n';
import { DeveloperPhotoSource } from './developer-photo-source';
import { DeveloperState } from '../shared/developer-state';

@Component({
  selector: 'app-session',
  imports: [RouterLink, AIPhotography, PhotoPrintAction, PhoneDownloadAction, DeveloperPhotoSource, BirthdayDialog],
  styles: [`
    .camera-capture-controls { display: contents; }
    .developer-capture { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, .6fr); gap: 32px; align-items: start; }
    .developer-capture > .camera-capture-controls { display: block; }
    @media (max-width: 900px) { .developer-capture { grid-template-columns: 1fr; } }
  `],
  template: `
    <section class="panel session" aria-labelledby="session-title">
      <header class="session-header">
        <h1 id="session-title">{{ i18n.text('session.title') }}</h1>
        @if (active()) {
          <p class="session-mode">{{ isFilmstrip() ? i18n.text('session.multiMode', { title: studioTitle() }) : i18n.text('common.single') }}</p>
        }
      </header>
      @if (loading()) { <p role="status">{{ i18n.text('session.checking') }}</p> }
      @else if (active()) {
        @if (isBirthday()) { <app-birthday-dialog (saved)="saveBirthdayName($event)" /> }
        @if (isBirthday() && !photo()) {
          <button type="button" class="secondary" [disabled]="busy()" (click)="editBirthdayName()">{{ i18n.text('birthday.edit') }}</button>
        }
        @if (photo(); as result) {
          @if (isFilmstrip()) {
            <section class="session-result" aria-labelledby="session-result-title">
              <h2 id="session-result-title">{{ i18n.text('session.result', { title: resultTitle() }) }}</h2>
              @if (fallbackReason(); as reason) {
                <p class="session-result-notice" role="status">{{ i18n.text('session.posesReady', { reason }) }}</p>
              }
              <div class="photo-stage">
                <img [src]="api.photoUrl(result, 'preview', 'filmstrip')"
                     [alt]="fallbackReason() ? i18n.text('session.poseAlt') : i18n.text('session.resultAlt', { title: studioTitle() })">
              </div>
              <div class="actions result-actions" role="group" [attr.aria-label]="i18n.text('session.resultActions')">
                <a class="primary icon-action" [href]="api.photoUrl(result, 'download', 'filmstrip')" download>
                  <span class="action-icon download-icon" aria-hidden="true"></span>
                  <span>{{ i18n.text('session.downloadComposition') }}</span>
                </a>
                <app-phone-download [assetId]="result.id" kind="filmstrip" [label]="resultTitle()" [disabled]="busy()" />
                <app-photo-print [assetId]="result.id" kind="filmstrip" [disabled]="busy()" />
              </div>
            </section>
          } @else {
            <app-ai-photography [photo]="result" [sessionBusy]="busy()" />
          }
        } @else {
          <div class="session-capture" [class.developer-capture]="active()?.is_test && !isFilmstrip()">
            <div class="camera-capture-controls">
            @if (isFilmstrip() && !filmstripComplete()) {
              <div class="session-progress-group" role="status" aria-atomic="true">
                <p class="session-progress">{{ i18n.text('session.progress', { current: shotsTaken() + 1, total: shotsRequired() }) }}</p>
                @if (shotPrompt(); as prompt) { <p class="session-shot-prompt">{{ prompt }}</p> }
              </div>
            }
            @if (filmstripComplete()) {
              <div class="camera-state" role="status">{{ busy() ? i18n.text('session.rendering') : i18n.count('session.allReady', shotsRequired()) }}</div>
              @if (birthdayDraft()) { <div class="photo-stage"><img [src]="birthdayDraft()" [alt]="i18n.text('birthday.review')"></div>
              <button type="button" class="primary" [disabled]="busy()" (click)="finalizeBirthday()">{{ i18n.text('birthday.finalize') }}</button> }
              <button type="button" class="primary" [disabled]="busy()" (click)="retryFilmstrip()">{{ i18n.text(isBirthday() ? 'birthday.refresh' : 'session.compose') }}</button>
            } @else {
              @if (frameUrl(); as frame) {
                <div class="photo-stage">
                  <div class="session-live-frame" [class.sculpture-framing]="isSculpture()">
                    <img [src]="frame" [alt]="i18n.text('session.liveAlt')">
                    @if (isSculpture() && shotsTaken()) {
                      <div class="sculpture-guides" aria-hidden="true">
                        @for (position of ['left', 'center', 'right']; track position) {
                          <span [class.active-guide]="$index + 1 === shotsTaken()">{{ i18n.text('studio.positions.' + position) }}</span>
                        }
                      </div>
                    }
                  </div>
                  @if (countdown(); as seconds) { <div class="countdown" role="status">{{ i18n.number(seconds) }}</div> }
                  @if (capturing()) { <div class="countdown progress" role="status">{{ transferMessage() }}</div> }
                </div>
              } @else {
                <div class="camera-state" role="status">{{ i18n.notices(cameraCaption()) }}</div>
              }
              <button type="button" class="primary icon-action capture-action"
                      [disabled]="busy() || (!active()?.is_test && (!frameUrl() || camera()?.state !== 'ready'))"
                      (click)="takePhoto()">
                <span class="shutter-disc" aria-hidden="true"><span class="action-icon shutter-icon"></span></span>
                <span>{{ captureLabel() }}</span>
              </button>
              @if (isFilmstrip() && !busy()) {
                <p class="session-capture-note">{{ introduction() }}</p>
              }
            }
            </div>
            @if (active()?.is_test && !isFilmstrip()) {
              @defer (on immediate) { <app-developer-photo-source [busy]="busy()" (busyChange)="busy.set($event)" (selected)="useTestPhoto($event)" /> }
            }
          </div>
        }
        <footer class="session-end">
          @if (lookbookActive()) {
            <button type="button" class="secondary session-experiences" [disabled]="busy() || sharing() || printing()"
                    (click)="backToExperiences()">{{ i18n.text('ai.lookbook.experiences') }}</button>
          }
          @if (photo()) {
            <p class="session-end-note">{{ i18n.text(active()?.qr_provider === 'google-drive' ? 'qr.sessionEndNote' : 'session.endNote') }}</p>
          }
          <div class="session-end-actions" role="group" [attr.aria-label]="i18n.text('session.endActions')">
            <button type="button" class="secondary session-cancel" [disabled]="busy() || sharing() || printing()"
                    (click)="finish('canceled')">{{ i18n.text('session.cancel') }}</button>
            <button type="button" class="secondary session-finish" [disabled]="busy() || sharing() || printing() || (isBirthday() && !photo())"
                    (click)="finish('completed')">{{ i18n.text('session.finish') }}</button>
          </div>
        </footer>
      } @else {
        @if (cancellationPending()) { <p role="status">{{ i18n.text('qr.cancellationPending') }}</p> }
        <p>{{ i18n.text(error() ? 'session.statusError' : 'messages.noSession') }}</p>
        <a class="secondary" routerLink="/">{{ i18n.text('common.back') }}</a>
      }
      @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
    </section>
  `,
})
export class SessionPage implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  protected readonly api = inject(Api);
  private readonly developer = inject(DeveloperState);
  private readonly router = inject(Router);
  readonly active = signal<Session | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly cancellationPending = signal(false);
  readonly cameraCaption = signal<UiMessage[]>([{ key: 'session.checkingCamera' }]);
  readonly camera = signal<CameraStatus | null>(null);
  readonly frameUrl = signal<string | null>(null);
  readonly photo = signal<Photo | Composition | null>(null);
  private readonly printAction = viewChild(PhotoPrintAction);
  private readonly phoneDownload = viewChild(PhoneDownloadAction);
  private readonly studio = viewChild(AIPhotography);
  readonly lookbookActive = computed(() => this.studio()?.showLookbook() ?? false);
  readonly printing = computed(() => this.printAction()?.pending() || this.studio()?.printing() || false);
  readonly sharing = computed(() => this.phoneDownload()?.pending() || this.studio()?.sharing() || false);
  readonly countdown = signal(0);
  readonly capturing = signal(false);
  readonly shotsTaken = signal(0);
  readonly shotsRequired = signal(1);
  readonly experience = computed(() => this.active()?.experience ?? 'single');
  readonly isFilmstrip = computed(() => this.experience() === 'filmstrip');
  readonly filmstripComplete = computed(() => this.isFilmstrip() && this.shotsTaken() === this.shotsRequired());
  readonly directions = computed(() => this.active()?.studio_directions);
  readonly studioTitle = computed(() => this.i18n.text(this.directions()?.title_key ??
    'studio.experience.' + (this.active()?.multi_photo_plan?.experience ?? 'signature-strip') + '.name'));
  readonly isSculpture = computed(() => this.active()?.multi_photo_plan?.experience === 'time-sculpture');
  readonly fallbackReason = computed(() => {
    const result = this.photo();
    return result && 'fallback_reason' in result && result.fallback_reason
      ? this.i18n.detail(result.messages, result.fallback_reason, 'messages.sculptureFallback') : null;
  });
  readonly resultTitle = computed(() => this.fallbackReason() ? this.i18n.text('session.poseSequence') : this.studioTitle());
  readonly captureLabel = computed(() => {
    if (this.isSculpture()) return this.i18n.text(this.shotsTaken() ? 'session.takePose' : 'session.takeEmpty');
    if (this.directions()?.manual_advance) return this.i18n.text(this.shotsTaken() ? 'session.takeNext' : 'session.takeFirst');
    if (this.isFilmstrip()) return this.shotsTaken()
      ? this.i18n.text('session.continueCapture') : this.i18n.text('session.takeCount', { count: this.shotsRequired() });
    return this.i18n.text('session.take');
  });
  readonly introduction = computed(() => {
    const directions = this.directions();
    return directions?.introduction_key ? this.i18n.text(directions.introduction_key)
      : directions?.introduction ?? this.i18n.text('session.countdownHint');
  });
  readonly shotPrompt = computed(() => {
    const directions = this.directions();
    const index = this.shotsTaken();
    return this.i18n.text(directions?.prompt_keys?.[index] ?? '', undefined, directions?.prompts[index]);
  });
  readonly transferMessage = computed(() => this.i18n.text(this.shotsTaken() + 1 < this.shotsRequired()
    ? this.directions()?.transfer_key ?? 'session.saving' : 'session.saving'));
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;
  private cameraUpdate?: Promise<void>;
  private requestId?: string;

  async ngOnInit(): Promise<void> {
    try {
      this.active.set(await this.api.current());
    } catch (error) {
      this.error.set(message(error, 'messages.tryAgain'));
      this.loading.set(false);
      return;
    }
    if (!this.active() || this.stopped) {
      this.loading.set(false);
      return;
    }
    try {
      if (this.isFilmstrip()) {
        const progress = await this.api.filmstrip();
        this.shotsRequired.set(progress.required);
        this.shotsTaken.set(progress.captured);
        this.photo.set(progress.result);
      } else {
        this.photo.set(await this.api.latestPhoto());
        if (this.active()?.is_test) this.developer.source.set(this.photo()?.source);
      }
    } catch (error) {
      this.error.set(message(error, 'messages.savedPhotoCheck'));
      return;
    } finally {
      this.loading.set(false);
    }
    if (!this.stopped && !this.photo()) {
      if (this.filmstripComplete()) await this.retryFilmstrip();
      else this.startCameraUpdate();
    }
  }

  private startCameraUpdate(): void {
    this.cameraUpdate = this.refreshCamera();
  }

  private async refreshCamera(): Promise<void> {
    if (this.stopped || !this.active() || this.photo() || this.filmstripComplete()) return;
    let interval = 1400;
    if (!this.capturing()) {
      try {
        if (this.camera()?.state !== 'ready') this.camera.set(await this.api.camera());
        const camera = this.camera();
        if (camera?.state === 'ready' && camera.live_view) {
          this.cameraCaption.set([{ key: 'session.openingCamera' }]);
          const frame = await this.api.liveView();
          if (!this.stopped && !this.photo() && !this.capturing()) this.setFrame(URL.createObjectURL(frame));
          interval = 200;
        } else {
          this.setFrame(null);
          this.cameraCaption.set(camera?.messages?.length ? camera.messages
            : [{ key: legacyKey(camera?.detail) ?? 'messages.cameraUnavailable' }]);
        }
      } catch {
        this.camera.set(null);
        this.setFrame(null);
        this.cameraCaption.set([{ key: 'session.previewInterrupted' }]);
      }
    }
    if (!this.stopped && this.active() && !this.photo() && !this.filmstripComplete()) {
      this.timer = setTimeout(() => this.startCameraUpdate(), interval);
    }
  }

  private setFrame(url: string | null): void {
    const previous = this.frameUrl();
    this.frameUrl.set(url);
    if (previous) URL.revokeObjectURL(previous);
  }

  backToExperiences(): void { if (!this.busy()) this.studio()?.choose(); }

  async takePhoto(): Promise<void> {
    if (this.active()?.is_test && (!this.frameUrl() || this.camera()?.state !== 'ready')) {
      this.error.set([{ key: 'developer.cameraDisconnected' }]); return;
    }
    if (this.busy() || !this.frameUrl() || this.camera()?.state !== 'ready') return;
    this.busy.set(true);
    this.error.set(null);
    try {
      while (this.shotsTaken() < this.shotsRequired()) {
        const captured = await this.captureOne();
        if (!captured || this.stopped) return;
        this.shotsTaken.update(count => count + 1);
        if (!this.isFilmstrip()) {
          this.photo.set(captured);
          if (this.active()?.is_test) this.developer.source.set('camera');
          return;
        }
        if (!this.filmstripComplete()) {
          if (this.directions()?.manual_advance) return;
          await this.waitForLiveView();
        }
      }
      await this.renderFilmstrip();
    } catch (error) {
      this.error.set(message(error, 'messages.captureFailed'));
    } finally {
      this.countdown.set(0);
      this.capturing.set(false);
      this.busy.set(false);
    }
  }

  private async captureOne(): Promise<Photo | undefined> {
    const directions = this.directions();
    const duration = (this.shotsTaken() ? directions?.next_countdown : directions?.first_countdown)
      ?? (this.isFilmstrip() ? 10 : 3);
    for (let seconds = duration; seconds > 0; seconds--) {
      this.countdown.set(seconds);
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (this.stopped) return;
    }
    this.countdown.set(0);
    this.capturing.set(true);
    try {
      await this.cameraUpdate;
      if (this.stopped) return;
      this.requestId ??= crypto.randomUUID();
      const slot = this.isFilmstrip() ? this.shotsTaken() + 1 : undefined;
      const captured = await this.api.capture(this.requestId, slot);
      this.requestId = undefined;
      this.setFrame(null);
      return captured;
    } finally {
      this.capturing.set(false);
    }
  }

  useTestPhoto(photo: Photo): void {
    clearTimeout(this.timer); this.setFrame(null); this.photo.set(photo);
    this.developer.source.set(photo.source); this.error.set(null);
  }

  private async waitForLiveView(): Promise<void> {
    const deadline = Date.now() + 8000;
    while (!this.stopped && !this.frameUrl() && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    if (!this.stopped && !this.frameUrl()) {
      throw new Error('Camera preview is still reconnecting. Continue capture once it returns.');
    }
  }

  readonly isBirthday = computed(() => this.active()?.multi_photo_plan?.experience === 'birthday');
  readonly birthdayDraft = signal<string | null>(null);
  readonly birthdayDialog = viewChild.required(BirthdayDialog);
  editBirthdayName() { const p=this.active()?.multi_photo_plan; if(p?.experience==='birthday') this.birthdayDialog().open(p.name); }
  async saveBirthdayName(name:string) {
    if(this.busy()) return;
    this.busy.set(true); this.error.set(null);
    try { const plan=await this.api.birthdayName(name); this.active.update(s=>s ? {...s,multi_photo_plan:plan}:s); if(this.filmstripComplete()) await this.loadBirthdayDraft(); }
    catch(error) { this.error.set(message(error,'messages.composeRetry')); }
    finally { this.busy.set(false); }
  }
  private async loadBirthdayDraft() { const old=this.birthdayDraft(); this.birthdayDraft.set(null); if(old) URL.revokeObjectURL(old); const blob=await this.api.birthdayPreview(); if(!this.stopped) this.birthdayDraft.set(URL.createObjectURL(blob)); }
  async finalizeBirthday() { if(this.busy() || !this.birthdayDraft() || !this.isBirthday()) return; this.busy.set(true); try { this.photo.set(await this.api.composeFilmstrip()); } catch(error) {this.error.set(message(error,'messages.composeRetry'));} finally {this.busy.set(false);} }
  private async renderFilmstrip(): Promise<void> {
    if(this.isBirthday()) { if(!this.stopped) await this.loadBirthdayDraft(); return; }
    if (!this.stopped) this.photo.set(await this.api.composeFilmstrip());
  }

  async retryFilmstrip(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.renderFilmstrip();
    } catch (error) {
      this.error.set(message(error, 'messages.composeRetry'));
    } finally {
      this.busy.set(false);
    }
  }

  async finish(state: 'completed' | 'canceled'): Promise<void> {
    if (this.busy() || this.sharing() || this.printing()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const finalImage = this.isFilmstrip()
        ? (this.photo() ? { id: this.photo()!.id, kind: 'filmstrip' as const } : null)
        : this.studio()?.finalImage();
      const result = await this.api.finish(state, state === 'completed' ? finalImage : null);
      this.active.set(null);
      if (result.cloud_deletion_pending) { this.cancellationPending.set(true); return; }
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.error.set(message(error, 'messages.finishFailed'));
    } finally {
      this.busy.set(false);
    }
  }

  ngOnDestroy(): void {
    const draft=this.birthdayDraft(); if(draft) URL.revokeObjectURL(draft);
    this.stopped = true;
    this.developer.source.set(undefined);
    clearTimeout(this.timer);
    this.setFrame(null);
  }
}
