import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { initDB, addTemplate, getTemplate, addExercise, getExercise, getSetting, setSetting, _resetForTest } from '../db.js';

// Marco's real device already ran the Jul-2026 legs rework (v3), so the one-time
// force-sync of the canonical leg templates is skipped there — only the targeted
// ensureX patches mutate his existing templates. Set this to reproduce that path;
// without it, a fresh DB force-syncs the canonical templates over any seed.
const REWORK_DONE = () => setSetting('tplSync_legsRework_2026_07_v3', true);
const DEC10_DONE = async () => { for (const k of ['goalSync_dailyPt_2026_12_10', 'tplSync_legsAHipIR_2026_12', 'tplSync_armBTricepPair_2026_12', 'tplSync_armBForearmPick_2026_12', 'tplSync_abStirPot_2026_12', 'daySync_4amCutoff_2026_12_15', 'goalSync_dailyPt_2026_12_18', 'goalSync_mobility_2026_12_18', 'tplSync_shoulderDec18_2026_12']) await setSetting(k, true); };
import { migrateNewTemplates } from '../migrate-data.js';

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  _resetForTest();
  await initDB();
  // The Dec-18 patches are tested on their own at the end of this file.
  for (const k of DEC18_KEYS) await setSetting(k, true);
});
const DEC18_KEYS = ['goalSync_dailyPt_2026_12_18', 'goalSync_mobility_2026_12_18', 'tplSync_shoulderDec18_2026_12', 'tplSync_pitching_2026_12_18'];

test('pulldown rotation: patches Arm A pulldown into a grip auto rotation (underhand added Dec 22), preserves other slots', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-mn-lat-pulldown', defaultSets: 3, targetReps: 12, order: 0 },
    { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, order: 1 },
  ] });
  await migrateNewTemplates();
  const armA = await getTemplate('tpl-arm-a');
  expect(armA.exercises[0].exerciseId).toBe('ex-cg-lat-pulldown');
  expect(armA.exercises[0].variantIds).toEqual(['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown', 'ex-ug-lat-pulldown']);
  expect(armA.exercises[0].variantMode).toBe('auto');
  expect(armA.exercises[1].exerciseId).toBe('ex-pallof-press'); // untouched
  expect(await getSetting('tplSync_pulldownRotation_2026_07')).toBe(true);
});

test('row rotation: patches Arm A seated-row slot into a close → wide auto rotation', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-seated-cable-rows', defaultSets: 3, targetReps: 12, order: 0 },
  ] });
  await migrateNewTemplates();
  const slot = (await getTemplate('tpl-arm-a')).exercises[0];
  expect(slot.variantIds).toEqual(['ex-seated-cable-rows', 'ex-wide-grip-row']);
  expect(slot.variantMode).toBe('auto');
  expect(await getSetting('tplSync_rowRotation_2026_07')).toBe(true);
});

test('legs A Nordic: patches Marco\'s goblet slot into the Nordic-curl choice slot, keeps position', async () => {
  await DEC10_DONE(); // later 12-10 patches tested in dec10-changes.test.js
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-a', name: 'Legs A', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-bulgarian-split-squat', defaultSets: 3, targetReps: 10, order: 0 },
    { exerciseId: 'ex-sumo-goblet-squat', defaultSets: 3, targetReps: 12, defaultWeight: 25, order: 5 },
  ] });
  await migrateNewTemplates();
  const slot = (await getTemplate('tpl-legs-a')).exercises.find(e => e.order === 5);
  expect(slot.exerciseId).toBe('ex-nordic-hamstring-curl'); // primary
  expect(slot.variantIds).toEqual(['ex-nordic-hamstring-curl', 'ex-single-leg-hamstring-curl']);
  expect(slot.variantMode).toBe('choice');
  expect(slot).toMatchObject({ defaultSets: 3, targetReps: 12, defaultWeight: 30 });
  expect((await getTemplate('tpl-legs-a')).exercises.find(e => e.order === 0).exerciseId).toBe('ex-bulgarian-split-squat'); // preserved
  expect(await getSetting('tplSync_legsANordic_2026_07')).toBe(true);
});

test('legs A Nordic: also patches a leg-press slot (device that never got the goblet swap)', async () => {
  await DEC10_DONE(); // later 12-10 patches tested in dec10-changes.test.js
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-a', name: 'Legs A', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-leg-press', defaultSets: 3, targetReps: 12, defaultWeight: 180, order: 5 },
  ] });
  await migrateNewTemplates();
  const slot = (await getTemplate('tpl-legs-a')).exercises.find(e => e.order === 5);
  expect(slot.exerciseId).toBe('ex-nordic-hamstring-curl');
  expect(slot.variantMode).toBe('choice');
});

test('legs B: inserts Leg Press right after Hip Thrusts, everything else slides down', async () => {
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-b', name: 'Legs B', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-butterfly-bridge', defaultSets: 3, targetReps: 8, order: 0 },
    { exerciseId: 'ex-rdl', defaultSets: 3, targetReps: 8, order: 1 },
    { exerciseId: 'ex-hip-thrusts', defaultSets: 3, targetReps: 10, order: 2 },
    { exerciseId: 'ex-side-lying-hip-abduction', defaultSets: 3, targetReps: 15, order: 3 },
    { exerciseId: 'ex-back-extensions', defaultSets: 2, targetReps: 12, order: 4 },
  ] });
  await migrateNewTemplates();
  const ids = (await getTemplate('tpl-legs-b')).exercises
    .slice().sort((a, b) => a.order - b.order).map(e => e.exerciseId);
  expect(ids).toEqual([
    'ex-butterfly-bridge', 'ex-rdl', 'ex-hip-thrusts', 'ex-leg-press',
    'ex-side-lying-hip-abduction', 'ex-back-extensions',
  ]);
  const lp = (await getTemplate('tpl-legs-b')).exercises.find(e => e.exerciseId === 'ex-leg-press');
  expect(lp).toMatchObject({ defaultSets: 3, targetReps: 12, defaultWeight: 180, order: 3 });
  expect(await getSetting('tplSync_legsBLegPress_2026_07')).toBe(true);
});

test('legs B leg-press: idempotent — does not double-insert if leg press already present', async () => {
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-b', name: 'Legs B', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-hip-thrusts', defaultSets: 3, targetReps: 10, order: 0 },
    { exerciseId: 'ex-leg-press', defaultSets: 3, targetReps: 12, order: 1 },
  ] });
  await migrateNewTemplates();
  const count = (await getTemplate('tpl-legs-b')).exercises.filter(e => e.exerciseId === 'ex-leg-press').length;
  expect(count).toBe(1);
});

test('tricep choice: turns Arm B pushdown slot into a choice slot defaulting to overhead', async () => {
  await DEC10_DONE(); // later 12-10 patches tested in dec10-changes.test.js
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-db-bench', defaultSets: 3, targetReps: 12, order: 0 },
    { exerciseId: 'ex-rope-tricep-pushdowns', defaultSets: 3, targetReps: 12, order: 1 },
  ] });
  await migrateNewTemplates();
  const armB = await getTemplate('tpl-arm-b');
  const slot = armB.exercises[1];
  expect(slot.exerciseId).toBe('ex-overhead-tricep-extension'); // primary = overhead
  expect(slot.variantIds).toEqual(['ex-overhead-tricep-extension', 'ex-rope-tricep-pushdowns']);
  expect(slot.variantMode).toBe('choice');
  expect(armB.exercises[0].exerciseId).toBe('ex-db-bench'); // preserved
  expect(await getSetting('tplSync_tricepChoice_2026_07')).toBe(true);
});

test('pulldown rotation: runs once — a later-added Arm A is not re-patched', async () => {
  await migrateNewTemplates(); // no Arm A present → flag set, no-op
  expect(await getSetting('tplSync_pulldownRotation_2026_07')).toBe(true);
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [{ exerciseId: 'ex-mn-lat-pulldown', order: 0 }] });
  await migrateNewTemplates(); // flag already set → skip
  const armA = await getTemplate('tpl-arm-a');
  expect(armA.exercises[0].variantIds).toBeUndefined();
});

test('pulldown rotation: skips a slot already made into a rotation', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-mn-lat-pulldown', variantIds: ['ex-mn-lat-pulldown', 'ex-wg-lat-pulldown'], variantMode: 'choice', order: 0 },
  ] });
  await migrateNewTemplates();
  const armA = await getTemplate('tpl-arm-a');
  expect(armA.exercises[0].variantMode).toBe('choice'); // user's own rotation left intact
});

test('library refresh preserves user-owned fields on an exercise def, repo still wins on the rest', async () => {
  // A def as it looks after Marco saves a machine setup in the log tab, plus a stale name.
  await addExercise({
    id: 'ex-hamstring-curls', name: 'Hammy Curls (old name)', bodyPartGroup: 'legs',
    equipment: 'machine', unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false,
    setupNotes: 'seat 4, pad at the ankle bone', startSide: 'R', variationGroupId: 'grp-mine',
  });
  await migrateNewTemplates();
  const ex = await getExercise('ex-hamstring-curls');
  // User-owned fields survive the every-launch library refresh.
  expect(ex.setupNotes).toBe('seat 4, pad at the ankle bone');
  expect(ex.startSide).toBe('R');
  expect(ex.variationGroupId).toBe('grp-mine');
  // Repo-owned fields are still refreshed.
  expect(ex.name).toBe('Hamstring Curls');
});

test('library refresh: a def that is not in the DB yet is created from the repo', async () => {
  await migrateNewTemplates();
  const ex = await getExercise('ex-rdl-db');
  expect(ex.name).toBe('Romanian Deadlift (Dumbbell)');
  expect(ex.isUnilateral).toBe(false); // must match ex-rdl or swapping rewrites the set rows
  expect(ex.unit).toBe('lbs');
});

test('legs B RDL: becomes a Smith ⇄ dumbbell choice slot, Smith stays the default', async () => {
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-b', name: 'Legs B', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-rdl', defaultSets: 3, targetReps: 8, defaultWeight: 95, order: 0 },
    { exerciseId: 'ex-hip-thrusts', defaultSets: 3, targetReps: 10, order: 1 },
  ] });
  await migrateNewTemplates();
  const slot = (await getTemplate('tpl-legs-b')).exercises.find(e => e.exerciseId === 'ex-rdl');
  expect(slot.variantIds).toEqual(['ex-rdl', 'ex-rdl-db']);
  expect(slot.variantMode).toBe('choice');
  expect(slot.defaultWeight).toBe(95); // slot defaults untouched
  expect(await getSetting('tplSync_legsBDbRdl_2026_09')).toBe(true);
});

test('legs B RDL: leaves a slot alone if it already carries its own rotation', async () => {
  await REWORK_DONE();
  await addTemplate({ id: 'tpl-legs-b', name: 'Legs B', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-rdl', variantIds: ['ex-rdl', 'ex-hip-thrusts'], variantMode: 'auto', order: 0 },
  ] });
  await migrateNewTemplates();
  const slot = (await getTemplate('tpl-legs-b')).exercises[0];
  expect(slot.variantIds).toEqual(['ex-rdl', 'ex-hip-thrusts']);
  expect(slot.variantMode).toBe('auto');
});

test('arm A: adds the Single-Leg Pallof finisher right after the Pallof slot, before Dead Hangs', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-cable-crunch', defaultSets: 2, targetReps: 12, order: 0 },
    { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, defaultWeight: 15, order: 1 },
    { exerciseId: 'ex-dead-hangs', defaultSets: 3, defaultSeconds: 30, order: 2 },
  ] });
  await migrateNewTemplates();
  const ids = (await getTemplate('tpl-arm-a')).exercises
    .slice().sort((a, b) => a.order - b.order).map(e => e.exerciseId);
  expect(ids).toEqual([
    'ex-cable-crunch', 'ex-pallof-press', 'ex-pallof-press-single-leg', 'ex-dead-hangs',
  ]);
  const sl = (await getTemplate('tpl-arm-a')).exercises.find(e => e.exerciseId === 'ex-pallof-press-single-leg');
  expect(sl).toMatchObject({ defaultSets: 1, targetReps: 10, defaultWeight: 10, order: 2 });
  expect(await getSetting('tplSync_armASingleLegPallof_2026_09')).toBe(true);
});

test('arm A single-leg Pallof: idempotent — never double-inserts', async () => {
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, order: 0 },
    { exerciseId: 'ex-pallof-press-single-leg', defaultSets: 1, targetReps: 10, order: 1 },
  ] });
  await migrateNewTemplates();
  const slots = (await getTemplate('tpl-arm-a')).exercises.filter(e => e.exerciseId === 'ex-pallof-press-single-leg');
  expect(slots).toHaveLength(1);
});

test('single-leg Pallof def: unilateral and lbs, so it generates its own L/R pair', async () => {
  await migrateNewTemplates();
  const ex = await getExercise('ex-pallof-press-single-leg');
  expect(ex.name).toBe('Single-Leg Pallof Press');
  expect(ex.isUnilateral).toBe(true);
  expect(ex.unit).toBe('lbs');
  expect(ex.bodyPartGroup).toBe('core');
});

// ── Nov 2026 arm changes ────────────────────────────────────────────────────
test('curl rename: same id (history carries over), new plain name', async () => {
  await migrateNewTemplates();
  expect((await getExercise('ex-semi-pronated-db-curls')).name).toBe('DB Bicep Curls');
});

test('arm A (thrower): added once next to Arm A, Arm A untouched', async () => {
  const armA = { id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-reverse-cable-flys', defaultSets: 2, targetReps: 12, order: 0 },
    { exerciseId: 'ex-dead-hangs', defaultSets: 3, defaultSeconds: 30, order: 1 },
  ] };
  await addTemplate(JSON.parse(JSON.stringify(armA)));
  await migrateNewTemplates();
  const t = await getTemplate('tpl-arm-a-thrower');
  expect(t.name).toBe('Arm A (Thrower)');
  const ids = t.exercises.slice().sort((a, b) => a.order - b.order).map(e => e.exerciseId);
  expect(ids[0]).toBe('ex-cable-speed-rotation');
  expect(ids).not.toContain('ex-thread-the-needle');
  expect(t.exercises.find(e => e.exerciseId === 'ex-dead-hangs').optional).toBe(true);
  expect(ids.at(-1)).toBe('ex-dead-hangs');
  // Optional slots, each right after its partner.
  expect(ids[ids.indexOf('ex-semi-pronated-db-curls') + 1]).toBe('ex-hammer-curls');
  expect(ids[ids.indexOf('ex-rear-delt-fly-machine') + 1]).toBe('ex-reverse-cable-flys');
  for (const id of ids) expect(await getExercise(id)).toBeTruthy(); // every slot resolves
  expect((await getTemplate('tpl-arm-a')).exercises.map(e => e.exerciseId)).toEqual(['ex-reverse-cable-flys', 'ex-dead-hangs']);
  expect(await getSetting('tplSync_armAThrower_2026_11')).toBe(true);
});

test('arm A (thrower): not added on a fresh install without Arm A', async () => {
  await REWORK_DONE();
  await migrateNewTemplates();
  expect(await getTemplate('tpl-arm-a-thrower')).toBeFalsy();
});

test('arm B: machine shoulder press → landmine/cable/machine choice slot, landmine default, no stale 85 lb', async () => {
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-seated-shoulder-press', defaultSets: 3, targetReps: 12, defaultWeight: 85, order: 0 },
    { exerciseId: 'ex-db-bench', defaultSets: 3, targetReps: 12, order: 1 },
  ] });
  await migrateNewTemplates();
  const armB = await getTemplate('tpl-arm-b');
  expect(armB.exercises[0]).toMatchObject({
    exerciseId: 'ex-half-kneeling-landmine-press',
    variantIds: ['ex-half-kneeling-landmine-press', 'ex-half-kneeling-cable-press', 'ex-seated-shoulder-press'],
    variantMode: 'choice', defaultSets: 3, targetReps: 10,
  });
  expect(armB.exercises[0].defaultWeight).toBeUndefined();
  expect(armB.exercises[1].exerciseId).toBe('ex-db-bench');
  expect((await getExercise('ex-half-kneeling-landmine-press')).isUnilateral).toBe(true);
});

test('arm B: lateral raises 6/side → 3/side, but an in-app number is left alone', async () => {
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-single-arm-lateral-raises', defaultSets: 6, targetReps: 12, order: 0 },
  ] });
  await migrateNewTemplates();
  expect((await getTemplate('tpl-arm-b')).exercises[0].defaultSets).toBe(3);

  globalThis.indexedDB = new IDBFactory(); _resetForTest(); await initDB(); for (const k of DEC18_KEYS) await setSetting(k, true);
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-single-arm-lateral-raises', defaultSets: 4, targetReps: 12, order: 0 },
  ] });
  await migrateNewTemplates();
  expect((await getTemplate('tpl-arm-b')).exercises[0].defaultSets).toBe(4);
});

test('arm A (thrower) optionals: a 1.7.40 copy gets hammer curls + reverse flys inserted once, edits kept', async () => {
  await setSetting('tplSync_armAThrower_2026_11', true); // already added on the device
  await setSetting('tplSync_armAThrowerMobility_2026_11', true); // later patch, tested separately
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-semi-pronated-db-curls', defaultSets: 4, targetReps: 10, order: 0 }, // in-app edit
    { exerciseId: 'ex-rear-delt-fly-machine', defaultSets: 3, targetReps: 12, order: 1 },
    { exerciseId: 'ex-dead-hangs', defaultSets: 3, defaultSeconds: 30, order: 2 },
  ] });
  await migrateNewTemplates();
  await migrateNewTemplates(); // second run must not double-insert
  const t = await getTemplate('tpl-arm-a-thrower');
  expect(t.exercises.map(e => e.exerciseId)).toEqual([
    'ex-semi-pronated-db-curls', 'ex-hammer-curls', 'ex-rear-delt-fly-machine', 'ex-reverse-cable-flys', 'ex-dead-hangs',
  ]);
  expect(t.exercises.map(e => e.order)).toEqual([0, 1, 2, 3, 4]);
  expect(t.exercises[0].defaultSets).toBe(4);
  expect(t.exercises[1]).toMatchObject({ defaultSets: 2, targetReps: 10 });
});

test('arm A (thrower) optional flags: hammer curls, reverse flys, cable crunch marked optional; nothing else changes', async () => {
  await setSetting('tplSync_armAThrower_2026_11', true);
  await setSetting('tplSync_armAThrowerMobility_2026_11', true); // later patch, tested separately
  await setSetting('tplSync_armAThrowerOptionals_2026_11', true);
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-semi-pronated-db-curls', defaultSets: 3, targetReps: 12, order: 0 },
    { exerciseId: 'ex-hammer-curls', defaultSets: 2, targetReps: 10, order: 1 },
    { exerciseId: 'ex-reverse-cable-flys', defaultSets: 2, targetReps: 12, order: 2 },
    { exerciseId: 'ex-cable-crunch', defaultSets: 3, targetReps: 15, order: 3 },
  ] });
  await migrateNewTemplates();
  const t = await getTemplate('tpl-arm-a-thrower');
  expect(t.exercises.map(e => !!e.optional)).toEqual([false, true, true, true]);
  expect(t.exercises[3]).toMatchObject({ defaultSets: 3, targetReps: 15 });
});

test('arm A (thrower) 1.7.42 copy: dead hangs go optional, no PT drills inserted, edits kept', async () => {
  await setSetting('tplSync_armAThrower_2026_11', true);
  await setSetting('tplSync_armAThrowerOptionals_2026_11', true);
  await setSetting('tplSync_armAThrowerOptionalFlags_2026_11', true);
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-cable-speed-rotation', defaultSets: 4, targetReps: 5, order: 0 }, // in-app edit
    { exerciseId: 'ex-dead-hangs', defaultSets: 2, defaultSeconds: 20, order: 1 }, // in-app edit
  ] });
  await migrateNewTemplates();
  await migrateNewTemplates();
  const t = await getTemplate('tpl-arm-a-thrower');
  expect(t.exercises.map(e => e.exerciseId)).toEqual(['ex-cable-speed-rotation', 'ex-dead-hangs']);
  expect(t.exercises[0]).toMatchObject({ defaultSets: 4, order: 0 });
  expect(t.exercises[0].optional).toBeFalsy();
  expect(t.exercises[1]).toMatchObject({ defaultSets: 2, defaultSeconds: 20, optional: true, order: 1 });
});

test('arm A (thrower) 1.7.43 copy: the two PT drills are taken back out once, rest untouched, drills stay in the library', async () => {
  await setSetting('tplSync_armAThrower_2026_11', true);
  await setSetting('tplSync_armAThrowerOptionals_2026_11', true);
  await setSetting('tplSync_armAThrowerOptionalFlags_2026_11', true);
  await setSetting('tplSync_armAThrowerMobility_2026_11', true); // 1.7.43 already ran on the phone
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-thread-the-needle', defaultSets: 2, targetReps: 8, order: 0 },
    { exerciseId: 'ex-row-er-press', defaultSets: 2, targetReps: 10, order: 1 },
    { exerciseId: 'ex-cable-speed-rotation', defaultSets: 4, targetReps: 5, order: 2 },
    { exerciseId: 'ex-dead-hangs', defaultSets: 3, defaultSeconds: 30, optional: true, order: 3 },
  ] });
  await migrateNewTemplates();
  await migrateNewTemplates();
  const t = await getTemplate('tpl-arm-a-thrower');
  expect(t.exercises.map(e => e.exerciseId)).toEqual(['ex-cable-speed-rotation', 'ex-dead-hangs']);
  expect(t.exercises.map(e => e.order)).toEqual([0, 1]);
  expect(t.exercises[0].defaultSets).toBe(4);
  expect(t.exercises[1].optional).toBe(true);
  expect(await getExercise('ex-thread-the-needle')).toBeTruthy();
  expect(await getExercise('ex-row-er-press')).toBeTruthy();
  expect(await getSetting('tplSync_armAThrowerDrillsOut_2026_11')).toBe(true);
});

test('daily PT goal: added once, first in the list, on a device with the Thrower template; in-app edits and deletes are kept', async () => {
  await DEC10_DONE(); // later 12-10 patches tested in dec10-changes.test.js
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [] });
  await setSetting('goals', [{ id: 'g-old', title: 'Dead hangs', target: 3, unit: 'hangs' }]);
  await migrateNewTemplates();
  let goals = await getSetting('goals');
  expect(goals.map(g => g.id)).toEqual(['goal-daily-pt', 'g-old']);
  const pt = goals[0];
  expect(pt.title).toBe('Daily PT');
  expect(pt.items).toHaveLength(10);
  expect(pt.target).toBe(10);
  expect(new Set(pt.items.map(i => i.id)).size).toBe(10);
  expect(pt.items.map(i => i.group)).toEqual([...Array(5).fill('Adductor rehab'), 'Arm nerve', 'Arm nerve', ...Array(3).fill('T-spine and pecs')]);
  expect(pt.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // he deletes it in-app: it does not come back
  await setSetting('goals', goals.filter(g => g.id !== 'goal-daily-pt'));
  await migrateNewTemplates();
  goals = await getSetting('goals');
  expect(goals.map(g => g.id)).toEqual(['g-old']);
});

test('daily PT goal: not added on a device without the Thrower template', async () => {
  await REWORK_DONE();
  await migrateNewTemplates();
  expect((await getSetting('goals')) || []).toEqual([]);
});

test('Dec 18: PT rework + mobility goal + shoulder template patches, once', async () => {
  for (const k of DEC18_KEYS) await setSetting(k, false);
  await REWORK_DONE(); await DEC10_DONE();
  for (const k of DEC18_KEYS) await setSetting(k, false);
  await setSetting('goals', [{ id: 'goal-daily-pt', title: 'Daily PT', target: 2, unit: '', items: [
    { id: 'pt-1', title: 'Seated hip rotations', detail: '', group: 'Adductor rehab' },
    { id: 'pt-10', title: 'Band row to external rotation to press', detail: '', group: 'T-spine and pecs' },
  ] }]);
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-cg-lat-pulldown', variantIds: ['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown'], variantMode: 'auto', order: 0 },
    { exerciseId: 'ex-hammer-curls', order: 1 },
  ] });
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-half-kneeling-landmine-press', order: 0 },
    { exerciseId: 'ex-dead-bug', variantIds: ['ex-dead-bug', 'ex-stir-the-pot'], variantMode: 'auto', order: 1 },
  ] });
  await addTemplate({ id: 'tpl-legs-b', name: 'Legs B', bodyPartGroup: 'legs', exercises: [
    { exerciseId: 'ex-pallof-press', order: 0 }, { exerciseId: 'ex-back-extensions', order: 1 },
  ] });
  await migrateNewTemplates();
  await migrateNewTemplates();
  const goals = await getSetting('goals');
  expect(goals.map(g => g.id)).toEqual(['goal-daily-pt', 'goal-mobility']);
  expect(goals[0].doneMin).toBe(3);
  expect(goals[0].items.find(it => it.title === 'Seated hip rotations').id).toBe('pt-1');
  expect((await getTemplate('tpl-arm-a')).exercises.map(e => e.exerciseId)).toEqual(['ex-cg-lat-pulldown', 'ex-bottoms-up-kb-arnold-press', 'ex-hammer-curls']);
  const armB = (await getTemplate('tpl-arm-b')).exercises;
  expect(armB.map(e => e.exerciseId)).toEqual(['ex-foam-roller-wall-slide', 'ex-swiss-ball-wall-press', 'ex-half-kneeling-landmine-press', 'ex-dead-bug']);
  expect(armB[3].variantIds).toBeUndefined();
  const legsB = (await getTemplate('tpl-legs-b')).exercises;
  expect(legsB.map(e => e.exerciseId)).toEqual(['ex-pallof-press', 'ex-cable-wood-chop', 'ex-cable-reverse-wood-chop', 'ex-back-extensions']);
  expect(legsB[1].supersetId).toBe('ss-legsb-chops');
  expect((await getExercise('ex-thread-the-needle')).name).toBe('Banded Thread the Needle with Sky Rotation');
});

test('Dec 18 pitching: renames the thrower day and adds Arm B / Legs A / Legs B (Pitching), regular days untouched', async () => {
  await REWORK_DONE(); await DEC10_DONE();
  await setSetting('tplSync_pitching_2026_12_18', false);
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [
    { exerciseId: 'ex-semi-pronated-db-curls', order: 0 }, { exerciseId: 'ex-hammer-curls', optional: true, order: 1 },
  ] });
  await addTemplate({ id: 'tpl-arm-b', name: 'Arm B', bodyPartGroup: 'arms', exercises: [{ exerciseId: 'ex-db-bench', order: 0 }] });
  await migrateNewTemplates();
  expect((await getTemplate('tpl-arm-a-thrower')).name).toBe('Arm A (Pitching)');
  for (const id of ['tpl-arm-b-pitching', 'tpl-legs-a-pitching', 'tpl-legs-b-pitching']) {
    const tpl = await getTemplate(id);
    expect(tpl.name).toMatch(/\(Pitching\)$/);
    for (const e of tpl.exercises) expect(await getExercise(e.exerciseId)).toBeTruthy();
  }
  expect((await getTemplate('tpl-arm-b')).exercises.map(e => e.exerciseId)).toEqual(['ex-db-bench']);
});
