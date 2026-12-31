import { Component, input } from '@angular/core';

@Component({
  selector: 'app-report-icon',
  styles: [':host { display: inline-flex; width: 20px; height: 20px; flex-shrink: 0; } svg { width: 100%; height: 100%; }'],
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path [attr.d]="paths[name()] || paths['image']" /></svg>`,
})
export class ReportIcon {
  readonly name = input('image');
  protected readonly paths: Record<string, string> = {
    database: 'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 6v12a9 3 0 0 0 18 0V6 M3 12a9 3 0 0 0 18 0',
    settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',
    shield: 'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7z M8 12l3 3 5-6',
    customers: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    photography: 'M14.5 4h-5L7 7H3v13h18V7h-4z M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
    completed: 'M21 11.1V12a9 9 0 1 1-5.3-8.2 M21 4 12 13l-3-3',
    rate: 'M3 18V6 M3 18h18 M6 14l5-5 4 3 6-8 M17 4h4v4',
    calendar: 'M4 5h16v16H4z M16 3v4 M8 3v4 M4 10h16 M8 14h2 M14 14h2 M8 17h2',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l-3 2',
    search: 'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15 M16 16l5 5',
    copy: 'M9 9h11v12H9z M15 5V2H3v13h3',
    close: 'M6 6l12 12 M18 6 6 18',
    chevron: 'M9 5l7 7-7 7',
    retakes: 'M20 7V3l-4 4 M4 17v4l4-4 M19 7a8 8 0 0 0-13-1 M5 17a8 8 0 0 0 13 1',
    image: 'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M15 7h.01',
    ai: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z M20 2v4 M18 4h4',
    printing: 'M7 8V3h10v5 M6 17H3V9h18v8h-3 M7 14h10v7H7z M17 11h.01',
    qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M13 13h4v4h4v4h-4 M13 21v-4 M21 13v1',
    cloud: 'M7 17H5a4 4 0 0 1-.7-7.9 7 7 0 0 1 13.4 0A4 4 0 0 1 19 17h-2 M12 21V11 M8 15l4-4 4 4',
  };
}
