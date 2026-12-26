import {
  DEFAULT_SETTINGS,
  type ActiveSession,
  type AppSettings,
  type Territory,
} from '../types/territory';

const KEYS = {
  territories: 'loopmark_territories_v1',
  session: 'loopmark_active_session_v1',
  settings: 'loopmark_settings_v1',
};

export function loadTerritories(): Territory[] {
  try {
    const raw = localStorage.getItem(KEYS.territories);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTerritories(territories: Territory[]): void {
  try {
    localStorage.setItem(KEYS.territories, JSON.stringify(territories));
  } catch {
    // Storage quota exceeded or unavailable
  }
}

export function loadActiveSession(): ActiveSession | null {
  try {
    const raw = localStorage.getItem(KEYS.session);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.trail)) return null;
    return parsed as ActiveSession;
  } catch {
    return null;
  }
}

export function saveActiveSession(session: ActiveSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(KEYS.session);
    } else {
      localStorage.setItem(KEYS.session, JSON.stringify(session));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
