export type AdminSection = 'overview' | 'sessions' | 'devices' | 'delivery' | 'maintenance';

export const adminSections: { id: AdminSection; icon: string }[] = [
  { id: 'overview', icon: 'completed' },
  { id: 'sessions', icon: 'customers' },
  { id: 'devices', icon: 'photography' },
  { id: 'delivery', icon: 'qr' },
  { id: 'maintenance', icon: 'settings' },
];
