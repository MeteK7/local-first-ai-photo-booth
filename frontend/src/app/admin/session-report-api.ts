import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';

export type SessionStatus = 'active' | 'completed' | 'canceled' | 'expired';
export type ReportPeriod = 'today' | 'yesterday' | 'last7' | 'last30' | 'month' | 'all' | 'custom';
export type ReportExperience = 'single' | 'filmstrip';
export interface ThemeLabel {
  parts: { key?: string; en?: string; tr?: string }[];
  source: 'template' | 'selected' | 'requested' | 'unavailable';
  year?: number | null;
}
export interface SessionHistoryRow {
  id: string; started_at: string; experience: ReportExperience; theme: ThemeLabel;
  captures: number; status: SessionStatus;
}
export interface SessionReport {
  timezone: string; updated_at: string; from_date: string | null; to_date_exclusive: string | null;
  experiences: ReportExperience[];
  summary: { sessions: number; captures: number; single_captures: number; multi_captures: number;
    completed: number; completion_rate: number | null };
  hourly: { hour: number; sessions: number }[];
  peak_hours: number[]; peak_count: number;
  history: { items: SessionHistoryRow[]; page: number; pages: number; page_size: number; total: number };
}
export interface ReportFilters {
  period: ReportPeriod; from_date?: string; to_date?: string; q: string;
  status: 'all' | SessionStatus; experience: 'all' | ReportExperience; page: number; page_size: number;
}
export type OutcomeState = 'successful' | 'failed' | 'pending' | 'mixed' | 'not_requested' | 'unavailable'
  | 'job_submitted' | 'link_created' | 'unknown' | 'canceled';
export interface SessionDetail extends SessionHistoryRow {
  duration_seconds: number; duration_is_limit: boolean; interface_locale: 'en' | 'tr' | null;
  retakes: number; final_images: number | null; known_final_images: number;
  outcomes: Record<'photography' | 'ai' | 'printing' | 'qr' | 'cloud', { state: OutcomeState; counts: Record<string, number> }>;
  timezone: string;
}

@Injectable({ providedIn: 'root' })
export class SessionReportApi {
  private readonly http = inject(HttpClient);
  report(filters: ReportFilters) {
    const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined && value !== ''));
    return firstValueFrom(this.http.get<SessionReport>('/api/admin/sessions', { params }).pipe(timeout(15000)));
  }
  detail(id: string) {
    return firstValueFrom(this.http.get<SessionDetail>(`/api/admin/sessions/${encodeURIComponent(id)}`).pipe(timeout(15000)));
  }
}
