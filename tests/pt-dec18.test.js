import { describe, it, expect } from 'vitest';
import { applyPtDec18, PT_DEC18_SPEC, dropStirPot, DAILY_PT_ITEMS } from '../migrate-data.js';
import { checklistTarget, checklistStatus, checklistCredit, dueItems, itemsCoveredBySession, parseChecklist, goalStreak, checklistHistory } from '../metrics.js';

const oldGoal = () => ({
  id: 'goal-daily-pt', title: 'Daily PT', target: 10, unit: '', createdAt: '2026-11-29',
  items: ['Seated hip rotations', 'Copenhagens with active adduction', 'Kneeling hip adductor stretch', 'Thomas hip flexor stretch', 'Pigeon stretch', 'Radial nerve glides', 'Wrist pronation on table', 'Postural foam roll', 'Banded thread the needle', 'Band row to external rotation to press']
    .map((title, i) => ({ id: ['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-11', 'pt-5', 'pt-12', 'pt-6', 'pt-9', 'pt-10'][i], title, detail: '', group: i < 5 ? 'Adductor rehab' : 'Arm nerve' })),
});

describe('PT rework (Dec 18)', () => {
  it('keeps ids of kept items, gives new ones fresh ids, sets the done rule', () => {
    const g = applyPtDec18(oldGoal(), '2026-12-18');
    expect(g.items).toHaveLength(PT_DEC18_SPEC.length);
    const by = Object.fromEntries(g.items.map(it => [it.title, it]));
    expect(by['Pigeon stretch'].id).toBe('pt-11');
    expect(by['Postural ball series'].id).toBe('pt-6');
    expect(by['Banded thread the needle with sky rotation'].id).toBe('pt-9');
    const ids = g.items.map(it => it.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const it of g.items.filter(it => !['pt-1', 'pt-2', 'pt-3', 'pt-4', 'pt-11', 'pt-5', 'pt-12', 'pt-6', 'pt-9', 'pt-10'].includes(it.id))) {
      expect(['pt-7', 'pt-8'].includes(it.id) || Number(it.id.slice(3)) > 12).toBe(true);
    }
    expect(g.requiredGroups).toEqual(['Adductor rehab']);
    expect(g.target).toBe(5 + 3);
    expect(g.prioritySince).toBe('2026-12-18');
    // Shoulder section is sorted green, yellow, red.
    const pri = g.items.filter(it => it.priority).map(it => it.priority);
    const rank = { daily: 0, often: 1, sometimes: 2 };
    expect(pri.map(p => rank[p])).toEqual([...pri.map(p => rank[p])].sort());
  });
  it('done needs every leg item plus 3 others; no partial credit', () => {
    const g = applyPtDec18(oldGoal(), '2026-12-18');
    const legs = g.items.filter(it => it.group === 'Adductor rehab').map(it => it.id);
    const sh = g.items.filter(it => it.group !== 'Adductor rehab').map(it => it.id);
    expect(checklistStatus(g, [...legs, ...sh.slice(0, 3)]).done).toBe(true);
    expect(checklistCredit(g, [...legs, ...sh.slice(0, 3)])).toBe(8);
    expect(checklistStatus(g, [...legs.slice(1), ...sh]).done).toBe(false);
    expect(checklistCredit(g, [...legs.slice(1), ...sh])).toBe(7);
    expect(goalStreak({ '2026-12-18': 7 }, 8, new Date(2026, 11, 18, 12))).toBe(0);
    expect(checklistHistory({ '2026-12-17': 8, '2026-12-16': 7 }, 8, { days: 3, today: new Date(2026, 11, 18, 12) }).full).toBe(1);
  });
  it('lists due items by priority and days since the last tick', () => {
    const g = applyPtDec18(oldGoal(), '2026-12-01');
    const iso = g.items.find(it => it.title.startsWith('Overcoming')).id;
    const row = g.items.find(it => it.title.startsWith('Band row')).id;
    const due = dueItems(g, { '2026-12-17': [row] }, '2026-12-18', '2026-12-01');
    expect(due.find(d => d.id === iso)).toMatchObject({ days: 17, never: true });
    expect(due.find(d => d.id === row)).toBeUndefined();
    expect(dueItems(g, {}, '2026-12-02', '2026-12-01')).toEqual([]);
  });
  it('a logged workout covers the linked items', () => {
    const g = applyPtDec18(oldGoal(), '2026-12-18');
    const s = { exercises: [{ exerciseId: 'ex-row-er-press', sets: [{ reps: 10, done: true }] }, { exerciseId: 'ex-bottoms-up-kb-press', sets: [{ weight: 18, reps: 8 }] }, { exerciseId: 'ex-wall-y-band', sets: [] }] };
    const titles = itemsCoveredBySession(g, s).map(id => g.items.find(it => it.id === id).title);
    expect(titles).toEqual(['Band row to external rotation to press', 'Bottoms-up KB Arnold press']);
  });
  it('editing the list as text keeps colors and links', () => {
    const g = applyPtDec18(oldGoal(), '2026-12-18');
    const items = parseChecklist('Adductor rehab:\nSeated hip rotations, 2×15\nNew thing', g.items, () => 'new-1');
    expect(items[0]).toMatchObject({ id: 'pt-1', detail: '2×15', exerciseIds: ['ex-seated-hip-rotations'] });
    expect(items[1].priority).toBeUndefined();
    expect(checklistTarget({ ...g, items })).toBe(2);
  });
  it('Stir the Pot leaves a rotation and the slot goes back to plain', () => {
    const ex = [{ exerciseId: 'ex-dead-bug', variantIds: ['ex-dead-bug', 'ex-stir-the-pot'], variantMode: 'auto' }];
    expect(dropStirPot(ex)).toBe(true);
    expect(ex[0]).toEqual({ exerciseId: 'ex-dead-bug' });
  });
  it('the seed list still works for new installs', () => { expect(DAILY_PT_ITEMS.length).toBeGreaterThan(5); });
});
