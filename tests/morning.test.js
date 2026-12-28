import { describe, it, expect } from 'vitest';
import { newRun, markRun, jumpRun, pauseRun, resumeRun, finishRun, totalMs, itemMs, averageMs, runAsSession, linkMorningGoals, sectionTimes, clock, morningNoteFor } from '../morning.js';
import { itemsCoveredBySession, checklistStatus } from '../metrics.js';
import { applyPtDec18 } from '../migrate-data.js';

const MIN = 60000;
describe('morning routine timer', () => {
  it('times each exercise and moves on', () => {
    const r = newRun(0, '2026-12-29', 'a');
    markRun(r, 2 * MIN, 'done');
    expect(r.items[0]).toMatchObject({ status: 'done', ms: 2 * MIN });
    expect(r.cur).toBe(1);
    expect(itemMs(r, 1, 3 * MIN)).toBe(MIN);
  });
  it('a pause counts toward neither clock', () => {
    const r = newRun(0, 'd', 'a');
    pauseRun(r, MIN);
    expect(totalMs(r, 9 * MIN)).toBe(MIN);
    resumeRun(r, 10 * MIN);
    markRun(r, 11 * MIN, 'done');
    expect(r.items[0].ms).toBe(2 * MIN);
    expect(totalMs(r, 11 * MIN)).toBe(2 * MIN);
  });
  it('jumping keeps partial time, then returns to what was left open', () => {
    const r = newRun(0, 'd', 'a');
    const last = r.items.length - 1;
    jumpRun(r, MIN, last);
    markRun(r, 3 * MIN, 'done');
    expect(r.cur).toBe(0);
    markRun(r, 4 * MIN, 'done');
    expect(r.items[0].ms).toBe(2 * MIN);
    expect(r.items[last].ms).toBe(2 * MIN);
  });
  it('must-do items jumped over come before optional ones', () => {
    const mk = key => ({ key, name: key, exerciseIds: [] });
    const r = newRun(0, 'd', 'a', { slot: 'morning', sections: [{ id: 'must', title: 'M', items: [mk('a'), mk('b')] }, { id: 't1', title: 'T', items: [mk('c')] }] });
    jumpRun(r, 1, 1); markRun(r, 2, 'done');
    expect(r.items[r.cur].key).toBe('a');
  });
  it('unmarked and skipped exercises are not done and do not tick or average', () => {
    const r = newRun(0, 'd', 'a');
    markRun(r, MIN, 'done'); markRun(r, 2 * MIN, 'skip');
    finishRun(r, 5 * MIN);
    expect(totalMs(r, 99 * MIN)).toBe(5 * MIN);
    expect(Object.keys(averageMs([r]))).toEqual(['pogo']);
    expect(runAsSession(r).exercises).toEqual([]);
    expect(sectionTimes(r)[0]).toMatchObject({ done: 1, ms: 5 * MIN });
    expect(morningNoteFor([r])).toContain('5 min; did Pogo jumps');
  });
  it('the core ticks one must-do PT item; adding the four on top of the extras finishes PT', () => {
    const goal = applyPtDec18({ id: 'goal-daily-pt', items: [] }, '2026-12-28');
    linkMorningGoals([goal]);
    expect(linkMorningGoals([goal])).toBe(false);
    const r = newRun(0, 'd', 'a');
    r.items.filter(i => i.section !== 'extra').forEach(i => { i.status = 'done'; });
    expect(checklistStatus(goal, itemsCoveredBySession(goal, runAsSession(r))).reqDone).toBe(1);
    r.items.forEach(i => { i.status = 'done'; });
    expect(checklistStatus(goal, itemsCoveredBySession(goal, runAsSession(r))).done).toBe(true);
  });
  it('formats clocks', () => { expect(clock(65000)).toBe('1:05'); expect(clock(3725000)).toBe('1:02:05'); });
});
