import { BirthdayDialog } from './birthday-dialog';
import { Component, computed, inject, input, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { Api, CreativeTreatment, message, PhotoFile, PhotoResultKind, portraitFirst } from '../shared/api';
import { PhoneDownloadAction } from './phone-download';
import { PhotoPrintAction } from './photo-print';
import { I18n, UiMessage } from '../shared/i18n';
import { NewYearFramesButton } from './new-year-frames-button';
import { CreativePreviewCache } from './creative-preview-cache';

interface DisplayPhoto {
  id: string;
  kind: PhotoResultKind;
  name: string;
  preview: string;
  download: string;
  filename: string;
}

const frameCollections = [
  { category: 'mixed-frame', label: 'studio.mixedCollection', optionsId: 'studio-mixed-options' },
  { category: 'birthday-frame', label: 'birthday.collection', optionsId: 'studio-birthday-options' },
  { category: 'frame', label: 'studio.hazarFrames', optionsId: 'studio-hazar-options' },
  { category: 'new-year-frame', label: 'studio.newYearFrames', optionsId: 'studio-new-year-options' },
] as const;

type FrameCategory = (typeof frameCollections)[number]['category'];

@Component({
  selector: 'app-creative-studio',
  imports: [PhoneDownloadAction, PhotoPrintAction, NewYearFramesButton, BirthdayDialog],
  providers: [CreativePreviewCache],
  styleUrl: './creative-studio.css',
  template: `
    <section class="session-result studio" aria-labelledby="studio-heading">
      <app-birthday-dialog (saved)="applyBirthdayName($event)" />
      <div class="studio-editor">
      <div class="studio-selection">
      <ng-content />
      <h2 id="studio-heading">{{ i18n.text('studio.creativeTitle') }}</h2>
      <div class="studio-catalog" role="region" [attr.aria-label]="i18n.text('studio.frameCatalog')" tabindex="0">
      <div class="studio-treatments" role="group" [attr.aria-label]="i18n.text('studio.treatments')">
        @for (collection of collections(); track collection.category) {
          @if (collection.category === 'new-year-frame') {
            <button appNewYearFrames type="button" class="studio-frame-toggle"
                    [class.studio-frame-active]="treatment()?.category === collection.category"
                    [attr.aria-expanded]="openCollection() === collection.category" [attr.aria-controls]="collection.optionsId"
                    [disabled]="deliveryPending() || sessionBusy()" (click)="toggleCollection(collection.category)"></button>
          }
        }
        <button type="button" class="secondary" [attr.aria-pressed]="selected() === 'original'"
                [disabled]="deliveryPending() || sessionBusy()" (click)="selectOriginal()">{{ i18n.text('studio.original') }}</button>
        @for (item of effects(); track item.id) {
          <button type="button" class="secondary" [attr.aria-pressed]="selected() === item.id"
                  [disabled]="deliveryPending() || sessionBusy()" (click)="choose(item)">
            {{ treatmentName(item) }}
          </button>
        }
        @for (collection of collections(); track collection.category) {
          @if (collection.category !== 'new-year-frame') {
            <button type="button" class="secondary studio-frame-toggle"
                    [class.studio-frame-active]="treatment()?.category === collection.category"
                    [attr.aria-expanded]="openCollection() === collection.category" [attr.aria-controls]="collection.optionsId"
                    [disabled]="deliveryPending() || sessionBusy()" (click)="toggleCollection(collection.category)">
              {{ i18n.text(collection.label) }}
              <span class="studio-frame-chevron" aria-hidden="true"></span>
            </button>
          }
        }
      </div>
      @for (collection of collections(); track collection.category) {
        <div [id]="collection.optionsId" [hidden]="openCollection() !== collection.category" role="group"
             [attr.aria-label]="i18n.text(collection.label)">
          <div class="studio-frame-options">
            @for (item of collection.items; track item.id) {
              <button type="button" class="secondary studio-frame-template" [attr.aria-pressed]="selected() === item.id"
                      [disabled]="deliveryPending() || sessionBusy()" (click)="choose(item)">
                @if (openCollection() === collection.category && item.preview) {
                  <span class="studio-frame-preview">
                    <img [src]="item.preview" [attr.width]="item.preview_width" [attr.height]="item.preview_height"
                         alt="" loading="lazy" decoding="async">
                  </span>
                }
                <span>{{ treatmentName(item) }}</span>
              </button>
            }
          </div>
        </div>
      }
      @if (catalogError(); as errors) {
        <p class="error" role="alert">{{ i18n.notices(errors) }}</p>
        <button type="button" class="secondary" (click)="refresh()">{{ i18n.text('studio.reloadTreatments') }}</button>
      }
      </div>
      </div>
      <div class="studio-preview" role="region" [attr.aria-label]="i18n.text('studio.selectedPreview')">
      @if (treatment(); as effect) {
        <div class="studio-caption">
          <h3>{{ treatmentName(effect) }}</h3>
          <p>{{ i18n.text('studio.treatment.' + effect.id + '.description', undefined, effect.description) }}</p>
        </div>
      }
      @if (treatment()?.category === 'birthday-frame') {
        <button type="button" class="secondary" [disabled]="deliveryPending() || sessionBusy()" (click)="editBirthdayName()">{{ i18n.text('birthday.edit') }}</button>
      }
      @if (display(); as photo) {
        <div class="photo-stage">
          <img [src]="photo.preview" [alt]="photo.name">
        </div>
        @for (asset of [photo]; track asset.kind + ':' + asset.id) {
          <div class="actions result-actions" role="group" [attr.aria-label]="i18n.text('studio.assetActions', { name: asset.name })">
            <a class="primary icon-action" [href]="asset.download" [attr.download]="asset.filename">
              <span class="action-icon download-icon" aria-hidden="true"></span>
              <span>{{ i18n.text('studio.download') }}</span>
            </a>
            <app-phone-download [assetId]="asset.id" [kind]="asset.kind" [label]="asset.name" [disabled]="sessionBusy()" />
            <app-photo-print [assetId]="asset.id" [kind]="asset.kind" [disabled]="sessionBusy()" />
          </div>
        }
      } @else if (treatment(); as effect) {
        <div class="camera-state studio-status">
          @if (requestErrors()[effect.id]; as error) {
            <p class="error" role="alert">{{ i18n.notices(error) }}</p>
          } @else {
            <p role="status">{{ requesting().has(effect.id) ? i18n.text('messages.creative.processing') : resultStatus(effect) }}</p>
          }
          @if (requestErrors()[effect.id] || effect.result?.state === 'failed') {
            <button type="button" class="secondary" [disabled]="requesting().has(effect.id) || sessionBusy()"
                    (click)="choose(effect)">{{ i18n.text('common.tryAgain') }}</button>
          }
        </div>
      }
      </div>
      </div>
    </section>
  `,
})
export class CreativeStudio implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly previews = inject(CreativePreviewCache);
  readonly photo = input.required<PhotoFile>();
  readonly sessionBusy = input(false);
  readonly treatments = signal<CreativeTreatment[]>([]);
  protected readonly effects = computed(() => this.treatments().filter(item => !item.category || item.category === 'treatment'));
  protected readonly collections = computed(() => {
    const treatments = this.treatments();
    return frameCollections.map(collection => ({
      ...collection, items: treatments.filter(item => item.category === collection.category).sort(portraitFirst),
    })).filter(collection => collection.items.length > 0);
  });
  protected readonly openCollection = signal<FrameCategory | null>(null);
  readonly selected = signal('original');
  readonly catalogError = signal<UiMessage[] | null>(null);
  readonly requesting = signal<ReadonlySet<string>>(new Set());
  readonly requestErrors = signal<Partial<Record<string, UiMessage[]>>>({});
  private readonly print = viewChild(PhotoPrintAction);
  private readonly phone = viewChild(PhoneDownloadAction);
  readonly printing = computed(() => this.print()?.pending() ?? false);
  readonly sharing = computed(() => this.phone()?.pending() ?? false);
  readonly deliveryPending = computed(() => this.printing() || this.sharing());
  readonly treatment = computed(() => this.treatments().find(item => item.id === this.selected()));
  readonly display = computed<DisplayPhoto | null>(() => {
    if (this.selected() === 'original') {
      const photo = this.photo();
      return {
        id: photo.id, kind: 'original', name: this.i18n.text('common.original'), filename: 'photo-booth.jpg',
        preview: this.api.photoUrl(photo, 'preview', 'single'),
        download: this.api.photoUrl(photo, 'download', 'single'),
      };
    }
    const treatment = this.treatment();
    const result = treatment?.result;
    if (!treatment || result?.state !== 'completed') return null;
    return {
      id: result.id, kind: result.kind, name: this.treatmentName(treatment), filename: treatment.id + '.jpg',
      preview: this.previews.urls().get(this.previews.key(result)) ?? this.api.creativeUrl(result, 'preview'),
      download: this.api.creativeUrl(result, 'download'),
    };
  });
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private refreshing = false;
  private revision = 0;
  private readonly prepared = new Set<NonNullable<CreativeTreatment['category']>>();

  ngOnInit(): void { void this.refresh().then(() => this.prepare('treatment')); }

  protected toggleCollection(category: FrameCategory): void {
    if (this.sessionBusy() || this.deliveryPending()) return;
    const open = this.openCollection() !== category;
    this.openCollection.set(open ? category : null);
    if (open && category !== 'birthday-frame' && this.treatment()?.category !== category) {
      const first = this.collections().find(collection => collection.category === category)?.items[0];
      if (first) void this.choose(first);
    }
    if (open && category !== 'birthday-frame') void this.prepare(category);
  }

  selectOriginal(): void {
    if (this.sessionBusy() || this.deliveryPending()) return;
    this.selected.set('original');
    this.openCollection.set(null);
  }

  private readonly birthdayDialog = viewChild.required(BirthdayDialog);
  private birthdayChoice?: CreativeTreatment;
  editBirthdayName() { const item=this.treatment(); if(item?.category === 'birthday-frame') this.promptBirthday(item); }
  private promptBirthday(item:CreativeTreatment) { this.birthdayChoice=item; this.birthdayDialog().open(item.personalized_name ?? ''); }
  applyBirthdayName(name:string) { if(this.birthdayChoice) void this.choose(this.birthdayChoice,name); }
  async choose(item: CreativeTreatment, name?:string): Promise<void> {
    if (this.sessionBusy() || this.deliveryPending()) return;
    if(item.category === 'birthday-frame' && name === undefined) { this.promptBirthday(item); return; }
    if(item.category === 'birthday-frame' && name !== (item.personalized_name ?? '')) {
      item={...item,result:null,personalized_name:name};
      this.treatments.update(items=>items.map(t=>t.id===item.id ? item:t));
    }
    this.selected.set(item.id);
    if (!item.category || item.category === 'treatment') this.openCollection.set(null);
    if (item.result?.state === 'completed') this.previews.warm(item.result, true);
    if (this.requesting().has(item.id) || item.result && item.result.state !== 'failed' && item.result.state !== 'queued') return;
    this.requestErrors.update(errors => ({ ...errors, [item.id]: undefined }));
    this.requesting.update(pending => new Set([...pending, item.id]));
    try {
      const result = await this.api.applyTreatment(this.photo(), item.id, name);
      ++this.revision;
      this.treatments.update(items => items.map(treatment =>
        treatment.id === item.id ? { ...treatment, result, personalized_name: name ?? treatment.personalized_name } : treatment));
      this.warmPreviews();
    } catch (error) {
      this.requestErrors.update(errors => ({
        ...errors, [item.id]: message(error, 'messages.treatmentRequest'),
      }));
    } finally {
      this.requesting.update(pending => new Set([...pending].filter(id => id !== item.id)));
      this.watch();
    }
  }

  async refresh(): Promise<void> {
    if (this.destroyed || this.refreshing) return;
    this.refreshing = true;
    const revision = this.revision;
    try {
      const treatments = (await this.api.studio(this.photo())).map(item => {
        const current = this.treatments().find(t => t.id === item.id);
        const variant = current?.personalized_name !== undefined
          ? item.variants?.find(v => v.personalized_name === current.personalized_name) : undefined;
        return variant ? { ...item, ...variant } : item;
      });
      // A catalog response from before a successful POST must not replace the new result.
      if (!this.destroyed && revision === this.revision) this.treatments.set(treatments);
      this.warmPreviews();
      this.catalogError.set(null);
      this.requestErrors.update(errors => Object.fromEntries(
        Object.entries(errors).filter(([id, error]) =>
          error && !treatments.some(item => item.id === id && item.result)),
      ));
    } catch (error) {
      this.catalogError.set(message(error, 'messages.treatmentCatalog'));
    } finally {
      this.refreshing = false;
      this.watch();
    }
  }

  private async prepare(category: NonNullable<CreativeTreatment['category']>): Promise<void> {
    if (this.destroyed || this.prepared.has(category) || !this.treatments().length) return;
    this.prepared.add(category);
    const revision = this.revision;
    try {
      const prepared = await this.api.prepareTreatments(this.photo(), category);
      if (this.destroyed) return;
      const results = new Map(prepared.map(item => [item.treatment, item.result]));
      this.treatments.update(items => items.map(item => {
        const incoming = results.get(item.id), current = item.result;
        if (!incoming || current && (revision !== this.revision ||
            ['completed', 'failed', 'canceled'].includes(current.state) ||
            current.state === 'processing' && incoming.state === 'queued')) return item;
        return { ...item, result: incoming };
      }));
      // An older catalog poll must not erase newly prepared jobs or regress a selected result.
      ++this.revision;
      this.warmPreviews();
    } catch {
      this.prepared.delete(category);
    } finally {
      this.watch();
    }
  }

  private warmPreviews(): void {
    if (this.destroyed) return;
    const selected = this.treatment()?.result;
    if (selected) this.previews.warm(selected, true);
    for (const item of this.treatments()) {
      if (item.result && (!item.category || item.category === 'treatment' || item.category === this.openCollection())) {
        this.previews.warm(item.result);
      }
    }
  }

  protected treatmentName(treatment: CreativeTreatment): string {
    return this.i18n.text('studio.treatment.' + treatment.id + '.name', undefined, treatment.name);
  }

  protected resultStatus(treatment: CreativeTreatment): string {
    const result = treatment.result;
    return result ? this.i18n.detail(result.messages, result.detail, 'messages.creative.' + result.state) : '';
  }

  private watch(): void {
    clearTimeout(this.timer);
    if (!this.destroyed && this.treatments().some(item =>
      item.result?.state === 'queued' || item.result?.state === 'processing')) {
      this.timer = setTimeout(() => void this.refresh(), 150);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.timer);
  }
}
