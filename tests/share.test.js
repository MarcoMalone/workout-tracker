import { describe, it, expect } from 'vitest';
import { setsText, exerciseChange, topSet, buildShareModel } from '../share.js';

const S = (weight, reps, extra = {}) => ({ weight, reps, seconds: null, side: null, isDropSet: false, ...extra });

describe('set text', () => {
  it('collapses identical sets', () => {
    expect(setsText({ sets: [S(45, 12), S(45, 12), S(45, 12)] })).toBe('3 × 12 @ 45 lb');
  });
  it('lists different sets', () => {
    expect(setsText({ sets: [S(115, 10), S(110, 8), S(100, 6)] })).toBe('115×10, 110×8, 100×6 lb');
  });
  it('folds matching sides into each side', () => {
    const sets = [S(25, 12, { side: 'L' }), S(25, 12, { side: 'R' }), S(15, 12, { side: 'L' }), S(15, 12, { side: 'R' })];
    expect(setsText({ sets })).toBe('25×12, 15×12 lb each side');
  });
  it('handles timed and bodyweight sets and skips empty rows', () => {
    expect(setsText({ sets: [S(null, null, { seconds: 30 }), S(null, null, { seconds: 30 }), S(null, null)] })).toBe('2 × 30s');
    expect(setsText({ sets: [S(null, 9), S(null, 5)] })).toBe('9, 5 reps');
  });
  it('marks drop sets', () => {
    expect(setsText({ sets: [S(50, 10), S(30, 8, { isDropSet: true })] })).toBe('50×10, 30×8 (drop) lb');
  });
});

describe('change since last time', () => {
  it('compares the top set, ignoring drop sets', () => {
    expect(topSet({ sets: [S(50, 10), S(80, 3, { isDropSet: true })] })).toEqual({ w: 50, r: 10, sec: 0 });
    expect(exerciseChange({ sets: [S(30, 12)] }, { sets: [S(27.5, 12)] })).toEqual({ kind: 'up', text: '+2.5 lb' });
    expect(exerciseChange({ sets: [S(30, 10)] }, { sets: [S(30, 12)] })).toEqual({ kind: 'down', text: '−2 reps' });
    expect(exerciseChange({ sets: [S(30, 12)] }, { sets: [S(30, 12)] }).kind).toBe('same');
    expect(exerciseChange({ sets: [S(30, 12)] }, null).kind).toBe('new');
  });
});

describe('share model', () => {
  const old = { id: 'a', date: '2026-12-01', startedAt: 1, templateId: 't1', exercises: [
    { exerciseId: 'bench', sets: [S(45, 12), S(45, 12)] },
    { exerciseId: 'fly', sets: [S(50, 12), S(50, 12), S(50, 12)] },
  ] };
  const now = { id: 'b', date: '2026-12-08', startedAt: 2, templateId: 't1', templateName: 'Arm B', exercises: [
    { exerciseId: 'pt-iso', exerciseName: 'Isometrics', sets: [S(null, null, { seconds: 20 })] },
    { exerciseId: 'bench', exerciseName: 'DB Bench', sets: [S(50, 12), S(50, 12)] },
    { exerciseId: 'press', exerciseName: 'Press', sets: [] },
  ] };
  it('hides PT unless asked, drops empty exercises, flags a PR', () => {
    const m = buildShareModel(now, [old, now], {}, new Set(['pt-iso']));
    expect(m.exercises.map(e => e.name)).toEqual(['DB Bench']);
    expect(m.hiddenPT).toBe(1);
    expect(m.exercises[0].pr).toBe(true);
    expect(m.exercises[0].change.text).toBe('+5 lb');
    expect(buildShareModel(now, [old, now], {}, new Set(['pt-iso']), { showPT: true }).exercises).toHaveLength(2);
  });
  it('compares like for like, not skipped exercises', () => {
    const m = buildShareModel(now, [old, now], {}, new Set());
    expect(m.compare).toMatchObject({ basis: 'workout', count: 1, was: 1080, now: 1200 });
  });
  it('metrics start off unless asked', () => {
    expect(buildShareModel(now, [old], {}, new Set()).showMetrics).toBe(false);
    expect(buildShareModel(now, [old], {}, new Set(), { showMetrics: true }).showMetrics).toBe(true);
  });
});
