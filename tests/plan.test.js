import { describe, it, expect } from 'vitest';
import { buildPlan, suggestWorkout, CATALOG, doneDates } from '../plan.js';
import { newRun, markRun, finishRun, averageMs, linkMorningGoals, runAsSession, setSets, MORNING_SECTIONS } from '../morning.js';
import { itemsCoveredBySession, checklistStatus } from '../metrics.js';
import { applyPtDec18 } from '../migrate-data.js';

const T = '2026-12-29', Y = '2026-12-28';
const none = { runs: [], goals: [], checks: {}, sessions: [] };
const keys = s => (s ? s.items.map(i => i.key) : []);
const all = p => p.sections.flatMap(keys);
const sec = (p, id) => p.sections.find(s => s.id === id);
const ran = (date, ks) => ({ id: date, date, startedAt: 0, finishedAt: 1, items: ks.map(key => ({ key, status: 'done', ms: 60000 })) });
const lift = (date, group, templateId, exs = []) => ({ date, bodyPartGroup: group, templateId, exercises: exs.map(id => ({ exerciseId: id, sets: Array(6).fill({ reps: 10 }) })) });

describe('daily plan', () => {
  it('has a rule for every exercise and lists each once', () => {
    expect(CATALOG.every(i => i.est > 0 && i.weight > 0)).toBe(true);
    expect(MORNING_SECTIONS.flatMap(s => s.items).every(([k]) => CATALOG.some(c => c.key === k))).toBe(true);
    const a = all(buildPlan(none, T));
    expect(new Set(a).size).toBe(a.length);
    expect(a.length).toBe(CATALOG.length);
  });
  it('fits the limit, always keeps the required work, and finishes his PT', () => {
    for (const limit of [30, 45]) {
      const p = buildPlan(none, T, { limit });
      expect(p.mustSec).toBeLessThanOrEqual(limit * 60);
      expect(p.mustSec).toBeGreaterThan(limit * 60 - 120);
    }
    const p15 = buildPlan(none, T, { limit: 15 });
    expect(keys(sec(p15, 'must'))).toEqual(expect.arrayContaining(['cop', 'seatedhip', 'kneeling', 'thomas', 'pigeon', 'overcoming', 'pronation']));
    const goal = applyPtDec18({ id: 'goal-daily-pt', items: [] }, Y);
    linkMorningGoals([goal]);
    const run = newRun(0, T, 'x', buildPlan(none, T));
    run.items.filter(i => i.section === 'must').forEach(i => { i.status = 'done'; });
    expect(checklistStatus(goal, itemsCoveredBySession(goal, runAsSession(run))).done).toBe(true);
  });
  it('brings back what was missed ahead of what was done yesterday', () => {
    const fill = keys(sec(buildPlan(none, T), 'must')).filter(k => !['cop', 'seatedhip', 'kneeling', 'thomas', 'pigeon', 'overcoming', 'pronation'].includes(k));
    const next = keys(sec(buildPlan({ ...none, runs: [ran('2026-12-25', CATALOG.map(c => c.key)), ran(Y, fill)] }, T), 'must'));
    expect(next.filter(k => fill.includes(k)).length).toBeLessThan(fill.length);
  });
  it('uses his own times', () => {
    const p = buildPlan({ ...none, runs: [{ ...ran(Y, ['pigeon']), items: [{ key: 'pigeon', status: 'done', ms: 400000 }] }] }, T);
    expect(sec(p, 'must').items.find(i => i.key === 'pigeon').est).toBe(400);
  });
  it('holds band work after a shoulder day or throwing, and never on back-to-back days', () => {
    const bands = ['bander', 'bandir', 'band9er', 'rower'];
    const hit = p => keys(sec(p, 'must')).some(k => bands.includes(k)) || keys(sec(p, 't1')).some(k => bands.includes(k));
    expect(hit(buildPlan({ ...none, sessions: [lift(Y, 'arms', 'x', ['ex-db-bench'])] }, T, { limit: 45 }))).toBe(false);
    expect(hit(buildPlan(none, T, { limit: 45, threw: true }))).toBe(false);
    expect(hit(buildPlan({ ...none, sessions: [lift(Y, 'legs', 'x', ['ex-leg-press'])] }, T, { limit: 45 }))).toBe(true);
    expect(hit(buildPlan({ ...none, runs: [ran(Y, bands)] }, T, { limit: 45 }))).toBe(false);
  });
  it('tired means 2 Copenhagen rounds, and they do not shorten the average', () => {
    const cop = sec(buildPlan(none, T, { tired: true }), 'must').items.find(i => i.key === 'cop');
    expect(cop).toMatchObject({ sets: 2, est: 220, dose: '2 rounds: right 30 sec, 10 bridges, left 30 sec' });
    const it2 = setSets({ key: 'cop', dose: '3 rounds', status: 'done', ms: 200000 }, 2);
    expect(Math.round(averageMs([{ items: [it2] }]).cop)).toBe(300000);
  });
  it('tonight repeats the isometrics and wrist work, adds what was missed, and skips what was done', () => {
    const p = buildPlan({ ...none, runs: [ran(T, ['overcoming', 'wrist', 'cop', 'kneeling', 'baby'])] }, T, {}, 'night');
    expect(keys(sec(p, 'must'))).toEqual(expect.arrayContaining(['overcoming', 'wrist', 'flexbar', 'pigeon']));
    expect(all(p)).not.toContain('cop');
    expect(all(p)).not.toContain('baby');
  });
  it('reads ticks and workouts as done dates', () => {
    const goals = [{ id: 'g', items: [{ id: 'a', exerciseIds: ['ex-modified-pigeon'] }] }];
    const d = doneDates({ goals, checks: { g: { [Y]: ['a'] } }, sessions: [lift(T, 'legs', 'x', ['ex-side-star-plank'])] });
    expect([...d.pigeon]).toEqual([Y]);
    expect([...d.star]).toEqual([T]);
  });
});

describe("today's lift", () => {
  const tpls = ['tpl-arm-a-thrower', 'tpl-arm-b-pitching', 'tpl-legs-a-pitching', 'tpl-legs-b-pitching'].map(id => ({ id, name: id }));
  it('alternates halves and picks the older day', () => {
    const s = [lift('2026-12-20', 'legs', 'tpl-legs-b'), lift('2026-12-22', 'legs', 'tpl-legs-a'), lift('2026-12-26', 'arms', 'x')];
    expect(suggestWorkout(s, tpls, T).templateId).toBe('tpl-legs-b-pitching');
  });
  it('rests after two days in a row, moves off arms after throwing, and stops once done', () => {
    expect(suggestWorkout([lift(Y, 'arms', 'x'), lift('2026-12-27', 'legs', 'y')], tpls, T).rest).toBe(true);
    expect(suggestWorkout([lift('2026-12-26', 'legs', 'y')], tpls, T, { threw: true }).templateId).toMatch(/legs/);
    expect(suggestWorkout([lift(T, 'arms', 'x')], tpls, T).done).toBe(true);
    expect(suggestWorkout([], [], T)).toBe(null);
  });
});
