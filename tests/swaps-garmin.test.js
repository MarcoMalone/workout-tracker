import { describe, it, expect } from 'vitest';
import { ALL_EXERCISES, EQUIPMENT_SWAPS, addUnderhandGrip } from '../migrate-data.js';
import { readinessNoteFor } from '../ui-coach.js';

const ids = new Set(ALL_EXERCISES.map(e => e.id));

describe('equipment swaps', () => {
  it('every swap and every swapped exercise exists in the library', () => {
    for (const [from, tos] of Object.entries(EQUIPMENT_SWAPS)) {
      expect(ids.has(from), from).toBe(true);
      for (const t of tos) { expect(ids.has(t), t).toBe(true); expect(t).not.toBe(from); }
    }
  });
  it('library entries carry their swapIds', () => {
    expect(ALL_EXERCISES.find(e => e.id === 'ex-face-pulls').swapIds).toEqual(['ex-band-face-pull', 'ex-band-pull-apart']);
    expect(ALL_EXERCISES.find(e => e.id === 'ex-ug-lat-pulldown').swapIds).toContain('ex-band-lat-pulldown');
  });
});

describe('underhand pulldown', () => {
  it('adds the fourth grip once, only to the close-grip rotation', () => {
    const t = { exercises: [
      { exerciseId: 'ex-cg-lat-pulldown', variantIds: ['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown'] },
      { exerciseId: 'ex-seated-cable-rows', variantIds: ['ex-seated-cable-rows', 'ex-wide-grip-row'] },
    ] };
    expect(addUnderhandGrip(t)).toBe(true);
    expect(t.exercises[0].variantIds).toEqual(['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown', 'ex-ug-lat-pulldown']);
    expect(t.exercises[1].variantIds).toHaveLength(2);
    expect(addUnderhandGrip(t)).toBe(false);
  });
});

describe('Garmin numbers in the coach note', () => {
  const base = { sleep: 3, energy: 3, soreness: 2, mood: 3 };
  it('lists the typed numbers', () => {
    const n = readinessNoteFor({ ...base, restingHr: 52, skinTemp: 0.4, spo2: 95 });
    expect(n).toContain('resting HR 52');
    expect(n).toContain('skin temp change +0.4°F');
    expect(n).toContain('SpO2 95%');
  });
  it('tells the coach when there are none', () => {
    expect(readinessNoteFor(base)).toContain('No watch numbers today');
  });
});
