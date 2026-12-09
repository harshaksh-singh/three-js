import { describe, expect, it } from 'vitest';
import {
  SETTING_ROWS,
  adjust,
  defaultSettings,
  describeSetting,
  loadSettings,
  saveSettings,
  type Settings,
  type SettingsStore,
} from '../../src/ui/settings';

/** A stand-in for the browser's storage. */
function memoryStore(
  initial: Record<string, string> = {},
): SettingsStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

function saved(value: unknown): SettingsStore {
  return memoryStore({ 'slamwave.settings': JSON.stringify(value) });
}

describe('the settings', () => {
  it('start with everything at full volume and graphics on auto', () => {
    expect(defaultSettings()).toEqual({ master: 1, music: 1, effects: 1, graphics: 'auto' });
  });

  it('have a row for every setting', () => {
    expect(SETTING_ROWS.map((row) => row.id).sort()).toEqual(Object.keys(defaultSettings()).sort());
  });

  it('change a volume a tenth at a time', () => {
    const quieter = adjust(defaultSettings(), 'music', -1);
    expect(quieter.music).toBe(0.9);
    expect(quieter.master).toBe(1);
    expect(adjust(quieter, 'music', 1).music).toBe(1);
  });

  it('stop a volume at silent and at full', () => {
    let settings = defaultSettings();
    expect(adjust(settings, 'master', 1).master).toBe(1);
    for (let n = 0; n < 15; n++) settings = adjust(settings, 'master', -1);
    expect(settings.master).toBe(0);
    for (let n = 0; n < 15; n++) settings = adjust(settings, 'master', 1);
    expect(settings.master).toBe(1);
  });

  it('land on exact tenths however many steps are taken', () => {
    let settings = defaultSettings();
    const seen = new Set<number>();
    for (let round = 0; round < 50; round++) {
      for (let n = 0; n < 7; n++) settings = adjust(settings, 'effects', -1);
      for (let n = 0; n < 4; n++) settings = adjust(settings, 'effects', 1);
      seen.add(settings.effects);
    }
    for (const value of seen) expect(value).toBe(Math.round(value * 10) / 10);
    for (let n = 0; n < 3; n++) settings = adjust(settings, 'effects', 1);
    expect(settings.effects).toBe(0.7);
  });

  it('cycle graphics both ways, wrapping round', () => {
    let settings = defaultSettings();
    const forward: string[] = [];
    for (let n = 0; n < 3; n++) {
      settings = adjust(settings, 'graphics', 1);
      forward.push(settings.graphics);
    }
    expect(forward).toEqual(['high', 'low', 'auto']);

    const back: string[] = [];
    for (let n = 0; n < 3; n++) {
      settings = adjust(settings, 'graphics', -1);
      back.push(settings.graphics);
    }
    expect(back).toEqual(['low', 'high', 'auto']);
  });

  it('do not change the settings they were given', () => {
    const settings = defaultSettings();
    adjust(settings, 'master', -1);
    adjust(settings, 'graphics', 1);
    expect(settings).toEqual(defaultSettings());
  });

  it('describe each value the way the panel shows it', () => {
    const settings: Settings = { master: 0.7, music: 0, effects: 1, graphics: 'high' };
    expect(describeSetting(settings, 'master')).toBe('70%');
    expect(describeSetting(settings, 'music')).toBe('0%');
    expect(describeSetting(settings, 'effects')).toBe('100%');
    expect(describeSetting(settings, 'graphics')).toBe('High');
    expect(describeSetting(defaultSettings(), 'graphics')).toBe('Auto');
  });
});

describe('saving the settings', () => {
  it('reads back what was saved', () => {
    const store = memoryStore();
    const settings: Settings = { master: 0.4, music: 0, effects: 0.9, graphics: 'low' };
    saveSettings(store, settings);
    expect(loadSettings(store)).toEqual(settings);
  });

  it('starts from the defaults when nothing has been saved', () => {
    expect(loadSettings(memoryStore())).toEqual(defaultSettings());
  });

  it('starts from the defaults when what was saved is not readable', () => {
    expect(loadSettings(memoryStore({ 'slamwave.settings': '{not json' }))).toEqual(
      defaultSettings(),
    );
    expect(loadSettings(saved('a string'))).toEqual(defaultSettings());
    expect(loadSettings(saved(null))).toEqual(defaultSettings());
    expect(loadSettings(saved([0.5, 0.5]))).toEqual(defaultSettings());
  });

  it('keeps the good fields when others are the wrong type', () => {
    const settings = loadSettings(saved({ master: '0.5', music: 0.3, effects: null, graphics: 2 }));
    expect(settings).toEqual({ master: 1, music: 0.3, effects: 1, graphics: 'auto' });
  });

  it('keeps the good fields when others are out of range', () => {
    const settings = loadSettings(
      saved({ master: 1.5, music: -0.2, effects: 0.6, graphics: 'low' }),
    );
    expect(settings).toEqual({ master: 1, music: 1, effects: 0.6, graphics: 'low' });
    expect(loadSettings(saved({ graphics: 'ultra' })).graphics).toBe('auto');
  });

  it('fills in a field that is missing', () => {
    expect(loadSettings(saved({ music: 0.2 }))).toEqual({ ...defaultSettings(), music: 0.2 });
  });

  it('carries on when storage refuses to save or load', () => {
    const broken: SettingsStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(() => saveSettings(broken, defaultSettings())).not.toThrow();
    expect(loadSettings(broken)).toEqual(defaultSettings());
  });
});
