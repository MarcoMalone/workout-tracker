import { describe, it, expect } from 'vitest';
import { newRun, markRun, markSet, editItem, setSets, setsOf, setsText, finishRun, averageMs, chosenSets, runAsSession, MORNING_SECTIONS, baseSets, totalMs } from '../morning.js';
import { buildPlan } from '../plan.js';

const S = 1000, M = 60 * S;
const at = (r, key) => r.items.findIndex(i => i.key === key);
const none = { runs: [], goals: [], checks: {}, sessions: [] };

describe('editing a routine', () => {
  it('adds a skipped exercise by hand, during the run, without moving the timer', () => {
    const r = newRun(0, 'd', 'a');
    markRun(r, M, 'skip');
    const cur = r.cur;
    editItem(r, 2 * M, 0, { done: true, ms: 50 * S, sets: 1 });
    expect(r.cur).toBe(cur);
    expect(r.items[0]).toMatchObject({ status: 'done', ms: 50 * S });
    expect(totalMs(r, 2 * M)).toBe(2 * M);
  });
  it('editing the running one moves on; "did not do" reopens it during a run', () => {
    const r = newRun(0, 'd', 'a');
    editItem(r, M, 0, { done: true, ms: 20 * S });
    expect([r.cur, r.items[0].ms]).toEqual([1, 20 * S]);
    editItem(r, 2 * M, 0, { done: false });
    expect(r.items[0]).toMatchObject({ status: null, ms: 0 });
  });
  it('fixes a finished run and ticks the lists; no time means no average', () => {
    const r = newRun(0, 'd', 'a');
    markRun(r, M, 'done'); finishRun(r, 2 * M);
    const i = at(r, 'pigeon');
    editItem(r, 9 * M, i, { done: true, ms: 0 });
    expect(r.cur).toBe(null);
    expect(runAsSession(r).exercises.map(e => e.exerciseId)).toEqual(['ex-modified-pigeon']);
    expect(Object.keys(averageMs([r]))).toEqual(['pogo']);
    editItem(r, 9 * M, i, { done: true, ms: 90 * S });
    expect(averageMs([r]).pigeon).toBe(90 * S);
    editItem(r, 9 * M, i, { done: false });
    expect(r.items[i].status).toBe('skip');
  });
});

describe('sets', () => {
  it('reads the usual sets from the dose', () => {
    const of = k => { const it = MORNING_SECTIONS.flatMap(s => s.items).find(x => x[0] === k); return baseSets(k, it[2]); };
    expect(['star', 'cop', 'pronation', 'brachio', 'needle', 'kneeling', 'pogo', 'tspine'].map(of)).toEqual([3, 3, 2, 3, 3, 2, 1, 1]);
  });
  it('times each set and counts the ones he did', () => {
    const r = newRun(0, 'd', 'a');
    r.cur = at(r, 'star');
    markSet(r, 30 * S); markSet(r, 70 * S); markRun(r, 100 * S, 'done');
    const it = r.items[at(r, 'star')];
    expect(it.laps).toEqual([30 * S, 40 * S, 30 * S]);
    expect(setsText(it)).toBe('3 sets: 0:30, 0:40, 0:30');
    const q = newRun(0, 'd', 'b'); q.cur = at(q, 'star');
    markSet(q, 30 * S); markRun(q, 60 * S, 'done');
    expect(setsOf(q.items[at(q, 'star')])).toBe(2);
    expect(averageMs([q]).star).toBe(90 * S); // two of three sets count as a full-length estimate
  });
  it('a chosen number of sets sticks, changes the dose and the estimate; Copenhagens stay with the plan', () => {
    const r = newRun(0, '2026-12-30', 'a');
    for (const [k, n] of [['star', 4], ['cop', 1]]) { editItem(r, M, at(r, k), { done: true, ms: n * 40 * S, sets: n }); }
    finishRun(r, 2 * M);
    expect(chosenSets([r])).toEqual({ star: 4 });
    const items = buildPlan({ ...none, runs: [r] }, '2026-12-31', { limit: 45 }).sections.flatMap(s => s.items);
    expect(items.find(i => i.key === 'star')).toMatchObject({ sets: 4, est: 160, dose: '4 × 25 sec each side' });
    expect(items.find(i => i.key === 'cop').sets).toBe(3);
  });
  it('reads runs saved before sets existed, and keeps the number in range', () => {
    expect(setsOf({ rounds: 2 })).toBe(2);
    expect(setsOf({ sets: '<img src=x>' })).toBe(1);
    expect(setSets({ key: 'cop', rounds: 2, dose: '2 rounds: x' }, 3)).toMatchObject({ sets: 3, scale: 1, dose: '3 rounds: x' });
    expect(setSets({ key: 'pogo', dose: '' }, 99).sets).toBe(12);
  });
});
