import type { QualityMode } from '../core/qualityGovernor';

export type Graphics = QualityMode;

export interface Settings {
  /** Volumes run from 0 to 1. */
  master: number;
  music: number;
  effects: number;
  graphics: Graphics;
}

export type SettingId = keyof Settings;

/** The rows of the settings panel, top to bottom. */
export const SETTING_ROWS: readonly { id: SettingId; label: string }[] = [
  { id: 'master', label: 'Master volume' },
  { id: 'music', label: 'Music volume' },
  { id: 'effects', label: 'Effects volume' },
  { id: 'graphics', label: 'Graphics' },
];

const GRAPHICS: readonly Graphics[] = ['auto', 'high', 'low'];
const GRAPHICS_NAMES: Record<Graphics, string> = { auto: 'Auto', high: 'High', low: 'Low' };
const STORAGE_KEY = 'slamwave.settings';

/** The part of `localStorage` this needs, so tests can pass a stand-in. */
export type SettingsStore = Pick<Storage, 'getItem' | 'setItem'>;

export function defaultSettings(): Settings {
  return { master: 1, music: 1, effects: 1, graphics: 'auto' };
}

/**
 * Moves one setting a step up or down. Volumes stop at either end; graphics goes round.
 *
 * @returns the changed settings, leaving the ones given as they were
 */
export function adjust(settings: Settings, id: SettingId, direction: 1 | -1): Settings {
  if (id === 'graphics') {
    const next = GRAPHICS.indexOf(settings.graphics) + direction + GRAPHICS.length;
    return { ...settings, graphics: GRAPHICS[next % GRAPHICS.length] };
  }
  // Counted in whole tenths, so stepping up and down many times never drifts off them.
  const tenths = Math.round(settings[id] * 10) + direction;
  return { ...settings, [id]: Math.max(0, Math.min(10, tenths)) / 10 };
}

/** The value of one setting as the panel shows it. */
export function describeSetting(settings: Settings, id: SettingId): string {
  if (id === 'graphics') return GRAPHICS_NAMES[settings.graphics];
  return `${Math.round(settings[id] * 100)}%`;
}

function volume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !(value >= 0 && value <= 1)) return fallback;
  return Math.round(value * 10) / 10;
}

/** Reads the saved settings. Anything missing, damaged or out of range keeps its default. */
export function loadSettings(store: SettingsStore): Settings {
  const settings = defaultSettings();
  try {
    const saved: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null) return settings;
    const fields = saved as Record<string, unknown>;
    settings.master = volume(fields.master, settings.master);
    settings.music = volume(fields.music, settings.music);
    settings.effects = volume(fields.effects, settings.effects);
    const graphics = GRAPHICS.find((mode) => mode === fields.graphics);
    if (graphics) settings.graphics = graphics;
  } catch {
    // Unreadable storage is treated like nothing saved.
  }
  return settings;
}

export function saveSettings(store: SettingsStore, settings: Settings): void {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be full or switched off. The settings still hold until the page is closed.
  }
}
