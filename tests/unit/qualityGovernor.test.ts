import { describe, expect, it } from 'vitest';
import { QUALITY_STEPS, QualityGovernor } from '../../src/core/qualityGovernor';

const LOWEST = QUALITY_STEPS.length - 1;

function feed(governor: QualityGovernor, ms: number, frames: number): number {
  let changes = 0;
  for (let n = 0; n < frames; n++) if (governor.observe(ms)) changes++;
  return changes;
}

describe('holding the resolution governor at one level', () => {
  it('stays at full resolution on high, however slow the frames', () => {
    const governor = new QualityGovernor();
    governor.setMode('high');
    expect(feed(governor, 40, 5000)).toBe(0);
    expect(governor.level).toBe(0);
    expect(governor.scale).toBe(1);
  });

  it('goes back to full resolution when switched to high', () => {
    const governor = new QualityGovernor();
    feed(governor, 25, 260);
    expect(governor.level).toBe(2);
    governor.setMode('high');
    expect(governor.level).toBe(0);
  });

  it('stays at the lowest level on low, however fast the frames', () => {
    const governor = new QualityGovernor();
    governor.setMode('low');
    expect(governor.scale).toBe(QUALITY_STEPS[LOWEST]);
    expect(feed(governor, 6.9, 5000)).toBe(0);
    expect(governor.level).toBe(LOWEST);
  });

  it('adapts again from the level it was held at once back on auto', () => {
    const governor = new QualityGovernor();
    governor.setMode('low');
    feed(governor, 16.7, 2000);
    governor.setMode('auto');
    expect(governor.level).toBe(LOWEST);
    feed(governor, 16.7, 2000);
    expect(governor.level).toBeLessThan(LOWEST);

    governor.setMode('high');
    governor.setMode('auto');
    expect(governor.level).toBe(0);
    feed(governor, 25, 130);
    expect(governor.level).toBe(1);
  });

  it('is on auto unless told otherwise', () => {
    const governor = new QualityGovernor();
    expect(governor.mode).toBe('auto');
    feed(governor, 25, 130);
    expect(governor.level).toBe(1);
  });
});
