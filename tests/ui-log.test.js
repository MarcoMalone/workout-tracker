import { appNow } from '../appday.js';
// @vitest-environment jsdom
//
// Render smoke test for the Kinetic Log-home overhaul. Mocks app.js (which
// self-inits on import) so we can import ui-log in isolation, then asserts the
// new hero / streak / This-Week bars / cardio buttons / template cards render.
import { vi } from 'vitest';
vi.mock('../app.js', () => ({ switchTab: () => {} }));

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { initDB, _resetForTest, addTemplate, addExercise, saveSession, addWalkLog, saveGoals, getGoalLog, getGoalChecks, setGoalProgress } from '../db.js';
import { renderLogTab, computeAsymmetry, groupExercises, roundSlots, _resetSessionForTest, parseDuration, filterExercises, computeRunPace, computeWalkDistance, formatMinSec, formatClock, blankSetsFor, prefillForNewSet, computeHomeStats, alternateStartSides, matchPrevSet } from '../ui-log.js';

test('parseDuration: whole minutes, mm:ss, and blank/invalid', () => {
  expect(parseDuration('47')).toBe(47);
  expect(parseDuration('47:23')).toBeCloseTo(47 + 23 / 60, 5);
  expect(parseDuration('0:30')).toBeCloseTo(0.5, 5);
  expect(parseDuration('2.5')).toBe(2.5);
  expect(parseDuration('')).toBeNull();
  expect(parseDuration(null)).toBeNull();
  expect(parseDuration('abc')).toBeNull();
});

describe('cardio stat helpers (shared by log forms + history editors)', () => {
  test('computeRunPace = duration / distance, 2dp; null when either is 0/missing', () => {
    expect(computeRunPace(2.5, 20)).toBe(8);
    expect(computeRunPace(3, 25)).toBe(8.33);
    expect(computeRunPace(0, 20)).toBeNull();
    expect(computeRunPace(2.5, 0)).toBeNull();
    expect(computeRunPace(undefined, 20)).toBeNull();
  });
  test('computeWalkDistance: override wins, else duration × speed; blank/invalid override falls back', () => {
    expect(computeWalkDistance(30, 2.2, '1.5')).toBe(1.5);      // explicit override
    expect(computeWalkDistance(60, 3, '')).toBe(3);             // blank → auto-calc 60/60*3
    expect(computeWalkDistance(30, 2.2, null)).toBe(1.1);       // null → auto-calc
    expect(computeWalkDistance(30, 2.2, '   ')).toBe(1.1);      // whitespace → auto-calc
    expect(computeWalkDistance(0, 3, null)).toBeNull();          // no duration, no override
    expect(computeWalkDistance(30, 2.2, 'abc')).toBeNull();      // unparseable override
  });
  test('formatMinSec renders m:ss and never prints :60 (carries the rounding over)', () => {
    expect(formatMinSec(8)).toBe('8:00');
    expect(formatMinSec(8.5)).toBe('8:30');
    expect(formatMinSec(28.5)).toBe('28:30');
    expect(formatMinSec(5.999)).toBe('6:00'); // would be "5:60" with naive rounding
    expect(formatMinSec(0)).toBe('0:00');
    expect(formatMinSec(null)).toBe('0:00');
  });
  test('formatClock: 24h HH:MM → 12h am/pm; empty for missing/invalid', () => {
    expect(formatClock('06:45')).toBe('6:45 AM');
    expect(formatClock('13:05')).toBe('1:05 PM');
    expect(formatClock('00:00')).toBe('12:00 AM');
    expect(formatClock('12:00')).toBe('12:00 PM');
    expect(formatClock('')).toBe('');
    expect(formatClock(null)).toBe('');
    expect(formatClock('25:00')).toBe('');   // hour out of range
    expect(formatClock('9:99')).toBe('');     // minute out of range
  });
});

describe('prefillForNewSet (Add Set carries over weight/reps)', () => {
  const wd = { isTimed: false };
  const tm = { isTimed: true };
  test('copies the last set in THIS session that has data', () => {
    const sets = [{ weight: 100, reps: 10 }, { weight: 105, reps: 8 }];
    expect(prefillForNewSet(sets, wd, null)).toEqual({ weight: 105, reps: 8 });
  });
  test('skips trailing empty/blank sets and takes the last one with data', () => {
    const sets = [{ weight: 100, reps: 10 }, { weight: null, reps: null }];
    expect(prefillForNewSet(sets, wd, null)).toEqual({ weight: 100, reps: 10 });
  });
  test('falls back to the previous session when nothing entered yet', () => {
    const sets = [{ weight: null, reps: null }];
    const prev = { sets: [{ weight: 90, reps: 12 }, { weight: 95, reps: 10 }] };
    expect(prefillForNewSet(sets, wd, prev)).toEqual({ weight: 95, reps: 10 });
  });
  test('ignores drop sets as a source (you drop the load on those)', () => {
    const sets = [{ weight: 100, reps: 10 }, { weight: 60, reps: 12, isDropSet: true }];
    expect(prefillForNewSet(sets, wd, null)).toEqual({ weight: 100, reps: 10 });
  });
  test('timed exercises carry seconds', () => {
    expect(prefillForNewSet([{ seconds: 30 }], tm, null)).toEqual({ seconds: 30 });
    expect(prefillForNewSet([{ seconds: null }], tm, { sets: [{ seconds: 45 }] })).toEqual({ seconds: 45 });
  });
  test('nulls only when there is truly no source anywhere', () => {
    expect(prefillForNewSet([], wd, null)).toEqual({ weight: null, reps: null });
    expect(prefillForNewSet([{ weight: null, reps: null }], wd, { sets: [] })).toEqual({ weight: null, reps: null });
  });
});

describe('blankSetsFor (Add set in History editor)', () => {
  test('non-unilateral exercise → one blank set, no side', () => {
    const out = blankSetsFor([{ weight: 50, reps: 10, side: null }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ weight: null, reps: null, seconds: null, side: null, isDropSet: false });
  });
  test('unilateral exercise (any set has a side) → an L/R pair', () => {
    const out = blankSetsFor([{ reps: 12, side: 'L' }, { reps: 12, side: 'R' }]);
    expect(out.map(s => s.side)).toEqual(['L', 'R']);
    expect(out.every(s => s.weight === null && s.reps === null && !s.isDropSet)).toBe(true);
  });
  test('empty / missing input → one blank set', () => {
    expect(blankSetsFor([])).toHaveLength(1);
    expect(blankSetsFor(undefined)).toHaveLength(1);
  });
});

describe('filterExercises (Add Exercise search)', () => {
  const LIB = [
    { id: 'a', name: 'Leg Press', bodyPartGroup: 'legs' },
    { id: 'b', name: 'Bulgarian Split Squat', bodyPartGroup: 'legs' },
    { id: 'c', name: 'Dumbbell Bench', bodyPartGroup: 'arms' },
    { id: 'd', name: 'Pallof Press', bodyPartGroup: 'core' },
  ];
  test('empty / whitespace query returns all (a copy, not the original array)', () => {
    expect(filterExercises(LIB, '').map(e => e.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(filterExercises(LIB, '   ')).toHaveLength(4);
    expect(filterExercises(LIB, '')).not.toBe(LIB);
  });
  test('case-insensitive partial name match', () => {
    expect(filterExercises(LIB, 'bulg').map(e => e.id)).toEqual(['b']);
    expect(filterExercises(LIB, 'PRESS').map(e => e.id)).toEqual(['a', 'd']);
  });
  test('matches on body-part group', () => {
    expect(filterExercises(LIB, 'legs').map(e => e.id)).toEqual(['a', 'b']);
  });
  test('multi-term: every term must match name or group (any order)', () => {
    expect(filterExercises(LIB, 'press legs').map(e => e.id)).toEqual(['a']);
    expect(filterExercises(LIB, 'legs press').map(e => e.id)).toEqual(['a']);
    expect(filterExercises(LIB, 'press arms').map(e => e.id)).toEqual([]); // no arm "press" in lib
  });
  test('no matches returns empty; tolerates missing/empty input', () => {
    expect(filterExercises(LIB, 'zzz')).toEqual([]);
    expect(filterExercises([], 'press')).toEqual([]);
    expect(filterExercises(undefined, 'press')).toEqual([]);
  });
});

// The base test env's localStorage is a non-functional stub; ui-log now
// transitively imports localStorage-reading modules (wakelock/haptics/help).
const _ls = new Map();
globalThis.localStorage = {
  getItem: k => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => { _ls.set(k, String(v)); },
  removeItem: k => { _ls.delete(k); },
  clear: () => _ls.clear(),
};

const flush = () => new Promise(r => setTimeout(r, 0));
async function waitFor(cond, tries = 60) {
  for (let i = 0; i < tries; i++) { if (cond()) return; await flush(); }
}
let container;

function todayStr() {
  const d = appNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  _resetForTest();
  _resetSessionForTest();
  localStorage.clear(); // isolate the autosaved activeSession between tests
  await initDB();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => { container.remove(); document.querySelectorAll('#modal-overlay, .toast').forEach(o => o.remove()); });

async function startTemplate(overlay) {
  await renderLogTab(container);
  await flush();
  container.querySelector('.template-card .template-name').click();
  await waitFor(() => overlay.querySelector('#start-session-btn'));
  overlay.querySelector('#start-session-btn').click();
}

test('Log home renders the Kinetic hero, week bars and cardio buttons', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', createdAt: 1, exercises: [] });
  await renderLogTab(container);
  await flush();

  expect(container.querySelector('.log-hero')).toBeTruthy();
  expect(container.querySelector('.log-hero .hero-accent')).toBeTruthy();
  // exactly 7 day bars in the "This Week" strip
  expect(container.querySelectorAll('.week-bar')).toHaveLength(7);
  // cardio buttons present with the new classes
  expect(container.querySelector('#start-run-btn.cardio-run')).toBeTruthy();
  expect(container.querySelector('#start-walk-btn.cardio-walk')).toBeTruthy();
  // template card rendered from the seeded template
  const card = container.querySelector('.template-card .template-name');
  expect(card && card.textContent).toBe('Arm A');
});

test('a workout logged today produces a streak pill and a filled hot bar', async () => {
  await saveSession({
    id: 's-1', templateId: 'tpl-arm-a', templateName: 'Arm A', bodyPartGroup: 'arms',
    date: todayStr(), startedAt: Date.now() - 3600000, finishedAt: Date.now(),
    preChecklist: {}, postChecklist: {}, sessionNotes: '',
    exercises: [{ exerciseId: 'ex-1', exerciseName: 'Curl', notes: '',
      sets: [{ setNumber: 1, weight: 100, reps: 10, seconds: null, side: null, isDropSet: false, parentSetIndex: null }] }]
  });
  await renderLogTab(container);
  await flush();

  const streak = container.querySelector('.log-streak');
  expect(streak).toBeTruthy();
  expect(streak.textContent).toMatch(/\bstreak\b/);
  // the strength day should render a hot (accent) fill
  expect(container.querySelector('.week-bar.hot .fill')).toBeTruthy();
});

test('a cardio-only day counts toward the week without a hot bar', async () => {
  await addWalkLog({ id: 'w-1', date: todayStr(), durationMinutes: 40, speedMph: 2.2, distanceMiles: 1.5, calories: null, notes: '' });
  await renderLogTab(container);
  await flush();

  // week header reports at least one active day
  expect(container.querySelector('.week-hd span').textContent).toMatch(/1 active day\b/);
  // walk alone still lights the streak
  expect(container.querySelector('.log-streak')).toBeTruthy();
  // ...but no strength volume, so no hot bar
  expect(container.querySelector('.week-bar.hot')).toBeFalsy();
});

// Regression: deleting an exercise mid-session must not break the session render
// (root cause was renderActiveSession iterating template.exercises while indexing
// activeSession.exercises — a delete shrank the latter and threw mid-render, so
// discard/add/finish listeners never bound and card names shifted).
async function seedSessionAndStart() {
  for (const [id, name] of [['ex-a', 'Alpha'], ['ex-b', 'Bravo'], ['ex-c', 'Charlie'], ['ex-d', 'Delta']]) {
    await addExercise({ id, name, bodyPartGroup: 'core', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' });
  }
  await addTemplate({
    id: 'tpl-x', name: 'Test Day', bodyPartGroup: 'core', createdAt: 1,
    exercises: ['ex-a', 'ex-b', 'ex-c', 'ex-d'].map((exerciseId, order) =>
      ({ exerciseId, defaultSets: 3, targetReps: 10, defaultWeight: 50, order }))
  });
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  document.body.appendChild(overlay);
  window.confirm = () => true;

  await renderLogTab(container);
  await flush();
  container.querySelector('.template-card .template-name').click(); // open pre-checklist
  await waitFor(() => overlay.querySelector('#start-session-btn'));
  overlay.querySelector('#start-session-btn').click();              // start the session
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 4);
  return overlay;
}

test('deleting an exercise keeps the session usable (names stay aligned)', async () => {
  const overlay = await seedSessionAndStart();
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(4);

  // delete the first exercise (Alpha)
  container.querySelector('.exercise-card .ex-remove-btn').click();
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 3);

  const cards = container.querySelectorAll('.exercise-card');
  expect(cards).toHaveLength(3);
  // the first remaining card must be Bravo — NOT Alpha's name shifted onto Bravo's data
  expect(cards[0].querySelector('.ex-name').textContent).toContain('Bravo');
  overlay.remove();
});

// ── Daily goals ───────────────────────────────────────────────────────────────
test('daily goals render on the Log home and increment on tap', async () => {
  await saveGoals([{ id: 'g1', title: 'Dead hangs', target: 3, unit: 'hangs' }]);
  await renderLogTab(container);
  await waitFor(() => container.querySelector('.goal-row'));
  expect(container.querySelector('.goal-title').textContent).toBe('Dead hangs');
  expect(container.querySelector('.goal-sub').textContent).toContain('0/3');

  container.querySelector('.goal-inc').click();
  await waitFor(() => container.querySelector('.goal-sub')?.textContent.includes('1/3'));
  expect(container.querySelector('.goal-sub').textContent).toContain('1/3');
});

test('checklist goal: ticking items counts toward the day, and only a full list marks it done', async () => {
  await saveGoals([{ id: 'pt', title: 'Daily PT', target: 2, items: [
    { id: 'i1', title: 'Radial nerve glides', detail: '3×10', group: 'Arm nerve' },
    { id: 'i2', title: 'Thread the needle', detail: '', group: 'T-spine' },
  ] }]);
  await renderLogTab(container);
  await waitFor(() => container.querySelector('.goal-checklist'));
  expect(container.querySelector('.goal-sub').textContent).toContain('0/2');
  expect([...container.querySelectorAll('.goal-cl-group')].map(e => e.textContent)).toEqual(['Arm nerve', 'T-spine']);
  expect(container.querySelector('.goal-cl-detail').textContent).toBe('3×10');

  container.querySelector('.goal-cl-item[data-item="i1"]').click();
  await waitFor(() => container.querySelector('.goal-sub')?.textContent.includes('1/2'));
  expect(container.querySelector('.goal-checklist').classList.contains('goal-done')).toBe(false);
  expect(container.querySelector('.goal-cl-item[data-item="i1"]').getAttribute('aria-checked')).toBe('true');

  container.querySelector('.goal-cl-item[data-item="i2"]').click();
  await waitFor(() => container.querySelector('.goal-checklist.goal-done'));
  expect(container.querySelector('.goal-sub').textContent).toContain('2/2');
  const today = Object.keys((await getGoalLog()).pt)[0];
  expect((await getGoalLog()).pt[today]).toBe(2);
  expect((await getGoalChecks()).pt[today].sort()).toEqual(['i1', 'i2']);

  // un-tick one: back to partial, and the list stays open
  container.querySelector('.goal-cl-item[data-item="i2"]').click();
  await waitFor(() => container.querySelector('.goal-sub')?.textContent.includes('1/2'));
  expect(container.querySelector('.goal-checklist').classList.contains('goal-done')).toBe(false);
  expect(container.querySelector('.goal-cl-body')).toBeTruthy();
});

test('checklist goal: adding an item in the editor keeps past full days full', async () => {
  await saveGoals([{ id: 'pt', title: 'Daily PT', target: 2, items: [
    { id: 'i1', title: 'One', detail: '', group: '' }, { id: 'i2', title: 'Two', detail: '', group: '' },
  ] }]);
  await setGoalProgress('pt', '2026-01-01', 2);
  await setGoalProgress('pt', '2026-01-02', 1);
  const overlay = document.createElement('div'); overlay.id = 'modal-overlay'; overlay.className = 'hidden'; document.body.appendChild(overlay);
  await renderLogTab(container);
  await waitFor(() => container.querySelector('.goal-cl-edit'));
  container.querySelector('.goal-cl-edit').click();
  await waitFor(() => overlay.querySelector('#goal-items'));
  expect(overlay.querySelector('#goal-items').value).toBe('One\nTwo');
  overlay.querySelector('#goal-items').value = 'One\nTwo\nThree, 2×30 sec';
  overlay.querySelector('#goal-save').click();
  await waitFor(() => container.querySelector('.goal-sub')?.textContent.includes('0/3'));
  const log = (await getGoalLog()).pt;
  expect(log['2026-01-01']).toBe(3);
  expect(log['2026-01-02']).toBe(1);
  overlay.remove();
});

// ── #2 auto-prefill from last session ─────────────────────────────────────────
test('a new session prefills sets from the last session, not the template default', async () => {
  // prior session for Alpha at 130 lb (template default is 50)
  await addExercise({ id: 'ex-a', name: 'Alpha', bodyPartGroup: 'core', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' });
  await saveSession({
    id: 's-prev', templateId: 'tpl-x', templateName: 'Test Day', bodyPartGroup: 'core',
    date: '2026-06-01', startedAt: 1, finishedAt: 2, preChecklist: {}, postChecklist: {}, sessionNotes: '',
    exercises: [{ exerciseId: 'ex-a', exerciseName: 'Alpha', notes: '', sets: [{ setNumber: 1, weight: 130, reps: 9, seconds: null, side: null, isDropSet: false, parentSetIndex: null }] }]
  });
  const overlay = await seedSessionAndStart();
  const firstWeight = container.querySelector('.exercise-card .w-input');
  expect(firstWeight.value).toBe('130'); // last time's 130, not the template's 50
  overlay.remove();
});

// ── #3 L/R asymmetry ──────────────────────────────────────────────────────────
test('computeAsymmetry flags a >15% side gap and names the weaker side', () => {
  const exDef = { isUnilateral: true, isTimed: false, isBodyweight: false };
  const sessionEx = { sets: [
    { side: 'L', weight: 40, reps: 10 }, { side: 'R', weight: 50, reps: 10 },
  ] };
  expect(computeAsymmetry(sessionEx, exDef)).toEqual({ gap: 20, weaker: 'L' });
});
test('computeAsymmetry returns null under 15% and for non-unilateral / one-sided data', () => {
  const uni = { isUnilateral: true };
  expect(computeAsymmetry({ sets: [{ side: 'L', weight: 48 }, { side: 'R', weight: 50 }] }, uni)).toBeNull();
  expect(computeAsymmetry({ sets: [{ side: 'L', weight: 40 }, { side: 'R', weight: 50 }] }, { isUnilateral: false })).toBeNull();
  expect(computeAsymmetry({ sets: [{ side: 'L', weight: 40 }] }, uni)).toBeNull();
});

test('discard still works after deleting an exercise', async () => {
  const overlay = await seedSessionAndStart();
  container.querySelector('.exercise-card .ex-remove-btn').click(); // delete one → re-render
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 3);

  container.querySelector('#discard-btn').click();                 // must be wired after re-render
  await waitFor(() => document.querySelector('#cf-yes'));          // themed confirm sheet appears
  document.querySelector('#cf-yes').click();                       // confirm the discard
  await waitFor(() => container.querySelector('.log-hero'));

  // discard resets to the Log home (hero present, no session view)
  expect(container.querySelector('.log-hero')).toBeTruthy();
  expect(container.querySelector('.session-name')).toBeFalsy();
  expect(localStorage.getItem('activeSession')).toBeFalsy();       // discard clears the autosave
  overlay.remove();
});

// ── Supersets (round-interleaved) ─────────────────────────────────────────────
test('groupExercises groups consecutive shared supersetIds; singletons stand alone', () => {
  const ex = [
    { supersetId: 'g1' }, { supersetId: 'g1' }, // group of 2
    { supersetId: null },                        // standalone
    { supersetId: 'g2' },                        // lone id → own group of 1
    { supersetId: 'g3' }, { supersetId: 'g3' },  // another group of 2
  ];
  const groups = groupExercises(ex);
  expect(groups.map(g => g.exIdxs)).toEqual([[0, 1], [2], [3], [4, 5]]);
  expect(groups[0].supersetId).toBe('g1');
});

test('groupExercises: same id but non-adjacent does NOT merge across a gap', () => {
  const groups = groupExercises([{ supersetId: 'g1' }, { supersetId: null }, { supersetId: 'g1' }]);
  expect(groups.map(g => g.exIdxs)).toEqual([[0], [1], [2]]);
});

test('roundSlots: each working set opens a slot; drops attach to the slot above', () => {
  const sets = [
    { isDropSet: false }, { isDropSet: true }, { isDropSet: true }, // round 1 + 2 drops
    { isDropSet: false },                                          // round 2, no drop
  ];
  const slots = roundSlots(sets);
  expect(slots).toEqual([
    { workIdx: 0, dropIdxs: [1, 2] },
    { workIdx: 3, dropIdxs: [] },
  ]);
});

async function seedSupersetAndStart() {
  for (const [id, name] of [['ex-a', 'Alpha'], ['ex-b', 'Bravo']]) {
    await addExercise({ id, name, bodyPartGroup: 'core', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' });
  }
  await addTemplate({
    id: 'tpl-ss', name: 'SS Day', bodyPartGroup: 'core', createdAt: 1,
    exercises: [
      { exerciseId: 'ex-a', defaultSets: 2, targetReps: 10, defaultWeight: 50, order: 0, supersetId: 'grp1' },
      { exerciseId: 'ex-b', defaultSets: 2, targetReps: 10, defaultWeight: 50, order: 1, supersetId: 'grp1' },
    ],
  });
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  document.body.appendChild(overlay);
  window.confirm = () => true;
  await renderLogTab(container);
  await flush();
  container.querySelector('.template-card .template-name').click();
  await waitFor(() => overlay.querySelector('#start-session-btn'));
  overlay.querySelector('#start-session-btn').click();
  await waitFor(() => container.querySelector('.superset-block'));
  return overlay;
}

test('a superset template renders one round-interleaved block, not two cards', async () => {
  const overlay = await seedSupersetAndStart();
  const block = container.querySelector('.superset-block');
  expect(block).toBeTruthy();
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(0); // grouped, not standalone
  expect(block.querySelectorAll('.ss-round')).toHaveLength(2);          // 2 default sets → 2 rounds
  const firstRound = block.querySelector('.ss-round').querySelectorAll('.ss-ex-name');
  expect(firstRound).toHaveLength(2);
  expect(firstRound[0].textContent).toContain('Alpha');                // interleaved in order
  expect(firstRound[1].textContent).toContain('Bravo');
  overlay.remove();
});

test('rest waits for the last exercise in a superset round', async () => {
  const overlay = await seedSupersetAndStart();
  const bar = document.getElementById('rest-timer');
  const exBlocks = container.querySelector('.ss-round').querySelectorAll('.ss-ex');
  // check the FIRST exercise (Alpha, not last) → no rest yet
  exBlocks[0].querySelector('.set-check').click();
  await flush();
  expect(bar.classList.contains('hidden')).toBe(true);
  // check the LAST exercise (Bravo) → rest starts
  exBlocks[1].querySelector('.set-check').click();
  await waitFor(() => !bar.classList.contains('hidden'));
  expect(bar.classList.contains('hidden')).toBe(false);
  overlay.remove();
});

test('linking a card mid-session merges it into a superset block; unlink restores', async () => {
  const overlay = await seedSessionAndStart(); // 4 standalone exercises
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(4);

  // open the superset picker on Bravo (card index 1) and choose Alpha as the partner
  container.querySelectorAll('.exercise-card')[1].querySelector('.ex-link-btn').click();
  await waitFor(() => overlay.querySelector('.ssp-pick'));
  [...overlay.querySelectorAll('.ssp-pick')].find(b => b.textContent.toLowerCase().includes('alpha')).click();
  await waitFor(() => container.querySelector('.superset-block'));
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(2); // Charlie + Delta remain
  const names = container.querySelector('.superset-block .superset-ex-names').textContent.toLowerCase();
  expect(names).toContain('alpha');
  expect(names).toContain('bravo');

  // unlink dissolves the group back into standalone cards
  container.querySelector('.superset-unlink').click();
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 4);
  expect(container.querySelector('.superset-block')).toBeFalsy();
  overlay.remove();
});

test('a unilateral exercise generates paired L/R sets — 3 per side, never odd', async () => {
  await addExercise({ id: 'ex-uni', name: 'Single-Arm Raise', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' });
  await addTemplate({ id: 'tpl-uni', name: 'Uni Day', bodyPartGroup: 'arms', createdAt: 1, exercises: [{ exerciseId: 'ex-uni', defaultSets: 3, targetReps: 12, defaultWeight: 15, order: 0 }] });
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  document.body.appendChild(overlay);
  window.confirm = () => true;
  await renderLogTab(container);
  await flush();
  container.querySelector('.template-card .template-name').click();
  await waitFor(() => overlay.querySelector('#start-session-btn'));
  overlay.querySelector('#start-session-btn').click();
  await waitFor(() => container.querySelector('.exercise-card .set-row'));

  // defaultSets 3 for a unilateral exercise = 3 per side = 6 rows, alternating L/R
  expect(container.querySelectorAll('.exercise-card .set-row')).toHaveLength(6);
  const sides = [...container.querySelectorAll('.exercise-card .set-side')].map(s => s.value);
  expect(sides).toEqual(['L', 'R', 'L', 'R', 'L', 'R']);
  overlay.remove();
});

// ── Live PR celebration ───────────────────────────────────────────────────────
async function seedPRScenario(priorWeight) {
  await addExercise({ id: 'ex-a', name: 'Bench', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' });
  await saveSession({ id: 's-prev', templateId: 'tpl-a', templateName: 'A', bodyPartGroup: 'arms', date: '2026-06-01', startedAt: 1, finishedAt: 2, preChecklist: {}, postChecklist: {}, sessionNotes: '',
    exercises: [{ exerciseId: 'ex-a', exerciseName: 'Bench', notes: '', sets: [{ setNumber: 1, weight: priorWeight, reps: 5, seconds: null, side: null, isDropSet: false, parentSetIndex: null }] }] });
  await addTemplate({ id: 'tpl-a', name: 'A', bodyPartGroup: 'arms', createdAt: 1, exercises: [{ exerciseId: 'ex-a', defaultSets: 1, targetReps: 5, defaultWeight: priorWeight, order: 0 }] });
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  document.body.appendChild(overlay);
  window.confirm = () => true;
  await startTemplate(overlay);
  await waitFor(() => container.querySelector('.exercise-card .w-input'));
  return overlay;
}

test('a set that beats your best estimated 1RM fires a PR celebration', async () => {
  const overlay = await seedPRScenario(100); // prior best 100×5 → e1RM 117
  const w = container.querySelector('.exercise-card .w-input');
  w.value = '150';                            // 150×5 → e1RM 175 > 117
  w.dispatchEvent(new Event('input'));
  container.querySelector('.exercise-card .set-check').click();
  await waitFor(() => document.querySelector('.toast'));
  expect(document.querySelector('.toast').textContent).toMatch(/New PR/i);
  overlay.remove();
});

test('no PR celebration when the set only matches the prior best', async () => {
  const overlay = await seedPRScenario(100); // prefilled 100×5 = the prior best, not beating it
  document.querySelectorAll('.toast').forEach(t => t.remove());
  container.querySelector('.exercise-card .set-check').click();
  await flush();
  const prToast = [...document.querySelectorAll('.toast')].find(t => /New PR/i.test(t.textContent));
  expect(prToast).toBeFalsy();
  overlay.remove();
});

test('an in-progress session persists and resumes after a reload', async () => {
  const overlay = await seedSessionAndStart();
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(4);
  expect(localStorage.getItem('activeSession')).toBeTruthy();      // autosaved

  _resetSessionForTest();                                          // simulate reload: in-memory session gone
  await renderLogTab(container);                                   // should rehydrate from localStorage
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 4);
  expect(container.querySelector('.session-name')).toBeTruthy();   // resumed the session…
  expect(container.querySelector('.log-hero')).toBeFalsy();        // …not the home
  expect(container.querySelectorAll('.exercise-card')).toHaveLength(4);
  overlay.remove();
});

// ── This Week strip: each bar carries its calendar date, not just a day letter ──
// (Marco could not tell whether a past workout had been on a Sunday.)
test('computeHomeStats: bars carry day-of-month and flag today', () => {
  const pad = n => String(n).padStart(2, '0');
  const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = appNow();
  const { bars } = computeHomeStats([{ date: dstr(today), exercises: [] }], [], []);

  expect(bars).toHaveLength(7);
  expect(bars.map(b => b.day)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  // Monday-started week: every bar has a real day-of-month, in ascending order
  // except where the month rolls over.
  bars.forEach(b => { expect(b.dom).toBeGreaterThanOrEqual(1); expect(b.dom).toBeLessThanOrEqual(31); });
  // Exactly one bar is today, and it is the one holding today's date number.
  const todayBars = bars.filter(b => b.isToday);
  expect(todayBars).toHaveLength(1);
  expect(todayBars[0].dom).toBe(today.getDate());
});

test('computeHomeStats: a week with no activity still returns 7 dated bars', () => {
  const { bars, weekCount, streak } = computeHomeStats([], [], []);
  expect(bars).toHaveLength(7);
  expect(bars.every(b => typeof b.dom === 'number')).toBe(true);
  expect(weekCount).toBe(0);
  expect(streak).toBe(0);
});

// -- Alternating start side (Marco 2026-09-30: "alternate whether it shows me to start
// with my right side or left side on all exercises with R and L") --
test('alternateStartSides: alternates down the workout, skipping bilateral exercises', () => {
  // uni, bi, uni, uni, bi, uni
  expect(alternateStartSides([true, false, true, true, false, true], 0))
    .toEqual(['L', null, 'R', 'L', null, 'R']);
});

test('alternateStartSides: the whole pattern flips every session of the template', () => {
  const flags = [true, false, true];
  expect(alternateStartSides(flags, 0)).toEqual(['L', null, 'R']);
  expect(alternateStartSides(flags, 1)).toEqual(['R', null, 'L']);
  expect(alternateStartSides(flags, 2)).toEqual(['L', null, 'R']);
  // so any single exercise alternates session to session, not just within a workout
  expect([0, 1, 2, 3].map(n => alternateStartSides(flags, n)[0])).toEqual(['L', 'R', 'L', 'R']);
});

test('matchPrevSet: one-sided sets match last session by side, not by row', () => {
  // Last session started on the LEFT with different loads per side...
  const prev = [
    { side: 'L', weight: 20, reps: 10 }, { side: 'R', weight: 25, reps: 10 },
    { side: 'L', weight: 22, reps: 8 },  { side: 'R', weight: 27, reps: 8 },
  ];
  // ...this session starts on the RIGHT.
  const cur = [{ side: 'R' }, { side: 'L' }, { side: 'R' }, { side: 'L' }];
  expect(matchPrevSet(prev, cur, 0).weight).toBe(25); // 1st R <- last 1st R (row match would give 20)
  expect(matchPrevSet(prev, cur, 1).weight).toBe(20); // 1st L <- last 1st L
  expect(matchPrevSet(prev, cur, 2).weight).toBe(27);
  expect(matchPrevSet(prev, cur, 3).weight).toBe(22);
});

test('matchPrevSet: no side-matched counterpart -> nothing, rather than the wrong side', () => {
  const prev = [{ side: 'L', weight: 20 }, { side: 'R', weight: 25 }];
  const cur = [{ side: 'R' }, { side: 'L' }, { side: 'R' }, { side: 'L' }];
  expect(matchPrevSet(prev, cur, 2)).toBeUndefined();
});

test('matchPrevSet: bilateral and old side-less history still match by row', () => {
  const prev = [{ weight: 100 }, { weight: 110 }];
  expect(matchPrevSet(prev, [{}, {}], 1).weight).toBe(110);
  expect(matchPrevSet(prev, [{ side: 'R' }, { side: 'L' }], 0).weight).toBe(100); // old data had no sides
  expect(matchPrevSet([], [{}], 0)).toBeUndefined();
  expect(matchPrevSet(undefined, [{}], 0)).toBeUndefined();
});

test('a workout with two one-sided exercises starts the second on the opposite side', async () => {
  const uni = (id, name) => ({ id, name, bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' });
  await addExercise(uni('ex-uni-a', 'Split Squat'));
  await addExercise({ ...uni('ex-bi', 'Leg Press'), isUnilateral: false });
  await addExercise(uni('ex-uni-b', 'Single-Leg RDL'));
  await addTemplate({ id: 'tpl-alt', name: 'Alt Day', bodyPartGroup: 'legs', createdAt: 1, exercises: [
    { exerciseId: 'ex-uni-a', defaultSets: 2, targetReps: 10, order: 0 },
    { exerciseId: 'ex-bi', defaultSets: 2, targetReps: 10, order: 1 },
    { exerciseId: 'ex-uni-b', defaultSets: 2, targetReps: 10, order: 2 },
  ] });
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  document.body.appendChild(overlay);
  window.confirm = () => true;
  await startTemplate(overlay);
  await waitFor(() => container.querySelectorAll('.exercise-card').length === 3);

  const cards = [...container.querySelectorAll('.exercise-card')];
  const sidesOf = card => [...card.querySelectorAll('.set-side')].map(s => s.value);
  expect(sidesOf(cards[0])).toEqual(['L', 'R', 'L', 'R']); // 1st one-sided: left first
  expect(sidesOf(cards[1])).toEqual([]);                   // bilateral: no side picker
  expect(sidesOf(cards[2])).toEqual(['R', 'L', 'R', 'L']); // 2nd one-sided: right first
  overlay.remove();
});
