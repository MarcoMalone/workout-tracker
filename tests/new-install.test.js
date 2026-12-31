import 'fake-indexeddb/auto';
import { it, expect } from 'vitest';
import { initDB, getTemplate, getTemplates, addTemplate, getGoals, setSetting } from '../db.js';
import { migrateNewTemplates, PITCHING_TEMPLATE_IDS } from '../migrate-data.js';

it('a new phone gets no personal workouts or goals; a phone with the Thrower day gets the pitching days', async () => {
  await initDB();
  await migrateNewTemplates();
  expect((await getTemplates()).map(t => t.name)).toEqual([]);
  expect(await getGoals()).toEqual([]);
  await addTemplate({ id: 'tpl-arm-a-thrower', name: 'Arm A (Thrower)', bodyPartGroup: 'arms', exercises: [] });
  await setSetting('tplSync_pitching_2026_12_18', false);
  await migrateNewTemplates();
  for (const id of PITCHING_TEMPLATE_IDS) expect(await getTemplate(id)).toBeTruthy();
});
