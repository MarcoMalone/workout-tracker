import { calcE1RM, getBestE1RM, findPRIndices, percentChange, buildConsistencyMap, readinessScore, computeACWR, computeWeeklyVolume, goalStreak, checklistHistory, rescaleChecklistLog, parseChecklist, checklistText, detectStall, painSummary, suggestProgression, computeWeeklyCardio, weeklyCardioSeries, todayStatus, activityLoad, asymmetryBoard, efficiencyFactor, runEfficiencySeries } from '../metrics.js';

describe('running efficiency', () => {
  test('efficiencyFactor = speed(m/min) / avgHr; null without HR/distance/time', () => {
    expect(efficiencyFactor({ distanceMiles: 1, durationMinutes: 9, avgHr: 150 })).toBeCloseTo(1.19, 1);
    expect(efficiencyFactor({ distanceMiles: 1, durationMinutes: 9 })).toBeNull();
    expect(efficiencyFactor({ distanceMiles: 1, durationMinutes: 0, avgHr: 150 })).toBeNull();
  });
  test('runEfficiencySeries keeps HR runs, sorts oldest→newest, doubles cadence', () => {
    const runs = [
      { date: '2026-08-20', distanceMiles: 3, durationMinutes: 27, avgHr: 150, avgCadence: 84 },
      { date: '2026-08-10', distanceMiles: 3, durationMinutes: 30, avgHr: 150 },
      { date: '2026-08-15', distanceMiles: 3, durationMinutes: 28, avgHr: 155, avgCadence: 82 },
      { date: '2026-08-05', distanceMiles: 3, durationMinutes: 30 }, // no HR → excluded
    ];
    const s = runEfficiencySeries(runs, 12);
    expect(s.map(x => x.date)).toEqual(['2026-08-10', '2026-08-15', '2026-08-20']);
    expect(s[2].cadence).toBe(168);
    expect(s[0].cadence).toBeNull();
  });
});

describe('asymmetryBoard', () => {
  const defs = [{ id: 'ex-split-squat', name: 'Split Squat', isUnilateral: true }];
  const mk = (date, l, r) => ({ date, exercises: [{ exerciseId: 'ex-split-squat', sets: [{ side: 'L', weight: l }, { side: 'R', weight: r }] }] });
  test('rolls per-session gaps, sorts worst-first, flags + trends', () => {
    const sessions = [mk('2026-08-01', 80, 100), mk('2026-08-08', 85, 100), mk('2026-08-15', 92, 100), mk('2026-08-22', 96, 100)];
    const b = asymmetryBoard(sessions, defs)[0];
    expect(b.name).toBe('Split Squat');
    expect(b.weaker).toBe('L');
    expect(b.series).toEqual([20, 15, 8, 4]);
    expect(b.currentGap).toBe(4);
    expect(b.flagged).toBe(false);
    expect(b.trend).toBe('improving');
  });
  test('ignores bilateral exercises and single-session data', () => {
    expect(asymmetryBoard([mk('2026-08-01', 80, 100)], defs)).toEqual([]); // one session only
    const bi = [{ id: 'ex-split-squat', name: 'Split Squat', isUnilateral: false }];
    expect(asymmetryBoard([mk('2026-08-01', 80, 100), mk('2026-08-08', 80, 100)], bi)).toEqual([]);
  });
});

describe('todayStatus', () => {
  test('all clear → green "Good to go"', () => {
    const s = todayStatus({ readiness: 80, acwr: { hasBaseline: true, zone: 'optimal' }, painLog: {} });
    expect(s.level).toBe('green');
    expect(s.label).toBe('Good to go');
  });
  test('a load spike or severe pain → red, and reasons are collected', () => {
    expect(todayStatus({ acwr: { hasBaseline: true, zone: 'high' } }).level).toBe('red');
    const s = todayStatus({ readiness: 30, painLog: { knee: { level: 7 } } });
    expect(s.level).toBe('red');
    expect(s.reason).toContain('pain 7/10');
    expect(s.reason).toContain('readiness 30');
  });
  test('moderate pain or climbing load → amber (worst signal wins)', () => {
    expect(todayStatus({ painLog: { hip: { level: 4 } } }).level).toBe('amber');
    expect(todayStatus({ acwr: { hasBaseline: true, zone: 'caution' } }).level).toBe('amber');
    // red beats amber
    expect(todayStatus({ acwr: { hasBaseline: true, zone: 'caution' }, painLog: { hip: { level: 8 } } }).level).toBe('red');
  });
  test('ACWR without a baseline is ignored', () => {
    expect(todayStatus({ acwr: { hasBaseline: false, zone: 'high' } }).level).toBe('green');
  });
});

describe('activityLoad (intensity-weighted cardio)', () => {
  test('a hard run outweighs an equally long easy walk', () => {
    expect(activityLoad({ durationMinutes: 30, perceivedEffort: 9 }, 'run')).toBe(54); // 30 × 1.8
    expect(activityLoad({ durationMinutes: 30 }, 'walk')).toBe(15);                    // 30 × 0.5
    expect(activityLoad({ durationMinutes: 30, perceivedEffort: 9 }, 'run'))
      .toBeGreaterThan(activityLoad({ durationMinutes: 30 }, 'walk'));
  });
  test('effort 5 is neutral (= minutes), factors clamp at 2×', () => {
    expect(activityLoad({ durationMinutes: 40, perceivedEffort: 5 }, 'run')).toBe(40);
    expect(activityLoad({ durationMinutes: 40, perceivedEffort: 20 }, 'run')).toBe(80);
  });
  test('runs fall back to HR, then neutral; zero duration → 0', () => {
    expect(activityLoad({ durationMinutes: 30, avgHr: 160 }, 'run')).toBe(60); // hrFactor(160)=2
    expect(activityLoad({ durationMinutes: 30 }, 'run')).toBe(30);
    expect(activityLoad({ durationMinutes: 0, perceivedEffort: 9 }, 'run')).toBe(0);
  });
});

// ── getBestE1RM alt-drop exclusion ────────────────────────────────────────────────
test('getBestE1RM: ignores drop sets (same-exercise and cross-exercise)', () => {
  // A heavy drop (or cross-exercise drop) must not become the best e1RM.
  expect(getBestE1RM([
    { weight: 40, reps: 10 },
    { weight: 120, reps: 12, isDropSet: true, altExerciseId: 'ex-pushdowns' },
  ])).toBe(calcE1RM(40, 10));
  expect(getBestE1RM([
    { weight: 50, reps: 8 },
    { weight: 200, reps: 1, isDropSet: true }, // same-exercise drop, also ignored
  ])).toBe(calcE1RM(50, 8));
  expect(getBestE1RM([{ weight: 100, reps: 5, isDropSet: true }])).toBeNull(); // only a drop → null
});

// ── weeklyCardioSeries ───────────────────────────────────────────────────────────
test('weeklyCardioSeries: one entry per week oldest→newest, grouping sessions + totals', () => {
  const today = new Date('2026-07-22T12:00:00'); // Wed; this week Mon 2026-07-20
  const logs = [
    { date: '2026-07-20', distanceMiles: 2, durationMinutes: 16 },
    { date: '2026-07-22', distanceMiles: 2.5, durationMinutes: 20 },
    { date: '2026-07-15', distanceMiles: 3, durationMinutes: 24 }, // prior week
  ];
  const series = weeklyCardioSeries(logs, 3, today);
  expect(series).toHaveLength(3);
  expect(series[2].weekStart).toBe('2026-07-20');      // newest week last
  expect(series[2].sessions.map(s => s.miles)).toEqual([2, 2.5]); // sorted by date
  expect(series[2].total).toBe(4.5);
  expect(series[1].total).toBe(3);                     // prior week
  expect(series[0].total).toBe(0);                     // empty oldest week
});
test('weeklyCardioSeries: handles empty logs', () => {
  const series = weeklyCardioSeries([], 4, new Date('2026-07-22T12:00:00'));
  expect(series).toHaveLength(4);
  expect(series.every(w => w.total === 0 && w.sessions.length === 0)).toBe(true);
});

// ── suggestProgression ─────────────────────────────────────────────────────────
test('suggestProgression: +5 lb when every set hit the target (machine)', () => {
  const prev = [{ weight: 100, reps: 12 }, { weight: 100, reps: 12 }, { weight: 100, reps: 13 }];
  expect(suggestProgression(prev, 12, { equipment: 'machine' })).toEqual({ from: 100, to: 105, inc: 5 });
});
test('suggestProgression: +2.5 lb for dumbbells', () => {
  const r = suggestProgression([{ weight: 30, reps: 10 }], 10, { equipment: 'dumbbell' });
  expect(r).toEqual({ from: 30, to: 32.5, inc: 2.5 });
});
test('suggestProgression: null when any working set missed the target', () => {
  expect(suggestProgression([{ weight: 100, reps: 12 }, { weight: 100, reps: 8 }], 12, {})).toBeNull();
});
test('suggestProgression: ignores drop sets, uses the top working weight', () => {
  const prev = [{ weight: 100, reps: 12 }, { weight: 80, reps: 20, isDropSet: true }];
  expect(suggestProgression(prev, 12, {})).toEqual({ from: 100, to: 105, inc: 5 });
});
test('suggestProgression: null for timed / bodyweight / empty / missing target', () => {
  expect(suggestProgression([{ seconds: 30 }], 3, { isTimed: true })).toBeNull();
  expect(suggestProgression([{ reps: 20 }], 15, { isBodyweight: true })).toBeNull();
  expect(suggestProgression([], 10, {})).toBeNull();
  expect(suggestProgression(null, 10, {})).toBeNull();
  expect(suggestProgression([{ weight: 100, reps: 12 }], null, {})).toBeNull();
});

// ── computeWeeklyCardio ──────────────────────────────────────────────────────────
test('computeWeeklyCardio: sums this week (Mon–Sun), excludes prior weeks', () => {
  const today = new Date('2026-07-22T12:00:00'); // Wednesday; week Mon 2026-07-20 → Sun 2026-07-26
  const runs = [
    { date: '2026-07-20', durationMinutes: 16, distanceMiles: 2 },
    { date: '2026-07-22', durationMinutes: 20, distanceMiles: 2.5 },
    { date: '2026-07-13', durationMinutes: 99, distanceMiles: 9 }, // prior week → excluded
  ];
  const walks = [{ date: '2026-07-21', durationMinutes: 30, distanceMiles: 1.5 }];
  const c = computeWeeklyCardio(runs, walks, today);
  expect(c).toMatchObject({ runMin: 36, runMiles: 4.5, runCount: 2, walkMin: 30, walkMiles: 1.5, walkCount: 1 });
});
test('computeWeeklyCardio: all zeros when nothing logged', () => {
  expect(computeWeeklyCardio([], [], new Date('2026-07-22T12:00:00')))
    .toMatchObject({ runMin: 0, walkMin: 0, runCount: 0, walkCount: 0 });
});

// ── painSummary ───────────────────────────────────────────────────────────────
test('painSummary: empty when nothing hurts', () => {
  expect(painSummary({})).toBe('');
  expect(painSummary({ knees: { level: 0 } })).toBe('');
});
test('painSummary: lists active regions worst-first with notes', () => {
  const s = painSummary({ groin: { level: 4, note: 'right' }, hips: { level: 7, note: '' }, knees: { level: 0 } });
  expect(s).toContain('hips 7/10');
  expect(s).toContain('groin 4/10 (right)');
  expect(s.indexOf('hips')).toBeLessThan(s.indexOf('groin'));
  expect(s).not.toContain('knees');
});

// ── detectStall ───────────────────────────────────────────────────────────────
test('detectStall: no PR in the last 3 sessions → stalled', () => {
  const r = detectStall([100, 110, 120, 115, 118, 119]); // best (120) was 3 sessions ago
  expect(r.stalled).toBe(true);
  expect(r.sinceBest).toBe(3);
});
test('detectStall: a fresh PR on the latest session → not stalled', () => {
  expect(detectStall([100, 110, 120, 130]).stalled).toBe(false);
});
test('detectStall: too little history is never stalled', () => {
  expect(detectStall([100, 90, 95]).stalled).toBe(false);
});
test('detectStall: ignores null entries', () => {
  const r = detectStall([100, null, 120, null, 115, 118, 119]);
  expect(r.stalled).toBe(true);
});

// ── goalStreak ────────────────────────────────────────────────────────────────
const gb = (t, n) => { const d = new Date(t); d.setDate(t.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
test('goalStreak: consecutive met days including today', () => {
  const t = new Date(2026, 6, 8);
  expect(goalStreak({ [gb(t, 0)]: 1, [gb(t, 1)]: 1, [gb(t, 2)]: 1 }, 1, t)).toBe(3);
});
test('goalStreak: an untouched today still counts prior days', () => {
  const t = new Date(2026, 6, 8);
  expect(goalStreak({ [gb(t, 1)]: 1, [gb(t, 2)]: 1 }, 1, t)).toBe(2);
});
test('goalStreak: a gap breaks the streak', () => {
  const t = new Date(2026, 6, 8);
  expect(goalStreak({ [gb(t, 0)]: 1, [gb(t, 2)]: 1 }, 1, t)).toBe(1);
});
test('goalStreak: quantity target must be reached to count the day', () => {
  const t = new Date(2026, 6, 8);
  expect(goalStreak({ [gb(t, 0)]: 3, [gb(t, 1)]: 2 }, 3, t)).toBe(1);
});

const dk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function walksBack(today, count, minutes, offset = 0) {
  const out = [];
  for (let i = offset; i < offset + count; i++) { const d = new Date(today); d.setDate(today.getDate() - i); out.push({ date: dk(d), durationMinutes: minutes }); }
  return out;
}

// ── computeACWR ───────────────────────────────────────────────────────────────
test('computeACWR: no history → building baseline, null ratio', () => {
  const a = computeACWR([], [], [], new Date(2026, 6, 8));
  expect(a.hasBaseline).toBe(false);
  expect(a.ratio).toBeNull();
});
test('computeACWR: steady 4-week load → ~1.0, optimal', () => {
  const today = new Date(2026, 6, 8);
  const a = computeACWR([], [], walksBack(today, 28, 60), today);
  expect(a.hasBaseline).toBe(true);
  expect(a.ratio).toBeCloseTo(1.0, 1);
  expect(a.zone).toBe('optimal');
});
test('computeACWR: heavy recent week over a light base → high risk', () => {
  const today = new Date(2026, 6, 8);
  const walks = [...walksBack(today, 7, 120), ...walksBack(today, 21, 20, 7)];
  const a = computeACWR([], [], walks, today);
  expect(a.ratio).toBeGreaterThan(1.5);
  expect(a.zone).toBe('high');
});

// ── computeWeeklyVolume ───────────────────────────────────────────────────────
test('computeWeeklyVolume: counts performed sets by exercise group, in-week only', () => {
  const today = new Date(2026, 6, 8); // Wed → week of Mon Jul 6
  const exGroup = { 'ex-a': 'arms', 'ex-b': 'legs' };
  const sessions = [
    { date: '2026-07-07', bodyPartGroup: 'arms', exercises: [
      { exerciseId: 'ex-a', sets: [{ weight: 50, reps: 10 }, { weight: 50, reps: 10 }, { weight: null, reps: null, seconds: null }] },
      { exerciseId: 'ex-b', sets: [{ weight: 100, reps: 8 }] },
    ] },
    { date: '2026-06-01', bodyPartGroup: 'arms', exercises: [{ exerciseId: 'ex-a', sets: [{ weight: 50, reps: 10 }] }] }, // out of week
  ];
  const v = computeWeeklyVolume(sessions, exGroup, today);
  expect(v.arms).toBe(2); // 2 performed, empty set ignored
  expect(v.legs).toBe(1);
  expect(v.core).toBe(0);
});

// ── readinessScore ────────────────────────────────────────────────────────────
test('readinessScore: all-best inputs score 100', () => {
  expect(readinessScore({ sleep: 5, energy: 5, soreness: 1, mood: 5 })).toBe(100);
});
test('readinessScore: all-worst inputs score 0', () => {
  expect(readinessScore({ sleep: 1, energy: 1, soreness: 5, mood: 1 })).toBe(0);
});
test('readinessScore: soreness is inverted (more sore lowers the score)', () => {
  const low = readinessScore({ sleep: 3, energy: 3, soreness: 5, mood: 3 });
  const high = readinessScore({ sleep: 3, energy: 3, soreness: 1, mood: 3 });
  expect(high).toBeGreaterThan(low);
});
test('readinessScore: neutral midpoint is ~50', () => {
  expect(readinessScore({ sleep: 3, energy: 3, soreness: 3, mood: 3 })).toBe(50);
});

// ── calcE1RM ────────────────────────────────────────────────────────────────
test('calcE1RM: standard set', () => {
  expect(calcE1RM(130, 12)).toBe(182); // 130*(1+12/30)=130*1.4=182
});

test('calcE1RM: single rep returns weight', () => {
  expect(calcE1RM(130, 1)).toBe(130);
});

test('calcE1RM: null weight returns null', () => {
  expect(calcE1RM(null, 12)).toBeNull();
});

test('calcE1RM: zero reps returns null', () => {
  expect(calcE1RM(130, 0)).toBeNull();
});

test('calcE1RM: reps > 20 returns null (clamp)', () => {
  expect(calcE1RM(130, 21)).toBeNull();
});

test('calcE1RM: exactly 20 reps is valid', () => {
  expect(calcE1RM(130, 20)).toBe(217); // 130*(1+20/30)=130*1.6667=216.67→217
});

// ── getBestE1RM ─────────────────────────────────────────────────────────────
test('getBestE1RM: returns highest e1RM across sets', () => {
  const sets = [{ weight: 130, reps: 12 }, { weight: 130, reps: 14 }];
  expect(getBestE1RM(sets)).toBe(191); // 130*(1+14/30)=130*1.4667=190.67→191
});

test('getBestE1RM: timed set (no weight/reps) returns null', () => {
  expect(getBestE1RM([{ seconds: 45, isTimed: true }])).toBeNull();
});

test('getBestE1RM: empty array returns null', () => {
  expect(getBestE1RM([])).toBeNull();
});

// ── findPRIndices ────────────────────────────────────────────────────────────
test('findPRIndices: marks all-time highs at each point in time', () => {
  expect(findPRIndices([182, 180, 191, 189, 198])).toEqual([true, false, true, false, true]);
});

test('findPRIndices: equal value is NOT a PR', () => {
  expect(findPRIndices([182, 182, 191])).toEqual([true, false, true]);
});

test('findPRIndices: null values are never a PR', () => {
  expect(findPRIndices([null, 182, null, 191])).toEqual([false, true, false, true]);
});

// ── percentChange ────────────────────────────────────────────────────────────
test('percentChange: rounds to nearest integer', () => {
  // (198-182)/182*100 = 8.79 → 9
  expect(percentChange([182, 198])).toBe(9);
});

test('percentChange: single point returns 0', () => {
  expect(percentChange([182])).toBe(0);
});

// ── buildConsistencyMap ──────────────────────────────────────────────────────
test('buildConsistencyMap: session on first Monday of range maps to weekIdx=0,dayIdx=0', () => {
  // today = Monday 2026-01-05. daysFromMonday=0. currentMonday=2026-01-05.
  // weekIdx=0 Monday = 2026-01-05 - 11*7 = 2025-10-20.
  const today = new Date('2026-01-05T12:00:00');
  const activityByDate = { '2025-10-20': 'arms' };
  const cells = buildConsistencyMap(activityByDate, 12, today);
  const cell = cells.find(c => c.date === '2025-10-20');
  expect(cell).toBeDefined();
  expect(cell.weekIdx).toBe(0);
  expect(cell.dayIdx).toBe(0);
  expect(cell.level).toBe(3);
  expect(cell.activity).toBe('arms');
});

// ── checklist goals ───────────────────────────────────────────────────────────
describe('checklist goals', () => {
  const t = new Date(2026, 10, 29);
  test('checklistHistory: full, partial and missed days; unfinished today is not counted', () => {
    const log = { [gb(t, 0)]: 4, [gb(t, 1)]: 10, [gb(t, 2)]: 7, [gb(t, 4)]: 10 };
    expect(checklistHistory(log, 10, { days: 5, today: t })).toEqual({ full: 2, partial: 1, missed: 1 });
  });
  test('checklistHistory: a full today counts, and days before the goal existed are not missed', () => {
    const log = { [gb(t, 0)]: 10, [gb(t, 1)]: 3 };
    expect(checklistHistory(log, 10, { days: 30, today: t, since: gb(t, 2) })).toEqual({ full: 1, partial: 1, missed: 1 });
  });
  test('rescaleChecklistLog: full days stay full and partial days stay partial when the list grows or shrinks', () => {
    expect(rescaleChecklistLog({ a: 10, b: 6, c: 9 }, 10, 12)).toEqual({ a: 12, b: 6, c: 9 });
    expect(rescaleChecklistLog({ a: 10, b: 6, c: 9 }, 10, 5)).toEqual({ a: 5, b: 4, c: 4 });
  });
  test('parseChecklist: groups, details after the first comma, ids kept for unchanged names', () => {
    let n = 0;
    const prev = [{ id: 'keep-me', title: 'Radial nerve glides', detail: '3×10', group: '' }];
    const items = parseChecklist('Adductor rehab:\nSeated hip rotations, 2×12\n\nArm nerve:\nradial nerve glides, 3×12, slow\nBanded thread the needle', prev, () => `new-${++n}`);
    expect(items).toEqual([
      { id: 'new-1', title: 'Seated hip rotations', detail: '2×12', group: 'Adductor rehab' },
      { id: 'keep-me', title: 'radial nerve glides', detail: '3×12, slow', group: 'Arm nerve' },
      { id: 'new-2', title: 'Banded thread the needle', detail: '', group: 'Arm nerve' },
    ]);
    expect(parseChecklist(checklistText(items), items, () => 'x')).toEqual(items);
  });
});
