import { BirthdayDialog } from './birthday-dialog';
import { BirthdayChoice, MixedChoice } from '../shared/api';
import { Component, computed, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, CapturePlan, CompositionGeometry, message, MotionLayoutChoice, MultiPhotoCatalog, NewYearChoice, portraitFirst } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { NewYearFramesButton } from './new-year-frames-button';

@Component({
  selector: 'app-composition-preview',
  host: { '[class.expanded]': 'expanded()' },
  styles: [`
    :host(.expanded) { display: block; inline-size: 100%; block-size: 100%; container-type: size; }
    :host(.expanded) .multi-photo-mat { block-size: 100%; min-block-size: 0; margin: 0; padding: 0; background: transparent; }
    :host(.expanded) .multi-photo-sheet { inline-size: min(100cqw, calc(100cqh * var(--composition-ratio))); max-inline-size: none; }
  `],
  template: `
    <span class="multi-photo-mat" aria-hidden="true" [style.--composition-ratio]="geometry().width / geometry().height">
      <span class="multi-photo-sheet" [class]="shape()" [style.aspect-ratio]="geometry().width + ' / ' + geometry().height">
        @for (frame of geometry().frames[count()]; track $index) {
          <span class="multi-photo-cell" [style.left.%]="100 * frame[0] / geometry().width"
                [style.top.%]="100 * frame[1] / geometry().height" [style.width.%]="100 * frame[2] / geometry().width"
                [style.height.%]="100 * frame[3] / geometry().height"></span>
        }
      </span>
    </span>
  `,
})
class CompositionPreview {
  readonly geometry = input.required<CompositionGeometry>();
  readonly count = input.required<number>();
  readonly shape = input.required<string>();
  readonly expanded = input(false);
}

@Component({
  selector: 'app-multi-photo-studio',
  imports: [RouterLink, CompositionPreview, NewYearFramesButton, BirthdayDialog],
  styleUrl: './multi-photo-studio.css',
  template: `
    <section class="panel multi-photo" [class.multi-photo-ready]="!!catalog() && !!plan()" aria-labelledby="multi-photo-title">
      @if (catalog(); as options) {
        @if (plan(); as selected) {
          <div class="multi-photo-editor">
          <div class="multi-photo-selection">
          <header class="multi-photo-header">
            <h1 id="multi-photo-title">{{ i18n.text('common.multi') }}</h1>
          </header>
          <app-birthday-dialog (saved)="saveBirthday($event)" />
          <div class="multi-photo-collections">
            @if (options.mixed?.length) {
              <div class="multi-photo-collection multi-mixed-collection">
                <h2>{{ i18n.text('studio.mixedCollection') }}</h2>
                <button type="button" class="secondary studio-frame-toggle" [attr.aria-expanded]="mixedOpen()" aria-controls="multi-mixed-options" [disabled]="starting()" (click)="toggleMixed()">
                  {{ i18n.text('studio.mixedCollection') }} <span class="studio-frame-chevron" aria-hidden="true"></span>
                </button>
              </div>
            }
          @if (options.birthday?.length) {
            <div class="multi-photo-collection multi-birthday-collection">
              <h2>{{ i18n.text('birthday.collection') }}</h2>
              <button type="button" class="secondary studio-frame-toggle" [attr.aria-expanded]="birthdayOpen()"
                aria-controls="multi-birthday-options" [disabled]="starting()" (click)="toggleBirthday()">
                {{ i18n.text('birthday.collection') }} <span class="studio-frame-chevron" aria-hidden="true"></span>
              </button>
            </div>
          }
            <div class="multi-photo-collection" role="group" aria-labelledby="classic-collection">
              <h2 id="classic-collection">{{ i18n.text('studio.classicCollection') }}</h2>
              <button class="secondary" type="button" [aria-pressed]="selected.experience === 'signature-strip'"
                      [disabled]="starting()" (click)="chooseExperience(options.default_plan)">{{ i18n.text('studio.experience.signature-strip.name') }}</button>
            </div>
            @if (options.new_year?.length) {
              <div class="multi-photo-collection multi-new-year-collection" role="group" aria-labelledby="new-year-collection">
                <h2 id="new-year-collection">{{ i18n.text('studio.newYearCollection') }}</h2>
                <button appNewYearFrames class="studio-frame-toggle" type="button"
                        [aria-pressed]="selected.experience === 'new-year'" [attr.aria-expanded]="newYearOpen()"
                        aria-controls="multi-new-year-options" [disabled]="starting()" (click)="toggleNewYear()"></button>
              </div>
            }
            <div class="multi-photo-collection multi-photo-creative-modes" role="group" aria-labelledby="creative-collection">
              <h2 id="creative-collection">{{ i18n.text('studio.creativeCollection') }}</h2>
              @for (option of options.creative ?? []; track option.default_plan.experience) {
                <button class="secondary" type="button" [aria-pressed]="selected.experience === option.default_plan.experience"
                        [disabled]="starting()" (click)="chooseExperience(option.default_plan)">{{ i18n.text('studio.experience.' + option.default_plan.experience + '.name') }}</button>
              }
            </div>
          </div>
          <div class="multi-photo-catalog" role="region" [attr.aria-label]="i18n.text('common.multi')" tabindex="0">
          @if (mixedOpen()) {
            <div id="multi-mixed-options" class="multi-new-year-options" role="group" [attr.aria-label]="i18n.text('studio.mixedCollection')">
              @for (item of options.mixed ?? []; track item.id) {
                <button type="button" class="secondary multi-new-year-template" [disabled]="starting()" [attr.aria-pressed]="mixed()?.id === item.id" (click)="chooseMixed(item)">
                  <span class="multi-photo-thumbnail"><img [src]="item.preview" [attr.width]="item.preview_width" [attr.height]="item.preview_height" alt="" decoding="async"></span>
                  <span>{{ i18n.text('studio.mixed.' + item.id + '.name') }}</span>
                  <small>{{ i18n.text('studio.newYearPhotoCount', { count: item.default_plan.count }) }}</small>
                </button>
              }
            </div>
          }
          @if (birthdayOpen()) {
            <div id="multi-birthday-options" class="multi-new-year-options" role="group" [attr.aria-label]="i18n.text('birthday.collection')">
              @for (item of options.birthday ?? []; track item.id) {
                <button type="button" class="secondary multi-new-year-template" [disabled]="starting()" [attr.aria-pressed]="birthday()?.id === item.id" (click)="chooseBirthday(item)">
                  <span class="multi-photo-thumbnail"><img [src]="item.preview" alt="" decoding="async"></span>
                  <span>{{ i18n.text('birthday.' + item.id) }}</span>
                </button>
              }
            </div>
          }
          @if (newYearOpen()) {
            <div id="multi-new-year-options" class="multi-new-year-options" role="group"
                 [attr.aria-label]="i18n.text('studio.newYearFrames')">
              @for (template of newYearOptions(); track template.id) {
                <button type="button" class="secondary multi-new-year-template"
                        [aria-pressed]="newYear()?.id === template.id" [disabled]="starting()"
                        (click)="chooseNewYear(template)">
                  <span class="multi-photo-thumbnail"><img [src]="template.preview" [attr.width]="template.preview_width ?? 480"
                       [attr.height]="template.preview_height ?? 720" alt="" decoding="async"></span>
                  <span>{{ newYearName(template) }}</span>
                  <small>{{ i18n.text('studio.newYearPhotoCount', { count: template.default_plan.count }) }}</small>
                </button>
              }
            </div>
          }
          @let counts = mixed() || birthday() || newYear() ? [selected.count] : motionLayout()?.counts ?? creative()?.counts ?? options.counts;
          <div [class.motion-study-controls]="selected.experience === 'motion-study' && options.motion_layouts?.length">
            @if (selected.experience === 'motion-study' && options.motion_layouts?.length) {
              <div class="multi-photo-field">
                <h3 id="motion-layout-label">{{ i18n.text('studio.layout') }}</h3>
                <div class="multi-photo-layouts" role="group" aria-labelledby="motion-layout-label">
                  @for (layout of options.motion_layouts; track layout.id) {
                    <button type="button" class="secondary multi-motion-template" [aria-pressed]="selected.layout === layout.id"
                            [attr.aria-label]="motionName(layout)" [disabled]="starting()" (click)="chooseMotionLayout(layout)">
                      <span class="multi-photo-thumbnail"><img [src]="motionSampleUrl(layout)" width="720" height="480" alt="" decoding="async"></span>
                      <span>{{ motionName(layout) }}</span>
                    </button>
                  }
                </div>
              </div>
            }
            @if (counts.length > 1) {
              <div class="multi-photo-field">
                <h3 id="photo-count-label">{{ i18n.text('studio.photoCount') }}</h3>
                <div class="multi-photo-counts" role="group" aria-labelledby="photo-count-label">
                  @for (count of counts; track count) {
                    <button type="button" class="secondary" [aria-pressed]="count === selected.count" [disabled]="starting()"
                            (click)="chooseCount(count)">{{ i18n.number(count) }}</button>
                  }
                </div>
              </div>
            } @else if (motionLayout()) {
              <div class="multi-photo-field">
                <h3>{{ i18n.text('studio.photoCount') }}</h3>
                <p class="motion-study-fixed-count">{{ i18n.number(selected.count) }}</p>
              </div>
            }
          </div>
          @if (selected.experience === 'signature-strip') {
            <div class="multi-photo-field">
              <h3 id="photo-layout-label">{{ i18n.text('studio.layout') }}</h3>
              <div class="multi-photo-layouts" role="group" aria-labelledby="photo-layout-label">
                @for (option of options.layouts; track option.id) {
                  <button type="button" class="secondary multi-photo-layout" [aria-pressed]="option.id === selected.layout"
                          [disabled]="starting()" (click)="plan.set({ ...selected, layout: option.id })">
                    <app-composition-preview [geometry]="option" [count]="selected.count" [shape]="option.id" />
                    <span>{{ i18n.text('studio.layout.' + option.id) }}</span>
                    <small>{{ i18n.size(option.size) }}</small>
                  </button>
                }
              </div>
            </div>
          } @else if (creative()) {
            @if (selected.experience === 'between-frames') {
              <label class="multi-photo-guidance">
                <input #guide type="checkbox" [checked]="selected.guided" [disabled]="starting()"
                       (change)="plan.set({ ...selected, guided: guide.checked })">
                {{ i18n.text('studio.guidance') }}
              </label>
            }
          }
          </div>
          </div>
          <div class="multi-photo-preview">
          <div class="multi-photo-caption">
            <h2>{{ previewTitle() }}</h2>
            <p class="multi-photo-description">{{ description() }}</p>
            @if (mixed(); as template) {
              <p class="multi-photo-format">{{ i18n.size(template.size) }} · {{ i18n.text('studio.newYearPhotoCount', { count: selected.count }) }}</p>
            } @else if (newYear(); as template) {
              <p class="multi-photo-format">{{ i18n.size(template.size) }} · {{ i18n.text('studio.newYearPhotoCount', { count: selected.count }) }}</p>
            } @else if (previewGeometry(); as geometry) {
              <p class="multi-photo-format">{{ selected.experience === 'time-sculpture' ? i18n.text('studio.sculptureFrames', { size: i18n.size(geometry.size) }) : i18n.size(geometry.size) }}</p>
            }
          </div>
          @if (birthday()) { <button type="button" class="secondary" (click)="editBirthday()">{{ i18n.text('birthday.edit') }}</button> }
          <div class="multi-photo-stage multi-photo-example">
            @if (mixed(); as item) {
              <img class="multi-new-year-preview" [src]="item.preview" [attr.width]="item.preview_width" [attr.height]="item.preview_height" [alt]="i18n.text('studio.sampleAlt', { layout: i18n.text('studio.mixed.' + item.id + '.name'), count: selected.count })">
            }
            @if (birthday(); as item) { <img class="multi-new-year-preview" [src]="item.preview + '?name=' + encode(birthdayName())" alt=""> }
            @if (newYear(); as template) {
              <img class="multi-new-year-preview" [src]="template.preview" [attr.width]="template.preview_width ?? 480"
                   [attr.height]="template.preview_height ?? 720"
                   [alt]="i18n.text('studio.sampleAlt', { layout: newYearName(template), count: selected.count })">
            } @else if (motionLayout(); as layout) {
              <img class="motion-study-print-sample" [src]="sampleUrl(layout, selected.count)" width="720" height="480"
                   [alt]="i18n.text('studio.sampleAlt', { layout: motionName(layout), count: selected.count })">
            } @else if (previewGeometry(); as geometry) {
              <app-composition-preview [geometry]="geometry" [count]="selected.count"
                [shape]="selected.experience === 'signature-strip' ? selected.layout : selected.experience" [expanded]="true" />
            }
          </div>
          <div class="actions multi-photo-actions">
            <a class="secondary" routerLink="/">{{ i18n.text('common.back') }}</a>
            <button type="button" class="primary" [disabled]="starting()" (click)="start(selected)">
              {{ i18n.text(starting() ? 'studio.opening' : 'studio.continue') }}
            </button>
          </div>
          @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
          </div>
          </div>
        }
      } @else {
        <header class="multi-photo-header"><h1 id="multi-photo-title">{{ i18n.text('common.multi') }}</h1></header>
        @if (loading()) { <p role="status">{{ i18n.text('studio.loading') }}</p> }
        @else {
        <div class="actions">
          <button type="button" class="primary" (click)="load()">{{ i18n.text('common.tryAgain') }}</button>
          <a class="secondary" routerLink="/">{{ i18n.text('common.back') }}</a>
        </div>
        }
        @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
      }
    </section>
  `,
})
export class MultiPhotoStudio implements OnInit {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  readonly catalog = signal<MultiPhotoCatalog | null>(null);
  readonly plan = signal<CapturePlan | null>(null);
  readonly encode = encodeURIComponent;
  readonly birthdayDialog = viewChild.required(BirthdayDialog);
  readonly birthday = computed(() => { const p=this.plan(); return p?.experience === 'birthday' ? this.catalog()?.birthday?.find(t=>t.id===p.template) : undefined; });
  birthdayName() { const p=this.plan(); return p?.experience === 'birthday' ? p.name : ''; }
  chooseBirthday(item:BirthdayChoice) { this.mixedOpen.set(false); this.plan.set({...item.default_plan,name:this.birthdayName()}); this.newYearOpen.set(false); this.editBirthday(); }
  editBirthday() { this.birthdayDialog().open(this.birthdayName(),this.birthday()?.preview); }
  saveBirthday(name:string) { const p=this.plan(); if(p?.experience==='birthday') this.plan.set({...p,name}); }
  readonly mixedOpen = signal(false);
  readonly mixed = computed(() => { const plan=this.plan(); return plan?.experience === 'mixed' ? this.catalog()?.mixed?.find(item=>item.id === plan.template) : undefined; });
  toggleMixed(): void { this.mixedOpen.update(open=>!open); this.birthdayOpen.set(false); this.newYearOpen.set(false); }
  chooseMixed(item: MixedChoice): void { this.plan.set(item.default_plan); this.birthdayOpen.set(false); this.newYearOpen.set(false); }
  readonly birthdayOpen = signal(false);
  toggleBirthday() { this.mixedOpen.set(false); this.birthdayOpen.update(open=>!open); this.newYearOpen.set(false); }
  readonly newYearOpen = signal(false);
  protected readonly newYearOptions = computed(() => [...(this.catalog()?.new_year ?? [])].sort(portraitFirst));
  readonly newYear = computed(() => {
    const selected = this.plan();
    return selected?.experience === 'new-year'
      ? this.catalog()?.new_year?.find(template => template.id === selected.template) : undefined;
  });
  readonly creative = computed(() => this.catalog()?.creative?.find(option => option.default_plan.experience === this.plan()?.experience));
  readonly motionLayout = computed(() => {
    const selected = this.plan();
    return selected?.experience === 'motion-study'
      ? this.catalog()?.motion_layouts?.find(layout => layout.id === selected.layout)
      : undefined;
  });
  readonly loading = signal(true);
  readonly starting = signal(false);
  readonly error = signal<UiMessage[] | null>(null);

  protected readonly previewTitle = computed(() => {
    if(this.mixed()) return this.i18n.text('studio.mixed.' + this.mixed()!.id + '.name');
    if (this.birthday()) return this.i18n.text('birthday.' + this.birthday()!.id);
    const template = this.newYear();
    if (template) return this.newYearName(template);
    const motion = this.motionLayout();
    return motion ? this.motionName(motion) : this.i18n.text('studio.experience.' + this.plan()?.experience + '.name');
  });
  protected readonly previewGeometry = computed(() => {
    const selected = this.plan();
    return selected?.experience === 'signature-strip'
      ? this.catalog()?.layouts.find(layout => layout.id === selected.layout)
      : this.creative()?.composition;
  });

  protected readonly description = computed(() => {
    if(this.mixed()) return this.i18n.text('studio.mixed.' + this.mixed()!.id + '.description');
    if(this.birthday()) return this.i18n.text('birthday.description');
    const template = this.newYear();
    if (template) return this.i18n.text('studio.newYear.' + template.id + '.description');
    const motion = this.motionLayout();
    if (motion) return this.i18n.text('studio.motion.' + motion.id + '.description');
    const creative = this.creative();
    return this.i18n.text(creative
      ? 'studio.experience.' + creative.default_plan.experience + '.description' : 'studio.stripDescription');
  });

  protected motionName(layout: MotionLayoutChoice): string {
    return this.i18n.text('studio.motion.' + layout.id + '.name');
  }

  protected sampleUrl(layout: MotionLayoutChoice, count: number): string {
    const url = layout.previews[count];
    return this.i18n.locale() === 'tr' ? url + '?locale=tr' : url;
  }

  protected motionSampleUrl(layout: MotionLayoutChoice): string {
    const count = this.plan()?.count ?? layout.counts[0];
    return this.sampleUrl(layout, layout.counts.includes(count) ? count : layout.counts[0]);
  }

  ngOnInit(): void { void this.load(); }

  chooseExperience(plan: CapturePlan): void {
    this.mixedOpen.set(false);
    this.birthdayOpen.set(false);
    this.newYearOpen.set(false);
    if (this.plan()?.experience !== plan.experience) this.plan.set(plan);
  }

  toggleNewYear(): void {
    this.mixedOpen.set(false);
    this.birthdayOpen.set(false);
    const open = !this.newYearOpen();
    const first = this.newYearOptions()[0];
    if (open && this.plan()?.experience !== 'new-year' && first) this.chooseNewYear(first);
    this.newYearOpen.set(open);
  }

  chooseNewYear(template: NewYearChoice): void { this.plan.set(template.default_plan); }

  protected newYearName(template: NewYearChoice): string {
    return this.i18n.text('studio.newYear.' + template.id + '.name');
  }

  chooseCount(count: number): void {
    const selected = this.plan();
    if (selected && (selected.experience === 'signature-strip' || selected.experience === 'between-frames' ||
                    selected.experience === 'motion-study')) this.plan.set({ ...selected, count });
  }

  chooseMotionLayout(layout: MotionLayoutChoice): void {
    const selected = this.plan();
    if (selected?.experience !== 'motion-study') return;
    this.plan.set({ ...selected, layout: layout.id, count: layout.counts.includes(selected.count) ? selected.count : layout.counts[0] });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      if (await this.api.current()) {
        await this.router.navigateByUrl('/session', { replaceUrl: true });
        return;
      }
      const catalog = await this.api.multiPhotoCatalog();
      this.plan.set(catalog.default_plan);
      this.catalog.set(catalog);
    } catch (error) {
      this.error.set(message(error, 'messages.studioCatalog'));
    } finally {
      this.loading.set(false);
    }
  }

  async start(plan: CapturePlan): Promise<void> {
    if (this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    try {
      await this.api.start('filmstrip', plan);
      await this.router.navigateByUrl('/session');
    } catch (error) {
      this.error.set(message(error, 'messages.sessionOpen'));
    } finally {
      this.starting.set(false);
    }
  }
}
