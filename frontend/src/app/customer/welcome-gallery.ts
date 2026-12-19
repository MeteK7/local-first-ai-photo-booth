import { afterNextRender, Component, computed, DestroyRef, DOCUMENT, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { I18n } from '../shared/i18n';

interface Sample { id: string; asset: string; name: string; caption: string; }
interface Card { slot: number; rank: number; sample: Sample; }
interface LanePhoto { id: number; sample: Sample; top: number; left: number; }
interface Motion { animation: Animation; laneId?: number; }

// Curated, already bundled examples. Homepage playback never opens a customer session.
const samples: readonly Sample[] = [
  { id: 'astronaut', asset: 'astronaut', name: 'ai.entry.example.astronaut', caption: 'welcome.gallery.caption.astronaut' },
  { id: 'superhero', asset: 'entry-superhero', name: 'ai.entry.example.superhero', caption: 'welcome.gallery.caption.superhero' },
  { id: 'crowd-portrait', asset: 'crowd-portrait', name: 'welcome.gallery.name.crowd', caption: 'welcome.gallery.caption.crowd' },
  { id: 'limited-edition', asset: 'limited-edition-en', name: 'welcome.gallery.name.limited', caption: 'welcome.gallery.caption.limited' },
  { id: 'coffee-adventure', asset: 'coffee-adventure', name: 'welcome.gallery.name.coffeeAdventure', caption: 'welcome.gallery.caption.coffeeAdventure' },
  { id: 'tiny-world', asset: 'tiny-world', name: 'welcome.gallery.name.tinyWorld', caption: 'welcome.gallery.caption.tinyWorld' },
];
const frontPose = 'translate(0px,0px) rotate(-2deg) scale(1)';
const middlePose = 'translate(0px,0px) rotate(7.5deg) scale(1)';
const backPose = 'translate(0px,0px) rotate(-8.5deg) scale(1)';
const random = (min: number, max: number): number => min + Math.random() * (max - min);
const pose = (x: number, y: number, angle: number, scale = 1): string =>
  `translate(${x}px,${y}px) rotate(${angle}deg) scale(${scale})`;

@Component({
  selector: 'app-welcome-gallery',
  styleUrl: './welcome-gallery.css',
  template: `
    <aside class="sample-lane" [attr.aria-label]="i18n.text('welcome.gallery.lane')">
      @for (photo of lanePhotos(); track photo.id) {
        <button class="lane-photo" type="button" [attr.data-lane-id]="photo.id"
          [style.top.%]="photo.top" [style.left.%]="photo.left"
          [attr.aria-label]="i18n.text('welcome.gallery.show', { name: i18n.text(photo.sample.name) })"
          [disabled]="shuffling()" (click)="shuffle(photo.sample)"
          (pointerenter)="holdLane(photo.id, true)" (pointerleave)="holdLane(photo.id, false)"
          (focus)="holdLane(photo.id, true)" (blur)="holdLane(photo.id, false)">
          <img [src]="source(photo.sample)" alt="" width="100" height="150" (error)="imageFailed(photo.sample)">
        </button>
      }
    </aside>
    <section class="gallery-main" [attr.aria-label]="i18n.text('welcome.gallery.title')" aria-describedby="welcome-gallery-disclosure">
      <div class="deck-stage">
        <div #stack class="photo-stack" [attr.data-phase]="phase()">
          @for (card of cards(); track card.slot) {
            <article class="sample-card" [class.is-front]="card.rank === 0" [class.is-middle]="card.rank === 1"
              [class.is-back]="card.rank === 2" [attr.data-slot]="card.slot" [attr.aria-hidden]="card.rank !== 0">
              @if (!failedImages().has(card.sample.id)) {
                <img class="sample-wash" [src]="source(card.sample)" alt="" aria-hidden="true">
                <img class="sample-photo" [src]="source(card.sample)" [alt]="i18n.text(card.sample.name)"
                  width="828" height="1242" (error)="imageFailed(card.sample)">
              } @else { <span class="sample-unavailable">{{ i18n.text('ai.entry.exampleUnavailable') }}</span> }
              <div class="sample-caption">
                <strong>{{ i18n.text(card.sample.name) }}</strong><small>{{ i18n.text(card.sample.caption) }}</small>
              </div>
            </article>
          }
        </div>
      </div>
      <div class="gallery-controls">
        <span class="gallery-label">{{ i18n.text('welcome.gallery.title') }}</span>
        <div class="gallery-buttons">
          <button type="button" class="gallery-control" [disabled]="reducedMotion()" [attr.aria-pressed]="!playing()"
            (click)="togglePlayback()">{{ i18n.text(reducedMotion() ? 'welcome.gallery.motionPaused' : playing() ? 'welcome.gallery.pause' : 'welcome.gallery.play') }}</button>
          <button type="button" class="gallery-control" [disabled]="shuffling() || availableSamples().length < 2"
            (click)="shuffle()">{{ i18n.text('welcome.gallery.shuffle') }}</button>
        </div>
      </div>
      <p id="welcome-gallery-disclosure" class="gallery-disclosure">{{ i18n.text('welcome.gallery.disclosure') }}</p>
      <span class="gallery-announcement" role="status">{{ announcement() ? i18n.text(announcement()) : '' }}</span>
    </section>
  `,
})
export class WelcomeGallery {
  protected readonly i18n = inject(I18n);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stack = viewChild.required<ElementRef<HTMLElement>>('stack');
  readonly cards = signal<Card[]>(samples.slice(0, 3).map((sample, slot) => ({ slot, rank: slot, sample })));
  readonly lanePhotos = signal<LanePhoto[]>([]);
  readonly failedImages = signal(new Set<string>());
  readonly availableSamples = computed(() => samples.filter(sample => !this.failedImages().has(sample.id)));
  readonly playing = signal(false);
  readonly reducedMotion = signal(false);
  readonly shuffling = signal(false);
  readonly phase = signal<'idle' | 'anticipating' | 'shuffling'>('idle');
  readonly announcement = signal('');
  private readonly motions = new Set<Motion>();
  private readonly heldPhotos = new Set<number>();
  private readonly deckBag: Sample[] = [];
  private readonly laneBag: Sample[] = [];
  private deckWait = random(2100, 3000);
  private laneWait = 250;
  private laneId = 0;
  private manualShuffle = false;

  constructor() {
    afterNextRender(() => {
      const window = this.document.defaultView;
      if (!window) return;
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion.set(media.matches);
      this.playing.set(!media.matches);
      const onMotionChange = () => {
        this.reducedMotion.set(media.matches);
        if (media.matches) {
          this.playing.set(false);
          // Finish at a stable centered pose if the preference changes mid-shuffle.
          for (const { animation } of this.motions) animation.finish();
        }
      };
      media.addEventListener('change', onMotionChange);
      this.document.addEventListener('visibilitychange', this.syncPlayback);
      let last = window.performance.now();
      const timer = window.setInterval(() => {
        const now = window.performance.now();
        const elapsed = Math.min(now - last, 180);
        last = now;
        this.tick(elapsed);
      }, 60);
      this.destroyRef.onDestroy(() => {
        window.clearInterval(timer);
        media.removeEventListener('change', onMotionChange);
        this.document.removeEventListener('visibilitychange', this.syncPlayback);
        for (const { animation } of this.motions) animation.cancel();
        this.motions.clear();
      });
    });
  }

  source(sample: Sample): string {
    const asset = sample.id === 'limited-edition' ? `limited-edition-${this.i18n.locale()}` : sample.asset;
    return `/assets/ai-examples/${asset}.webp`;
  }

  imageFailed(sample: Sample): void {
    this.failedImages.update(failed => new Set(failed).add(sample.id));
    this.lanePhotos.update(photos => photos.filter(photo => photo.sample.id !== sample.id));
  }

  togglePlayback(): void {
    if (this.reducedMotion()) return;
    this.playing.update(playing => !playing);
    this.syncPlayback();
  }

  holdLane(id: number, held: boolean): void {
    if (held) this.heldPhotos.add(id); else this.heldPhotos.delete(id);
    this.syncPlayback();
  }

  async shuffle(selected?: Sample): Promise<void> {
    const ordered = [...this.cards()].sort((a, b) => a.rank - b.rank);
    if (this.shuffling() || this.availableSamples().length < 2 || selected?.id === ordered[0].sample.id) return;
    this.shuffling.set(true);
    this.manualShuffle = !this.playing();
    if (selected) {
      this.cards.update(cards => cards.map(card => card.rank === 1 ? { ...card, sample: selected } : card));
      ordered[1] = { ...ordered[1], sample: selected };
      await this.rendered();
    }
    if (this.destroyRef.destroyed) return;
    const stack = this.stack().nativeElement;
    const [out, incoming, rear] = ordered.map(card => stack.querySelector<HTMLElement>(`[data-slot="${card.slot}"]`)!);
    const sign = Math.random() < .5 ? -1 : 1;
    // The reviewed version uses the stronger 1.3 shuffle setting.
    const rotation = random(1.6, 3.1) * 1.3;
    this.phase.set('anticipating');
    const anticipation = this.animate(stack, [
      { transform: 'none' }, { transform: pose(-3 * sign, 1, -rotation) },
      { transform: pose(4 * sign, -1, rotation * .7) }, { transform: pose(-2 * sign, 0, -rotation * .5) },
      { transform: pose(2 * sign, -2, rotation * .3) }, { transform: 'none' },
    ], random(520, 740), 'ease-in-out');
    const fan = this.animate(rear, [
      { transform: backPose }, { transform: pose(-18 * sign * 1.3, -15, -10 * sign, .96) }, { transform: backPose },
    ], 650);
    await Promise.all([this.finished(anticipation), this.finished(fan)]);
    if (this.destroyRef.destroyed) return;
    this.phase.set('shuffling');
    const peak = pose(stack.clientWidth * .31 * 1.3 * sign, -23, sign * random(13, 20), 1.025);
    const outgoing = this.animate(out, [{ transform: frontPose }, { transform: peak }], 390, 'cubic-bezier(.3,0,.7,.4)', 'forwards');
    const arriving = this.animate(incoming, [
      { transform: middlePose }, { transform: pose(-8 * sign, -16, -5 * sign, 1.025) }, { transform: frontPose },
    ], 760, 'cubic-bezier(.18,.8,.26,1)', 'forwards');
    const restacking = this.animate(rear, [
      { transform: backPose }, { transform: pose(8, -13, 8, .97) }, { transform: middlePose },
    ], 720, 'ease-in-out', 'forwards');
    await this.finished(outgoing);
    if (this.destroyRef.destroyed) return;
    out.style.zIndex = '0';
    const tuck = this.animate(out, [
      { transform: peak }, { transform: pose(sign * 8, 8, sign * 7, .93) }, { transform: backPose },
    ], 390, 'cubic-bezier(.22,.75,.24,1)', 'forwards');
    await Promise.all([this.finished(tuck), this.finished(arriving), this.finished(restacking)]);
    if (this.destroyRef.destroyed) return;
    const nextSample = this.draw(this.deckBag, [ordered[1].sample.id, ordered[2].sample.id]);
    this.cards.set([
      { ...ordered[1], rank: 0 }, { ...ordered[2], rank: 1 }, { ...ordered[0], rank: 2, sample: nextSample },
    ]);
    await this.rendered();
    if (this.destroyRef.destroyed) return;
    for (const animation of [outgoing, arriving, restacking, tuck]) animation?.cancel();
    out.style.zIndex = '';
    this.phase.set('idle');
    this.shuffling.set(false);
    if (this.manualShuffle || selected) this.announcement.set(ordered[1].sample.name);
    this.manualShuffle = false;
    this.deckWait = random(3800, 6400);
  }

  private draw(bag: Sample[], excluded: string[]): Sample {
    const available = this.availableSamples();
    if (!bag.some(sample => !excluded.includes(sample.id) && available.includes(sample))) {
      bag.length = 0;
      bag.push(...available.filter(sample => !excluded.includes(sample.id)));
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random(0, i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    while (bag.length) {
      const sample = bag.pop()!;
      if (available.includes(sample) && !excluded.includes(sample.id)) return sample;
    }
    return available.find(sample => !excluded.includes(sample.id)) ?? available[0] ?? samples[0];
  }

  private tick(elapsed: number): void {
    this.syncPlayback();
    if (this.document.hidden || !this.playing()) return;
    if (!this.shuffling()) {
      this.deckWait -= elapsed;
      if (this.deckWait <= 0) void this.shuffle();
    }
    if (this.reducedMotion()) return;
    this.laneWait -= elapsed;
    if (this.laneWait <= 0) {
      this.popPhoto();
      this.laneWait = random(845, 1885);
    }
  }

  private popPhoto(): void {
    if (this.lanePhotos().length >= 3 || !this.availableSamples().length) return;
    const current = this.cards().find(card => card.rank === 0)!;
    const photo: LanePhoto = { id: ++this.laneId, sample: this.draw(this.laneBag, [current.sample.id]), top: random(13, 68), left: random(4, 9) };
    this.lanePhotos.update(photos => [...photos, photo]);
    afterNextRender(() => {
      const element = this.host.nativeElement.querySelector<HTMLElement>(`[data-lane-id="${photo.id}"]`);
      if (!element || this.destroyRef.destroyed) return;
      const x = random(14, 35) * (Math.random() < .5 ? -1 : 1) * 1.3;
      const y = random(-40, 40), angle = random(-12, 12), drift = random(-3, 4);
      const animation = this.animate(element, [
        { transform: pose(-x, y, angle * 1.4, .2), opacity: 0, offset: 0 },
        { transform: pose(x * .17, -12, angle, 1.045), opacity: 1, offset: .15 },
        { transform: pose(0, 0, angle, .98), opacity: 1, offset: .25 },
        { transform: pose(drift, -4, angle + drift), opacity: 1, offset: .68 },
        { transform: pose(-x * .15, 5, angle - drift, .96), opacity: 1, offset: .78 },
        { transform: pose(-x, y * .5, angle * 1.7, .18), opacity: 0, offset: 1 },
      ], random(3300, 5300), 'cubic-bezier(.2,.7,.25,1)', 'forwards', photo.id);
      void this.finished(animation).then(() => {
        if (this.destroyRef.destroyed) return;
        this.lanePhotos.update(photos => photos.filter(item => item.id !== photo.id));
        this.heldPhotos.delete(photo.id);
        animation?.cancel();
      });
    }, { injector: this.injector });
  }

  private animate(element: HTMLElement, frames: Keyframe[], duration: number,
    easing = 'cubic-bezier(.2,.8,.25,1)', fill: FillMode = 'none', laneId?: number): Animation | undefined {
    if (this.reducedMotion() || !element.animate) return undefined;
    const animation = element.animate(frames, { duration, easing, fill });
    const motion = { animation, laneId };
    this.motions.add(motion);
    void animation.finished.catch(() => {}).finally(() => this.motions.delete(motion));
    this.syncPlayback();
    return animation;
  }

  private readonly syncPlayback = (): void => {
    for (const { animation, laneId } of this.motions) {
      if (animation.playState === 'finished' || animation.playState === 'idle') continue;
      const allowed = !this.document.hidden && (this.playing() || (laneId === undefined && this.manualShuffle)) &&
        (laneId === undefined || !this.heldPhotos.has(laneId));
      if (allowed && animation.playState === 'paused') animation.play();
      if (!allowed && animation.playState === 'running') animation.pause();
    }
  };

  private async finished(animation?: Animation): Promise<void> {
    try { await animation?.finished; } catch { /* Route changes cancel in-flight motion. */ }
  }

  private rendered(): Promise<void> {
    return new Promise(resolve => afterNextRender(resolve, { injector: this.injector }));
  }
}
