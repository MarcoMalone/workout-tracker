import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { it, expect, beforeEach } from 'vitest';
import { initDB, getTemplate, getTemplates, getExercises, addTemplate, deleteTemplate, _resetForTest, getGoals, setSetting } from '../db.js';
import { migrateNewTemplates, exampleTemplates, PITCHING_TEMPLATE_IDS } from '../migrate-data.js';

beforeEach(async () => { globalThis.indexedDB = new IDBFactory(); _resetForTest(); await initDB(); });

it('a new phone gets Marco’s workouts as examples: own IDs, no weights, no goals', async () => {
  await migrateNewTemplates();
  const tpls = await getTemplates();
  expect(tpls.map(t => t.name).sort()).toEqual(['Arm A', 'Arm A (Pitching)', 'Arm B', 'Arm B (Pitching)', 'Legs A', 'Legs A (Pitching)', 'Legs B', 'Legs B (Pitching)']);
  expect(tpls.every(t => t.example && t.id.startsWith('tpl-ex-'))).toBe(true);
  expect(tpls.flatMap(t => t.exercises).filter(e => e.defaultWeight != null)).toEqual([]);
  expect(await getGoals()).toEqual([]);
  const ids = new Set((await getExercises()).map(e => e.id));
  for (const e of tpls.flatMap(t => t.exercises)) for (const id of e.variantIds || [e.exerciseId]) expect(ids.has(id), id).toBe(true);
});

it('a deleted example stays deleted, and the next load changes nothing', async () => {
  await migrateNewTemplates();
  await deleteTemplate('tpl-ex-arm-a');
  await migrateNewTemplates();
  expect(await getTemplates()).toHaveLength(7);
  expect(await getTemplate('tpl-arm-a')).toBeFalsy();
  expect(await getGoals()).toEqual([]);
});

it('Marco’s phone gets no examples, and his backup on a new phone clears them but keeps edited ones', async () => {
  await migrateNewTemplates();
  const { example, ...mine } = exampleTemplates()[1];
  await addTemplate(mine);
  await addTemplate({ id: 'tpl-arm-a', name: 'Arm A', bodyPartGroup: 'arms', exercises: [] });
  await migrateNewTemplates();
  expect((await getTemplates()).map(t => t.id).sort()).toEqual(['tpl-arm-a', mine.id].sort());
});

it('a phone with the Thrower day gets the pitching days', async () => {
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [] });
  await migrateNewTemplates();
  for (const id of PITCHING_TEMPLATE_IDS) expect(await getTemplate(id)).toBeTruthy();
  expect((await getTemplates()).some(t => t.example)).toBe(false);
});
