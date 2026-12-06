import { describe, test, expect } from 'vitest';
import { buildCheckinBuildRequest, buildTemplateFromPrescription, buildPreWorkoutContext, buildPrescribedWorkoutPrompt } from '../claude-api.js';

describe('coach check-in', () => {
  test('pre-workout prompt is a free check-in, not tied to one body part', () => {
    const { system, userMessage } = buildPreWorkoutContext([], 'sick 4 days, late night, legs mostly', '', '');
    expect(system).toMatch(/mix of arms, legs and core/);
    expect(userMessage).toMatch(/Check-in: sick 4 days/);
  });

  test('build request carries the check-in, status and the coach advice', () => {
    const r = buildCheckinBuildRequest('40 min, mostly legs', 'Do goblet squats 3x8 and curls 2x12', 'Daily PT: 0/10 today');
    expect(r).toMatch(/40 min, mostly legs/);
    expect(r).toMatch(/Daily PT: 0\/10/);
    expect(r).toMatch(/goblet squats 3x8/);
    expect(r).toMatch(/Mix arms, legs and core/);
    expect(buildCheckinBuildRequest('a', 'b')).not.toMatch(/status today/);
  });

  test('builder prompt allows a mixed workout with per-exercise areas', () => {
    const { system } = buildPrescribedWorkoutPrompt('x', [], '', '', []);
    expect(system).toMatch(/may MIX arms, legs and core/);
  });

  test('new exercises in a mixed workout keep their own body part', () => {
    let n = 0;
    const built = buildTemplateFromPrescription({
      name: 'Mixed', bodyPartGroup: 'legs',
      exercises: [
        { exerciseId: null, name: 'Zercher Squat', bodyPartGroup: 'legs', sets: 3, reps: 8, weight: 95 },
        { exerciseId: null, name: 'Spider Curl', bodyPartGroup: 'arms', sets: 2, reps: 12, weight: 20 },
        { exerciseId: null, name: 'Odd Thing', bodyPartGroup: 'cardio', sets: 2, reps: 10 },
      ],
    }, [], () => `id${n++}`);
    expect(built.template.bodyPartGroup).toBe('legs');
    expect(built.newExercises.map(e => e.bodyPartGroup)).toEqual(['legs', 'arms', 'legs']);
  });
});
