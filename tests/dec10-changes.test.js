// @vitest-environment jsdom
import { vi, describe, test, expect } from 'vitest';
vi.mock('../app.js', () => ({ switchTab: () => {} }));
import 'fake-indexeddb/auto';
import { applyPtDec10, pairTriceps, DAILY_PT_ITEMS } from '../migrate-data.js';
import { buildCustomExercise, findSameName, isCustomExercise, completedInSession } from '../ui-log.js';

const OLD_PT = {
  id: 'goal-daily-pt', title: 'Daily PT', target: 10, items: [
    ['Adductor rehab', 'Seated hip rotations'], ['Adductor rehab', 'Copenhagens with active adduction'],
    ['Adductor rehab', 'Kneeling hip adductor stretch'], ['Adductor rehab', 'Thomas hip flexor stretch'],
    ['Arm nerve', 'Radial nerve glides'], ['T-spine and pecs', 'Floor pec flys'],
    ['T-spine and pecs', 'Floor opposite-arm reaches'], ['T-spine and pecs', 'Floor snow angels'],
    ['T-spine and pecs', 'Banded thread the needle'], ['T-spine and pecs', 'Band row to external rotation to press'],
  ].map(([group, title], i) => ({ id: `pt-${i + 1}`, title, detail: '', group })),
};

describe('Daily PT 12-10 update', () => {
  test('merges the floor drills into one foam roll item, adds pigeon + pronation, fixes row wording', () => {
    const g = applyPtDec10(OLD_PT);
    const titles = g.items.map(i => i.title);
    expect(titles).toContain('Postural foam roll');
    expect(titles.filter(t => /^Floor/.test(t))).toEqual([]);
    expect(g.items.find(i => i.title === 'Postural foam roll').id).toBe('pt-6'); // keeps the tick id
    expect(titles.indexOf('Pigeon stretch')).toBe(4); // last of the leg group
    expect(g.items[titles.indexOf('Wrist pronation on table')].group).toBe('Arm nerve');
    expect(g.items.find(i => /row to external/i.test(i.title)).detail).toMatch(/press the arm up/);
    expect(new Set(g.items.map(i => i.id)).size).toBe(g.items.length);
    expect(g.target).toBe(g.items.length);
  });
  test('running it twice changes nothing', () => {
    const once = applyPtDec10(OLD_PT);
    expect(applyPtDec10(once).items).toEqual(once.items);
  });
  test('fresh seed list matches the new routine', () => {
    expect(DAILY_PT_ITEMS.map(i => i[1])).toContain('Postural foam roll');
    expect(DAILY_PT_ITEMS.map(i => i[1])).toContain('Pigeon stretch');
  });
});

describe('Arm B tricep pair', () => {
  test('turns the device choice slot into overhead then rope pushdowns, linked', () => {
    const dev = [
      { exerciseId: 'ex-db-bench', order: 0 },
      { exerciseId: 'ex-overhead-tricep-extension', variantIds: ['ex-overhead-tricep-extension', 'ex-rope-tricep-pushdowns'], variantMode: 'choice', defaultSets: 3, order: 1 },
      { exerciseId: 'ex-face-pulls', order: 2 },
    ];
    const out = pairTriceps(dev);
    expect(out.map(e => e.exerciseId)).toEqual(['ex-db-bench', 'ex-overhead-tricep-extension', 'ex-rope-tricep-pushdowns', 'ex-face-pulls']);
    expect(out[1].variantIds).toBeUndefined();
    expect(out[1].supersetId).toBe(out[2].supersetId);
    expect(out.map(e => e.order)).toEqual([0, 1, 2, 3]);
  });
  test('works when rope pushdowns is a plain slot (repo copy)', () => {
    const out = pairTriceps([{ exerciseId: 'ex-push-ups', order: 0 }, { exerciseId: 'ex-rope-tricep-pushdowns', order: 1 }]);
    expect(out.map(e => e.exerciseId)).toEqual(['ex-push-ups', 'ex-overhead-tricep-extension', 'ex-rope-tricep-pushdowns']);
  });
});

describe('custom exercises', () => {
  test('builds a def from the form answers and marks it custom', () => {
    const d = buildCustomExercise({ name: ' Stair Stepper ', group: 'legs', sides: 'both', load: 'bodyweight', measure: 'time' }, () => 'id1');
    expect(d).toMatchObject({ id: 'id1', name: 'Stair Stepper', bodyPartGroup: 'legs', isTimed: true, unit: 'seconds', isUnilateral: false, custom: true });
    const w = buildCustomExercise({ name: 'Cable Y Raise', group: 'arms', sides: 'one', load: 'weighted', measure: 'reps' }, () => 'id2');
    expect(w).toMatchObject({ unit: 'lbs', isUnilateral: true, isBodyweight: false, isTimed: false });
  });
  test('warns on a name that already exists', () => {
    const defs = [{ id: 'ex-db-bench', name: 'DB Bench' }];
    expect(findSameName('db  bench', defs)?.id).toBe('ex-db-bench');
    expect(findSameName('DB Bench Press', defs)).toBeNull();
  });
  test('custom = user-made, not shipped', () => {
    expect(isCustomExercise({ id: 'ex-db-bench' })).toBe(false);
    expect(isCustomExercise({ id: 'a1b2-uuid' })).toBe(true);
  });
});

test('in-progress card lists exercises with a checked set', () => {
  const out = completedInSession({ exercises: [
    { exerciseName: 'DB Bench', sets: [{ done: true }, { done: false }] },
    { exerciseName: 'Push-Ups', sets: [{}, {}] },
  ] });
  expect(out).toEqual([{ name: 'DB Bench', done: 1, total: 2 }]);
});

test('new PT items never reuse an id of a merged-away item (a stale tick cannot move onto them)', () => {
  const g = applyPtDec10(OLD_PT);
  const newIds = g.items.filter(i => /Pigeon|pronation/i.test(i.title)).map(i => i.id);
  expect(newIds.every(id => !OLD_PT.items.some(o => o.id === id))).toBe(true);
});
