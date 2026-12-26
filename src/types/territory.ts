export type ActivityType = 'walk' | 'run' | 'cycle' | 'other';

export type MapStyleType = 'roadmap' | 'terrain' | 'satellite' | 'hybrid';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface TrackPoint extends LatLngPoint {
  timestamp: number;
  accuracy?: number;
  heading?: number | null;
  speed?: number | null;
}

export interface Territory {
  id: string;
  name: string;
  activity: ActivityType;
  color: string;
  polygon: LatLngPoint[];
  centroid: LatLngPoint;
  areaM2: number;
  perimeterM: number;
  durationMs: number;
  createdAt: number;
  closureMethod: 'auto-proximity' | 'auto-intersection' | 'manual';
  notes?: string;
}

export interface ActiveSession {
  id: string;
  activity: ActivityType;
  color: string;
  startedAt: number;
  trail: TrackPoint[];
  distanceM: number;
  source: 'gps' | 'simulated' | 'tap';
}

export interface AppSettings {
  alwaysOnLocation: boolean;
  followUser: boolean;
  autoCloseLoops: boolean;
  snapRadiusM: number;
  minAccuracyM: number;
  mapType: MapStyleType;
  preferredActivity: ActivityType;
  preferredColor: string;
}

export const TERRITORY_COLORS: { name: string; hex: string }[] = [
  { name: 'Emerald', hex: '#0E9F6E' },
  { name: 'Cobalt', hex: '#2563EB' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Crimson', hex: '#DC2626' },
  { name: 'Teal', hex: '#0891B2' },
  { name: 'Plum', hex: '#7C3AED' },
];

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  walk: 'Walk',
  run: 'Run',
  cycle: 'Cycle',
  other: 'Other',
};

export const DEFAULT_SETTINGS: AppSettings = {
  alwaysOnLocation: true,
  followUser: true,
  autoCloseLoops: true,
  snapRadiusM: 20,
  minAccuracyM: 45,
  mapType: 'roadmap',
  preferredActivity: 'walk',
  preferredColor: TERRITORY_COLORS[0].hex,
};
