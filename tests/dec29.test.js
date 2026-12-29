import { describe, it, expect } from 'vitest';
import { buildPlan, doneDates } from '../plan.js';
import { linkMorningGoals, newRun, runAsSession } from '../morning.js';
import { sleepToHours, hoursToSleep, sameItemElsewhere, itemsCoveredBySession, checklistStatus } from '../metrics.js';
import { applyPtDec18, MOBILITY_ITEMS } from '../migrate-data.js';
import { readinessNoteFor } from '../ui-coach.js';

const lists = () => {
  const goals = [applyPtDec18({ id: 'goal-daily-pt', items: [] }, '2026-12-18'),
    { id: 'goal-mobility', doneMin: 3, items: MOBILITY_ITEMS.map(([title, detail, exerciseIds], i) => ({ id: `mob-${i + 1}`, title, detail, exerciseIds: [...exerciseIds] })) }];
  linkMorningGoals(goals);
  return goals;
};

describe('sleep in hours and minutes', () => {
  it('converts both ways', () => {
    expect(sleepToHours('8', '7')).toBe(8.12);
    expect(sleepToHours('', '')).toBe(null);
    expect(sleepToHours('7', '')).toBe(7);
    expect(sleepToHours('8', '75')).toBeNaN();
    expect(hoursToSleep(undefined)).toBe(null);
    for (let m = 0; m < 60; m++) expect(hoursToSleep(sleepToHours(8, m))).toEqual({ h: 8, m });
    expect(readinessNoteFor({ sleep: 3, energy: 3, soreness: 2, mood: 3, sleepHours: 8.12 })).toContain('8h 7m sleep');
  });
});

describe('one name per exercise', () => {
  it('renames once, keeps ids and his own detail, and links the two lists', () => {
    const goals = lists();
    expect(goals[1].items.map(i => i.title).slice(1, 3)).toEqual(['Seated hip rotations', 'Open books (thoracic rotation)']);
    expect(linkMorningGoals(goals)).toBe(false);
    const own = [{ id: 'g', items: [{ id: 'x', title: '90/90 hip switches', detail: 'mine' }] }];
    linkMorningGoals(own);
    expect(own[0].items[0]).toMatchObject({ id: 'x', title: 'Seated hip rotations', detail: 'mine' });
    const pt = goals[0].items.find(i => i.title === 'Seated hip rotations');
    expect(sameItemElsewhere(goals, 'goal-daily-pt', pt.id).map(x => [x.goal.id, x.ids])).toEqual([['goal-mobility', ['mob-2']]]);
    expect(sameItemElsewhere(goals, 'goal-mobility', 'mob-2')[0].ids).toEqual([pt.id]);
  });
  it('older runs still count', () => {
    expect([...doneDates({ runs: [{ date: 'd', items: [{ key: 'ninety', status: 'done' }] }] }).seatedhip]).toEqual(['d']);
  });
});

describe('the plan covers the checklists', () => {
  it('finishes PT every day, and Mobility from 30 minutes, over three weeks', () => {
    for (const limit of [15, 30, 45]) for (const threw of [false, true]) {
      const goals = lists(), runs = [];
      for (let d = 1; d <= 21; d++) {
        const day = `2027-01-${String(d).padStart(2, '0')}`;
        const p = buildPlan({ runs, goals, checks: {}, sessions: [] }, day, { limit, threw });
        const r = newRun(0, day, day, p);
        r.items.filter(i => i.section === 'must').forEach(i => { i.status = 'done'; i.ms = i.est * 1000; });
        runs.push(r);
        const done = g => checklistStatus(g, itemsCoveredBySession(g, runAsSession(r))).done;
        expect(done(goals[0])).toBe(true);
        if (limit >= 30) { expect(done(goals[1])).toBe(true); expect(p.mustSec).toBeLessThanOrEqual(limit * 60); }
      }
    }
  });
  it('keeps the squat twists right behind the squat holds', () => {
    for (const limit of [15, 30, 45]) for (const slot of ['morning', 'night']) for (const s of buildPlan({ runs: [], goals: [], checks: {}, sessions: [] }, '2027-01-01', { limit }, slot).sections) {
      const k = s.items.map(i => i.key);
      expect(k.includes('squattwist')).toBe(k.includes('squat'));
      if (k.includes('squat')) expect(k[k.indexOf('squat') + 1]).toBe('squattwist');
    }
  });
});
