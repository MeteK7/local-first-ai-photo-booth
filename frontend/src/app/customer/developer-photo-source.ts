import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, message, Photo, TestPhotoSources } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';

@Component({
  selector: 'app-developer-photo-source',
  imports: [FormsModule],
  styles: [`:host { display: grid; gap: 20px; padding: 24px; border: 2px solid #d6ae56; border-radius: 12px; } h2, p { margin: 0; } label { display: grid; gap: 10px; } select, input { max-width: 100%; min-height: 48px; padding: 10px; font: inherit; background: #263244; color: inherit; border: 1px solid #74818b; border-radius: 6px; } .source-option { display: grid; gap: 12px; }`],
  template: `
    <h2>{{ i18n.text('developer.photoSources') }}</h2><p>{{ i18n.text('developer.localOnly') }}</p>
    @if (sources(); as choices) {
      <div class="source-option"><label>{{ i18n.text('developer.source.previous') }}
        <select [(ngModel)]="previous" [disabled]="busy() || working()"><option value="">{{ i18n.text('developer.choosePhoto') }}</option>
          @for (photo of choices.previous; track photo.id) { <option [value]="photo.id">{{ i18n.date(photo.captured_at, 'medium') }} · {{ photo.width }} × {{ photo.height }}</option> }
        </select></label><button type="button" class="secondary" [disabled]="!previous || busy() || working()" (click)="choose('previous', previous)">{{ i18n.text('developer.usePrevious') }}</button>
      </div>
      <div class="source-option"><label>{{ i18n.text('developer.source.sample') }}
        <select [(ngModel)]="sample" [disabled]="busy() || working()"><option value="">{{ i18n.text('developer.choosePhoto') }}</option>
          @for (photo of choices.samples; track photo.id) { <option [value]="photo.id">{{ photo.id.startsWith('local:') ? photo.name : i18n.text('developer.sample.' + photo.id) }}</option> }
        </select></label><button type="button" class="secondary" [disabled]="!sample || busy() || working()" (click)="choose('sample', sample)">{{ i18n.text('developer.useSample') }}</button>
      </div>
      <label>{{ i18n.text('developer.source.imported') }}<input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="busy() || working()" (change)="importFile($event)"></label>
    }
    @if (working()) { <p role="status">{{ i18n.text('session.saving') }}</p> }
    @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
  `,
})
export class DeveloperPhotoSource implements OnInit {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  readonly busy = input(false);
  readonly selected = output<Photo>();
  readonly busyChange = output<boolean>();
  readonly sources = signal<TestPhotoSources | null>(null);
  readonly working = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  previous = ''; sample = '';
  async ngOnInit(): Promise<void> {
    try { this.sources.set(await this.api.testPhotoSources()); } catch (error) { this.error.set(message(error, 'developer.photoMissing')); }
  }
  choose(source: 'previous' | 'sample', id: string): void {
    void this.load(() => this.api.chooseTestPhoto(source, id, crypto.randomUUID()));
  }
  importFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) void this.load(() => this.api.importTestPhoto(file, crypto.randomUUID()));
  }
  private async load(action: () => Promise<Photo>): Promise<void> {
    if (this.busy() || this.working()) return;
    this.working.set(true); this.busyChange.emit(true); this.error.set(null);
    try { this.selected.emit(await action()); } catch (error) { this.error.set(message(error, 'developer.invalidImage')); }
    finally { this.working.set(false); this.busyChange.emit(false); }
  }
}
