import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { initDB, _resetForTest, getTemplates, getExercises } from '../db.js';
import { parseTemplateJSON, importTemplate, readPasted } from '../template-import.js';

// ── parseTemplateJSON (pure) ──────────────────────────────────────────────────
test('parses a clean template', () => {
  const p = parseTemplateJSON('{"name":"Push","group":"arms","exercises":[{"name":"Bench","sets":3,"reps":8}]}');
  expect(p.name).toBe('Push');
  expect(p.group).toBe('arms');
  expect(p.exercises[0]).toEqual({ name: 'Bench', sets: 3, reps: 8, seconds: null, weight: null });
});

test('tolerates prose around the JSON and defaults group + sets', () => {
  const p = parseTemplateJSON('Here you go!\n{"name":"X","exercises":[{"name":"Y"}]}\nEnjoy');
  expect(p.group).toBe('arms');
  expect(p.exercises[0].sets).toBe(3);
  expect(p.exercises[0].reps).toBeNull();
});

test('invalid group falls back to arms; seconds recognized over reps', () => {
  const p = parseTemplateJSON('{"name":"C","group":"chest","exercises":[{"name":"Plank","seconds":45}]}');
  expect(p.group).toBe('arms');
  expect(p.exercises[0].seconds).toBe(45);
  expect(p.exercises[0].reps).toBeNull();
});

test('throws friendly errors on bad input', () => {
  expect(() => parseTemplateJSON('{"exercises":[{"name":"Y"}]}')).toThrow(/name/);
  expect(() => parseTemplateJSON('{"name":"X","exercises":[]}')).toThrow(/at least one/);
  expect(() => parseTemplateJSON('no json here')).toThrow(/Could not find/);
  expect(() => parseTemplateJSON('{ not valid }')).toThrow(/typo/);
});

// ── importTemplate (DB round-trip) ────────────────────────────────────────────
describe('importTemplate', () => {
  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    _resetForTest();
    await initDB();
  });

  test('creates missing exercises and adds the template', async () => {
    const parsed = parseTemplateJSON('{"name":"My Push","group":"arms","exercises":[{"name":"Bench Press","sets":3,"reps":8},{"name":"Plank","seconds":45}]}');
    const res = await importTemplate(parsed);
    expect(res.exerciseCount).toBe(2);

    const tpls = await getTemplates();
    expect(tpls).toHaveLength(1);
    expect(tpls[0].name).toBe('My Push');

    const exs = await getExercises();
    expect(exs.some(e => e.name === 'Bench Press')).toBe(true);
    const plank = exs.find(e => e.name === 'Plank');
    expect(plank.isTimed).toBe(true);

    const tEx = tpls[0].exercises.find(x => x.exerciseId === plank.id);
    expect(tEx.defaultSeconds).toBe(45);
    expect(tEx.targetReps).toBeNull();
  });

  test('reuses an existing exercise by name instead of duplicating', async () => {
    await importTemplate(parseTemplateJSON('{"name":"A","group":"arms","exercises":[{"name":"Bench Press","sets":3,"reps":8}]}'));
    await importTemplate(parseTemplateJSON('{"name":"B","group":"arms","exercises":[{"name":"Bench Press","sets":4,"reps":6}]}'));
    const benches = (await getExercises()).filter(e => e.name === 'Bench Press');
    expect(benches).toHaveLength(1);
    expect(await getTemplates()).toHaveLength(2);
  });
});

describe('from notes', () => {
  beforeEach(async () => { globalThis.indexedDB = new IDBFactory(); _resetForTest(); await initDB(); });

  test('uses the library entry for a near-match, but not a timed one for reps', async () => {
    const { addExercise } = await import('../db.js');
    await addExercise({ id: 'ex-pu', name: 'Push-Ups', bodyPartGroup: 'arms', isTimed: false });
    await addExercise({ id: 'ex-sp', name: 'Side Plank', bodyPartGroup: 'core', isTimed: true });
    const { workouts } = readPasted('Home\npush ups 3x12\nside plank 3x10\nside planks 2x30s\nStep down 2x8 each leg', await getExercises());
    await importTemplate(workouts[0]);
    const [t] = await getTemplates();
    const exs = await getExercises();
    expect(t.name).toBe('Home');
    expect(t.exercises[0]).toMatchObject({ exerciseId: 'ex-pu', defaultSets: 3, targetReps: 12 });
    expect(t.exercises[1].exerciseId).not.toBe('ex-sp');
    expect(t.exercises[1].targetReps).toBe(10);
    expect(t.exercises[2]).toMatchObject({ exerciseId: 'ex-sp', defaultSeconds: 30, targetReps: null });
    expect(exs.find(e => e.id === t.exercises[3].exerciseId).isUnilateral).toBe(true);
  });

  test('still reads the JSON format, and says what to do when nothing is found', () => {
    expect(readPasted('{"name":"X","exercises":[{"name":"Y"}]}', []).workouts[0].name).toBe('X');
    expect(() => readPasted('hello there.', [])).toThrow(/one exercise on each line/);
  });
});
