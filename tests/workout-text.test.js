import { test, expect } from 'vitest';
import { parseWorkoutText, nameKey } from '../workout-text.js';
const LIB = [{ name: 'Leg Press', bodyPartGroup: 'legs' }, { name: 'Push-Ups', bodyPartGroup: 'arms' }, { name: 'Plank', bodyPartGroup: 'core' }, { name: 'DB Bench', bodyPartGroup: 'arms' }];
const one = line => { const e = parseWorkoutText(line, LIB).workouts[0].exercises[0]; return [e.name, e.sets, e.reps, e.seconds, e.weight]; };

test.each([
  ['Bench 3x8 135', ['Bench', 3, 8, null, 135]],
  ['Bench 135 3x8', ['Bench', 3, 8, null, 135]],
  ['- Bench Press: 3 x 8-10 @ 135 lbs', ['Bench Press', 3, 8, null, 135]],
  ['1. Squat 5×5 225lb', ['Squat', 5, 5, null, 225]],
  ['• Incline DB press – 4 sets of 10 reps', ['Incline DB press', 4, 10, null, null]],
  ['3x10 Lat pulldown', ['Lat pulldown', 3, 10, null, null]],
  ['Plank 3 x 45 sec', ['Plank', 3, null, 45, null]],
  ['Plank 3x1 min', ['Plank', 3, null, 60, null]],
  ['Dead hang 30s', ['Dead hang', 3, null, 30, null]],
  ['Curls 12/10/8', ['Curls', 3, 12, null, null]],
  ['Curls 3x12/10/8 25 lbs', ['Curls', 3, 12, null, 25]],
  ['Bench 135x8, 135x8, 145x6', ['Bench', 3, 8, null, 135]],
  ['Bench 135x8x3', ['Bench', 3, 8, null, 135]],
  ['Bench 3x8x135', ['Bench', 3, 8, null, 135]],
  ['Pull ups 3 x failure', ['Pull ups', 3, null, null, null]],
  ['Goblet squat 3x10 20kg', ['Goblet squat', 3, 10, null, 44]],
  ['[ ] Push ups 3x15', ['Push ups', 3, 15, null, null]],
  ['90/90 hip switches 2x10', ['90/90 hip switches', 2, 10, null, null]],
  ['Bench\t3\t8\t135', ['Bench', 3, 8, null, 135]],
])('%s', (line, want) => expect(one(line)).toEqual(want));

test('each side is read as per side', () => {
  const e = parseWorkoutText('Split squat 3x8 each leg').workouts[0].exercises[0];
  expect(e).toMatchObject({ name: 'Split squat', sets: 3, reps: 8, perSide: true });
});

test('headings split a note into workouts', () => {
  const { workouts } = parseWorkoutText(`Push Day
Bench 3x8 135
Push ups

Day 2: Legs
- Leg press 3x12
- Calf raises 3x15

Dad's hotel special
Burpees 3x10`, LIB);
  expect(workouts.map(w => [w.name, w.group, w.exercises.map(e => e.name)])).toEqual([
    ['Push Day', 'arms', ['Bench', 'Push ups']],
    ['Day 2: Legs', 'legs', ['Leg press', 'Calf raises']],
    ["Dad's hotel special", 'arms', ['Burpees']],
  ]);
});

test('numbers under the name belong to that exercise', () => {
  const { workouts } = parseWorkoutText(`Bench press
3x8 135
Squat
Set 1: 185x5
Set 2: 205x5`);
  expect(workouts).toHaveLength(1);
  expect(workouts[0].exercises).toEqual([
    { name: 'Bench press', sets: 3, reps: 8, seconds: null, weight: 135, perSide: false },
    { name: 'Squat', sets: 2, reps: 5, seconds: null, weight: 185, perSide: false },
  ]);
});

test('lines it cannot use are reported, not dropped', () => {
  const r = parseWorkoutText(`Legs
Rest 90 sec between sets
Leg press 3x12
Remember to keep your knees out over the toes on these.`, LIB);
  expect(r.workouts[0].exercises).toHaveLength(1);
  expect(r.skipped).toEqual(['Rest 90 sec between sets', 'Remember to keep your knees out over the toes on these.']);
});

test('empty or wordless input gives nothing', () => {
  for (const t of ['', '   \n ', '123']) expect(parseWorkoutText(t).workouts).toEqual([]);
});

test('names match across plurals, short forms and order', () => {
  expect(nameKey('push ups')).toBe(nameKey('Push-Ups'));
  expect(nameKey('Dumbbell bench')).toBe(nameKey('DB Bench'));
  expect(nameKey('Bench')).not.toBe(nameKey('DB Bench'));
});
