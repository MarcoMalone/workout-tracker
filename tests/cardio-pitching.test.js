import { describe, it, expect } from 'vitest';
import { makeCardio, cardioMinutes, liftingMinutes, cardioLine } from '../cardio.js';
import { pitchArmA, PITCHING_TEMPLATE_IDS } from '../migrate-data.js';
import { buildSessionSummary } from '../claude-api.js';

describe('cardio in a workout', () => {
  it('builds an entry and needs minutes', () => {
    expect(makeCardio({ type: 'Stair stepper', minutes: '15', level: '8', distance: '', calories: '' }, 'c1'))
      .toEqual({ id: 'c1', type: 'Stair stepper', minutes: 15, level: 8, distance: null, calories: null });
    expect(makeCardio({ type: 'Bike', minutes: '' })).toBe(null);
    expect(makeCardio({ type: 'Weird', minutes: 5 }, 'c2').type).toBe('Other');
  });
  it('subtracts cardio from the clock time and keeps it on its own line', () => {
    const entry = { id: 'c', type: 'Stair stepper', minutes: 15, level: 8 };
    const session = { date: '2026-12-18', templateName: 'Arm B', startedAt: 1, finishedAt: 1 + 75 * 60000, exercises: [], cardio: [entry] };
    expect(cardioMinutes(session)).toBe(15);
    expect(liftingMinutes(session)).toBe(60);
    expect(cardioLine(entry)).toBe('15 min Stair stepper · level 8');
    const sum = buildSessionSummary(session);
    expect(sum).toContain('Cardio: 15 min Stair stepper · level 8');
    expect(sum).toContain('60 min lifting + 15 min cardio');
    expect(liftingMinutes({ ...session, startedAt: null })).toBe(null);
  });
});

describe('pitching templates', () => {
  it('Arm A (Thrower) becomes Arm A (Pitching): slow-eccentric hammer curl in, Arnold press optional', () => {
    const t = pitchArmA({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', exercises: [
      { exerciseId: 'ex-semi-pronated-db-curls', order: 0 },
      { exerciseId: 'ex-hammer-curls', defaultSets: 2, targetReps: 10, optional: true, order: 1 },
      { exerciseId: 'ex-bottoms-up-kb-arnold-press', defaultSets: 3, targetReps: 8, order: 2 },
    ] });
    expect(t.name).toBe('Arm A (Pitching)');
    expect(t.exercises[1]).toMatchObject({ exerciseId: 'ex-incline-hammer-curl-eccentric', defaultSets: 3, targetReps: 8 });
    expect(t.exercises[1].optional).toBeUndefined();
    expect(t.exercises[2].optional).toBe(true);
    const again = pitchArmA(t);
    expect(again.exercises.filter(e => e.exerciseId === 'ex-incline-hammer-curl-eccentric')).toHaveLength(1);
  });
  it('three new pitching templates', () => { expect(PITCHING_TEMPLATE_IDS).toHaveLength(3); });
});
