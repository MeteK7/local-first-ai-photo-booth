import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { I18n, isUiMessage, legacyKey, UiMessage } from './i18n';

export interface Session {
  is_test?: boolean;
  cloud_deletion_pending?: boolean;
  qr_provider?: QRMode;
  id: string;
  state: 'active' | 'completed' | 'canceled';
  experience: Experience;
  multi_photo_plan?: CapturePlan | null;
  studio_directions?: CaptureDirections | null;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
}

export type Experience = 'single' | 'filmstrip';

export type StripLayout = 'vertical' | 'horizontal' | 'grid';

export interface SignatureStripPlan {
  experience: 'signature-strip';
  version: 1;
  count: number;
  layout: StripLayout;
}

export interface BetweenFramesPlan {
  experience: 'between-frames';
  version: 1;
  count: number;
  guided: boolean;
}

export interface MotionStudyPlan {
  experience: 'motion-study';
  version: 1;
  count: number;
  layout?: MotionStudyLayout;
}

export type MotionStudyLayout = 'contact-stack' | 'match-cut' | 'ascending-cut';

export interface MotionLayoutChoice {
  id: MotionStudyLayout;
  name: string;
  description: string;
  counts: number[];
  previews: Record<number, string>;
}

export interface StoryPlan {
  experience: 'mini-scene' | 'time-sculpture';
  version: 1;
  count: 4;
}

export type CreativePlan = BetweenFramesPlan | MotionStudyPlan | StoryPlan;
export type NewYearTemplate = 'midnight-memories' | 'fresh-chapter' | 'party-after-dark' | 'sparkle-season'
  | 'radiant-welcome' | 'hello-2027' | 'glittering-welcome' | 'welcome-celebration' | 'champagne-cheers' | 'new-years-eve'
  | 'burgundy-celebration' | 'retro-confetti' | 'aurora-celebration';

export interface NewYearPlan {
  experience: 'new-year';
  version: 1 | 2;
  template: NewYearTemplate;
  count: number;
}

export interface NewYearChoice {
  id: NewYearTemplate;
  default_plan: NewYearPlan;
  preview: string;
  preview_width?: number;
  preview_height?: number;
  size: string;
}

export interface BirthdayPlan { experience: 'birthday'; version: 1; template: string; count: 4; name: string; }
export interface BirthdayChoice { id: string; default_plan: BirthdayPlan; preview: string; }
export interface MixedPlan { experience: 'mixed'; version: 1; template: 'comic-heroes'; count: 4; }
export interface MixedChoice { id: string; default_plan: MixedPlan; preview: string; preview_width: number; preview_height: number; size: string; }
export type CapturePlan = MixedPlan | BirthdayPlan | SignatureStripPlan | CreativePlan | NewYearPlan;

export interface CaptureDirections {
  title: string;
  introduction: string;
  prompts: string[];
  first_countdown: number;
  next_countdown: number;
  transfer_note: string | null;
  manual_advance?: boolean;
  title_key?: string;
  introduction_key?: string;
  prompt_keys?: string[];
  transfer_key?: string | null;
}

export interface CompositionGeometry {
  size: string;
  width: number;
  height: number;
  frames: Record<number, [number, number, number, number][]>;
}

export interface MultiPhotoCatalog {
  default_plan: SignatureStripPlan;
  counts: number[];
  layouts: (CompositionGeometry & { id: StripLayout; name: string })[];
  motion_layouts?: MotionLayoutChoice[];
  mixed?: MixedChoice[];
  birthday?: BirthdayChoice[];
  new_year?: NewYearChoice[];
  creative?: {
    default_plan: CreativePlan;
    name: string;
    description: string;
    counts: number[];
    composition: CompositionGeometry;
  }[];
}

export interface Overview {
  username: string;
  database: string;
  camera: string;
  storage: string;
  sessions: Session[];
}

export type CameraMode = 'auto' | 'nikon' | 'logitech';
export type PrintCrop = 'start' | 'center' | 'end';
export interface PrinterSelection {
  mode: 'bordered' | 'borderless';
  media: string | null;
  quality: string | null;
  resolution: string | null;
  crop_x: PrintCrop;
  crop_y: PrintCrop;
}
export interface PrinterCapabilities {
  driver: string;
  paper: string;
  borderless: boolean;
  media: { id: string; label: string }[];
  quality: { id: string; label: string }[];
  resolution: { id: string; label: string }[];
  native_profile: boolean;
}
export interface PrinterSettingsView {
  printer: string | null;
  selection: PrinterSelection;
  capabilities: PrinterCapabilities | null;
  detail: string | null;
}

export interface CameraStatus {
  state: 'unavailable' | 'ready' | 'busy' | 'blocked';
  model?: string;
  battery_percent?: number;
  live_view: boolean;
  capture: boolean;
  detail?: string;
  messages?: UiMessage[];
  mode?: CameraMode;
  active_camera?: 'nikon' | 'logitech' | null;
}

export interface PhotoFile {
  source?: 'camera' | 'previous' | 'sample' | 'imported';
  id: string;
  byte_size: number;
  width: number;
  height: number;
}

export interface Photo extends PhotoFile {
  captured_at: string;
}

export interface Composition extends PhotoFile {
  fallback_reason?: string;
  messages?: UiMessage[];
}

export interface PhoneLink {
  url: string;
  qr_image: string;
  expires_at: string | null;
  provider?: QRMode;
}

export type QRMode = 'local' | 'google-drive';
export interface PhoneSettings { provider: QRMode; available: boolean; test_uploads_allowed: boolean; }
export interface DriveConnection {
  state: 'not-configured' | 'not-authorized' | 'authorizing' | 'authorized' | 'error';
  account: string | null; error: string | null; checked_at: string | null; authorization_url: string | null;
}
export interface QRSettings {
  mode: QRMode; changed_at: string | null; active_session: boolean; allow_test_uploads: boolean;
  developer_enabled: boolean; pending_cancellations: number; connection: DriveConnection;
}
export interface CloudPhoto {
  id: string; session_id: string; kind: PhotoResultKind; uploaded_at: string | null; created_at: string;
  age_days: number; byte_size: number; upload_status: string; cloud_state: string; sharing_status: string;
  desired_access: string; last_sync_at: string | null; restricted_at: string | null; deleted_at: string | null;
  outside_folder: boolean; is_test: boolean; local_exists: boolean; last_error: string | null;
}
export interface CloudPhotoPage { items: CloudPhoto[]; total: number; page: number; page_size: number; }
export type CloudAction = 'restrict' | 'delete' | 'refresh';
export interface QRBatch {
  id: string; action: CloudAction; count: number; processed: number; succeeded: number; failed: number; done: boolean;
}

export interface PrintJob {
  id: string;
  copies?: number;
  state: 'queued' | 'submitting' | 'submitted' | 'sent' | 'failed' | 'unknown';
  detail: string;
  messages?: UiMessage[];
}

export type PhotoResultKind = 'original' | 'filmstrip' | 'effect' | 'creative';

export interface CreativeResult {
  id: string;
  kind: 'creative' | 'effect';
  state: 'queued' | 'processing' | 'completed' | 'failed' | 'canceled';
  detail: string;
  messages?: UiMessage[];
}

export interface CreativeTreatment {
  variants?: { personalized_name: string; result: CreativeResult }[];
  personalized_name?: string;
  id: string;
  name: string;
  description: string;
  category?: 'treatment' | 'frame' | 'new-year-frame' | 'birthday-frame' | 'mixed-frame';
  result: CreativeResult | null;
  preview?: string | null;
  preview_width?: number | null;
  preview_height?: number | null;
}

export interface PreparedTreatment {
  treatment: string;
  result: CreativeResult;
}

export interface AIJob {
  id: string;
  kind: 'effect';
  state: 'queued' | 'processing' | 'completed' | 'failed' | 'interrupted' | 'canceled';
  theme_id: string;
  year?: number | null;
  provider: 'mock' | 'gemini' | 'local-crowd';
  messages: UiMessage[];
  deadline_at: string;
  aspect_ratio: '3:2' | '2:3';
}

export interface AICatalog {
  test_unlimited?: boolean;
  test_mode?: 'live' | 'replay' | 'simulate' | null;
  test_notice?: string | null;
  enabled: boolean;
  reason: string;
  provider: 'mock' | 'gemini';
  remaining: number;
  daily_remaining: number;
  consent_version: string;
  timeout_seconds: number;
  themes: { id: string; names: { en: string; tr: string }; thumbnail: string;
    processing?: 'local' | 'external';
    year_selection?: { min: number; max: number; default: number } }[];
  jobs: AIJob[];
}

export function portraitFirst(
  a: { preview_width?: number | null; preview_height?: number | null },
  b: { preview_width?: number | null; preview_height?: number | null },
): number {
  return Number((a.preview_width ?? 0) > (a.preview_height ?? 0))
    - Number((b.preview_width ?? 0) > (b.preview_height ?? 0));
}

interface FilmstripProgress {
  captured: number;
  required: number;
  result: Composition | null;
}

const photos = '/api/sessions/current/photos';

export function message(error: unknown, fallback: string): UiMessage[] {
  if (error instanceof HttpErrorResponse) {
    const messages = error.error?.messages;
    if (Array.isArray(messages) && messages.length && messages.every(isUiMessage)) return messages;
    const legacy = error.error?.detail;
    if (typeof legacy === 'string') return [{ key: legacyKey(legacy) ?? fallback }];
  } else if (error instanceof Error) {
    return [{ key: legacyKey(error.message) ?? fallback }];
  }
  return [{ key: fallback }];
}

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(I18n);

  start(experience: Experience, multiPhotoPlan?: CapturePlan) {
    return firstValueFrom(this.http.post<Session>('/api/sessions', {
      experience, multi_photo_plan: multiPhotoPlan, locale: this.i18n.locale(),
    }));
  }
  multiPhotoCatalog() {
    return firstValueFrom(this.http.get<MultiPhotoCatalog>('/api/sessions/multi-photo-studio'));
  }
  current() { return firstValueFrom(this.http.get<Session | null>('/api/sessions/current')); }
  finish(state: 'completed' | 'canceled', finalImage?: { id: string; kind: PhotoResultKind } | null) {
    return firstValueFrom(this.http.post<Session>('/api/sessions/current/finish', {
      state, locale: this.i18n.locale(),
      ...(finalImage ? { final_asset_id: finalImage.id, final_asset_kind: finalImage.kind } : {}),
    }));
  }
  camera() { return firstValueFrom(this.http.get<CameraStatus>('/api/camera/status')); }
  cameraSettings() { return firstValueFrom(this.http.get<CameraStatus>('/api/admin/camera/settings')); }
  setCameraMode(mode: CameraMode) {
    return firstValueFrom(this.http.put<CameraStatus>('/api/admin/camera/settings', { mode }));
  }
  printerSettings() { return firstValueFrom(this.http.get<PrinterSettingsView>('/api/admin/printer/settings')); }
  printerOptions(selection: PrinterSelection) {
    return firstValueFrom(this.http.post<PrinterCapabilities>('/api/admin/printer/options', selection));
  }
  savePrinterSettings(selection: PrinterSelection) {
    return firstValueFrom(this.http.put<PrinterSelection>('/api/admin/printer/settings', selection));
  }
  liveView() { return firstValueFrom(this.http.get(`${photos}/live-view`, { responseType: 'blob' })); }
  latestPhoto() { return firstValueFrom(this.http.get<Photo | null>(`${photos}/latest`)); }
  capture(requestId: string, slot?: number) {
    return firstValueFrom(this.http.post<Photo>(photos, { request_id: requestId, slot }));
  }
  filmstrip() { return firstValueFrom(this.http.get<FilmstripProgress>(`${photos}/filmstrip`)); }
  birthdayName(name: string) { return firstValueFrom(this.http.patch<BirthdayPlan>(`${photos}/birthday`, {name})); }
  birthdayPreview() { return firstValueFrom(this.http.post(`${photos}/birthday/preview`, {}, {responseType: 'blob'})); }
  composeFilmstrip() {
    return firstValueFrom(this.http.post<Composition>(`${photos}/filmstrip`, { locale: this.i18n.locale() }));
  }
  phoneSettings() {
    return firstValueFrom(this.http.get<PhoneSettings>(`${photos}/phone-links/settings`));
  }
  createPhoneLink(assetId: string, kind: PhotoResultKind, driveConsent = false) {
    return firstValueFrom(this.http.post<PhoneLink>(`${photos}/phone-links`, {
      asset_id: assetId, kind, ...(driveConsent ? { drive_consent: true } : {}),
    }));
  }
  printStatus(assetId: string, kind: PhotoResultKind) {
    const params = { asset_id: assetId, kind };
    return firstValueFrom(this.http.get<PrintJob | null>(`${photos}/print-jobs`, { params }));
  }
  print(assetId: string, kind: PhotoResultKind, copies = 1, previous?: PrintJob) {
    return firstValueFrom(this.http.post<PrintJob>(`${photos}/print-jobs`, {
      asset_id: assetId, kind,
      ...(copies !== 1 ? { copies } : {}),
      ...(previous ? { after_job_id: previous.id, confirmed_uncertain: previous.state === 'unknown' } : {}),
    }));
  }
  studio(photo: PhotoFile) {
    return firstValueFrom(this.http.get<CreativeTreatment[]>(`${photos}/creative`, { params: { asset_id: photo.id } }));
  }
  applyTreatment(photo: PhotoFile, treatment: string, name?: string) {
    return firstValueFrom(this.http.post<CreativeResult>(`${photos}/creative`, {
      asset_id: photo.id, treatment, locale: this.i18n.locale(), ...(name === undefined ? {} : { name }),
    }));
  }
  prepareTreatments(photo: PhotoFile, category: NonNullable<CreativeTreatment['category']>) {
    return firstValueFrom(this.http.post<PreparedTreatment[]>(`${photos}/creative/prepare`, {
      asset_id: photo.id, category, locale: this.i18n.locale(),
    }));
  }
  aiCatalog(photo: PhotoFile) {
    return firstValueFrom(this.http.get<AICatalog>(`${photos}/ai`, {
      params: { asset_id: photo.id },
    }).pipe(timeout(8000)));
  }
  generateAI(photo: PhotoFile, themeId: string, requestId: string, consentVersion: string,
             outputFormat: 'auto' | '3:2' | '2:3', consentProvider: 'mock' | 'gemini', year?: number) {
    return firstValueFrom(this.http.post<AIJob>(`${photos}/ai`, {
      asset_id: photo.id, theme_id: themeId, request_id: requestId,
      consent: true, consent_version: consentVersion, consent_provider: consentProvider, output_format: outputFormat,
      locale: this.i18n.locale(),
      ...(year === undefined ? {} : { year }),
    }).pipe(timeout(8000)));
  }
  aiStatus(id: string) {
    return firstValueFrom(this.http.get<AIJob>(`${photos}/ai/jobs/${id}`).pipe(timeout(8000)));
  }
  aiUrl(id: string, action: 'preview' | 'download') {
    return `${photos}/ai/${id}/${action}`;
  }
  creativeUrl(result: CreativeResult, action: 'preview' | 'download') {
    const route = result.kind === 'effect' ? 'ai' : 'creative';
    return `${photos}/${route}/${result.id}/${action}`;
  }
  photoUrl(photo: PhotoFile, action: 'preview' | 'download', experience: Experience) {
    const base = experience === 'filmstrip' ? `${photos}/filmstrip` : photos;
    return `${base}/${photo.id}/${action}`;
  }
  overview() { return firstValueFrom(this.http.get<Overview>('/api/admin/overview')); }
  login(username: string, password: string) {
    return firstValueFrom(this.http.post('/api/admin/login', { username, password }));
  }
  logout() { return firstValueFrom(this.http.post('/api/admin/logout', {})); }
  developerStatus() { return firstValueFrom(this.http.get<DeveloperStatus>('/api/developer/status')); }
  developerAdmin() { return firstValueFrom(this.http.get<DeveloperAdmin>('/api/admin/developer')); }
  setDeveloper(enabled: boolean, real_printing?: boolean) {
    return firstValueFrom(this.http.put<DeveloperAdmin>('/api/admin/developer', { enabled, real_printing }));
  }
  resetLiveTestQuota() {
    return firstValueFrom(this.http.post<DeveloperAdmin>('/api/admin/developer/live-quota/reset', {}));
  }
  testPhotoSources() { return firstValueFrom(this.http.get<TestPhotoSources>('/api/sessions/current/developer/photos')); }
  chooseTestPhoto(source: 'previous' | 'sample', id: string, requestId: string) {
    return firstValueFrom(this.http.post<Photo>('/api/sessions/current/developer/photos', {
      request_id: requestId, source, photo_id: source === 'previous' ? id : null, sample: source === 'sample' ? id : null,
    }));
  }
  importTestPhoto(file: File, requestId: string) {
    return firstValueFrom(this.http.post<Photo>(`/api/sessions/current/developer/import?request_id=${encodeURIComponent(requestId)}`, file));
  }
  saveReplay(jobId: string) { return firstValueFrom(this.http.post(`/api/admin/developer/replay/${jobId}`, {})); }
  clearReplay() { return firstValueFrom(this.http.delete('/api/admin/developer/replay')); }
}

export interface DeveloperStatus {
  enabled: boolean; expires_at: string | null; pending_off: boolean; mode: 'live' | 'replay' | 'simulate';
}
export interface DeveloperAdmin extends DeveloperStatus {
  active_session: boolean; real_printing: boolean; delay: number; outcome: string; allow_live: boolean;
  live_daily_cap: number; live_daily_remaining: number; replay_entries: number; samples_folder: string; prints_folder: string;
  replay_results: { id: string; theme: string; model: string; prompt_version: string }[];
}
export interface TestPhotoSources {
  previous: { id: string; captured_at: string; width: number; height: number }[];
  samples: { id: string; name: string }[];
}
