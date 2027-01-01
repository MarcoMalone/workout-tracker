// Morning routine timer (Dec 28): Marco's worksheet picks, in his order, timed one by
// one. Pure logic only (no DOM, no DB). A run is kept apart from logged workouts so
// daily mobility never skews lifting history, volume, training load or weight prefills.
//
// exerciseIds link an item to the PT / Mobility checklists (see itemsCoveredBySession).
const OPEN_BOOKS = 'Open books (thoracic rotation)';
const OPEN_BOOKS_HOW = 'On your side, knees bent and stacked. Swing the top arm open to the floor behind you, chest follows. 8 each side';
export const MORNING_SECTIONS = [
  { id: 'plyo', title: 'Plyo and mobility', items: [
    ['pogo', 'Pogo jumps'], ['twists', 'Body twists'], ['waves', 'Body waves'], ['elephant', 'Elephant walks'],
    ['squat', 'Squat holds', 'Rock back and forth while you hold'], ['squattwist', 'Thoracic twists in the squat hold', 'Stay down in the squat, twist to each side'],
    ['tspine', OPEN_BOOKS, OPEN_BOOKS_HOW, ['ex-open-books']], ['cossack', 'Cossack squats'],
    ['pancake', 'Isometric pancake'], ['wgs', "World's greatest stretch", '', ['ex-worlds-greatest']], ['catcow', 'Cat cow'],
    ['needle', 'Needle threads', '3 × 10 each side. Counts for PT', ['ex-thread-the-needle']],
    ['seatedhip', 'Seated hip rotations', '2 × 12. Counts for PT and Mobility', ['ex-seated-hip-rotations', 'ex-9090-switches']], ['dislocates', 'Shoulder dislocations'], ['trunk', 'Trunk twists'],
  ] },
  { id: 'feet', title: 'Feet, ankles and calves', items: [
    ['ball', 'Lacrosse ball on each arch'], ['kot', 'Knee over toe hold', '2 × 20 sec each leg, at end range'],
    ['kotside', 'Knee side to side', 'Stay in the knee-over-toe position, each leg'], ['circles', 'Ankle circles', 'Both directions, each ankle'],
    ['calf', 'Calf stretch', '20 sec each'],
  ] },
  { id: 'hips', title: 'Quads, adductors and glutes', items: [
    ['reach', 'Quad reach-behind isometric'], ['baby', 'Happy baby'],
    ['cop', 'Copenhagen + butterfly bridge', '3 rounds: right 30 sec, 10 bridges, left 30 sec', ['ex-copenhagen-hold', 'ex-butterfly-bridge']],
    ['star', 'Side star plank', '3 × 25 sec each side', ['ex-side-star-plank']],
  ] },
  { id: 'extra', title: 'If you have time, top first', optional: true, items: [
    ['kneeling', 'Kneeling hip adductor stretch', '2 × 30 sec. On your must-do PT list', ['ex-kneeling-hip-flexor-stretch']],
    ['thomas', 'Thomas hip flexor stretch', '2 × 30 sec. On your must-do PT list', ['ex-thomas-stretch']],
    ['pigeon', 'Pigeon stretch', 'On your must-do PT list', ['ex-modified-pigeon']],
    ['overcoming', 'Overcoming isometrics, ER and IR', '3 × 10 sec each way, all-out into the wall', ['ex-overcoming-iso-er-ir']],
    ['pronation', 'Wrist pronation, dumbbell', '5 lb, 10 sec holds, 2 sets', ['ex-wrist-pronation-db']],
    ['brachio', 'Brachioradialis holds', 'Hammer grip, then pronation: 3 × 30 sec each at 50-70%', ['ex-brachioradialis-iso']],
    ['bander', 'Band ER, elbow at your side'], ['bandir', 'Band 90/90 internal rotation'], ['band9er', 'Band 90/90 external rotation'],
    ['lat', 'Lat stretch'], ['wristband', 'Wrist flexion band'],
    ['rolls', 'Lacrosse ball roll-outs', 'Forearm, triceps, back of shoulder'], ['flexbar', 'Flex bar series', '6 directions. Skip if you do it tonight'],
  ] },
];

// New checklist links these items rely on (added once by migrate-data.js).
export const MORNING_GOAL_LINKS = {
  'copenhagens with active adduction': 'ex-copenhagen-hold',
  'thomas hip flexor stretch': 'ex-thomas-stretch',
  'seated hip rotations': 'ex-seated-hip-rotations',
  [OPEN_BOOKS.toLowerCase()]: 'ex-open-books',
  "world's greatest stretch": 'ex-worlds-greatest',
  'postural ball series': 'ex-postural-ball',
  'radial nerve glides': 'ex-radial-nerve-glides',
};
// Dec 29: one name per exercise everywhere. Old title -> [title, detail it had, new detail].
const RENAMES = {
  '90/90 hip switches': ['Seated hip rotations', '8-10 slow switches', '2×12, same as on your PT list'],
  'open books': [OPEN_BOOKS, '8 per side', OPEN_BOOKS_HOW],
};
export function linkMorningGoals(goals) {
  let changed = false;
  for (const g of goals || []) for (const it of g.items || []) {
    const to = RENAMES[String(it.title || '').toLowerCase()];
    if (to) { it.title = to[0]; if (!it.detail || it.detail === to[1]) it.detail = to[2]; changed = true; }
    const id = MORNING_GOAL_LINKS[String(it.title || '').toLowerCase()];
    if (!id || (it.exerciseIds || []).includes(id)) continue;
    it.exerciseIds = [...(it.exerciseIds || []), id];
    changed = true;
  }
  return changed;
}

// ── Sets ──
// An item's usual sets come from its dose text ("3 × 25 sec", "2 sets", "3 rounds").
// `scale` is sets done / usual sets, so a short day never skews his average time.
const SETS_RE = /(\d+)(?=\s*×|\s+sets\b|\s+rounds\b)/;
export const MAX_SETS = 12;
export const baseSets = (key, dose) => (key === 'wrist' ? 1 : Number((SETS_RE.exec(dose || '') || [])[1]) || 1);
// Whole number in range whatever a restored backup holds.
export const setsOf = it => Math.min(MAX_SETS, Math.max(1, Math.round(Number(it.sets || it.rounds)) || 1));
export function setSets(it, n) {
  const sets = Math.min(MAX_SETS, Math.max(1, Math.round(n) || 1));
  if (!it.base) it.base = it.rounds ? 3 : baseSets(it.key, it.dose); // runs saved before Dec 31
  if (it.key !== 'wrist') it.dose = (it.dose || '').replace(SETS_RE, sets);
  it.sets = sets; it.scale = sets / it.base;
  delete it.rounds;
  return it;
}
// The sets he last chose for each exercise, so a change sticks. Copenhagens are left to
// the plan (3, or 2 when tired).
export function chosenSets(runs) {
  const out = {};
  for (const r of (runs || []).slice().sort((a, b) => a.startedAt - b.startedAt)) for (const it of r.items || []) {
    if (it.picked && it.sets && it.key !== 'cop') out[it.key] = setsOf(it);
  }
  return out;
}
// "Set done": close the current set's time and keep the exercise running.
export function markSet(run, now) {
  if (run.cur == null) return;
  resumeRun(run, now);
  settle(run, now);
  const it = run.items[run.cur];
  const laps = it.laps || (it.laps = []);
  laps.push(Math.max(0, it.ms - laps.reduce((a, b) => a + b, 0)));
  if (laps.length >= setsOf(it)) setSets(it, laps.length + 1);
}
// The last set ends when the exercise does; what he timed is what he did.
function closeSets(it) {
  if (!it.laps || !it.laps.length) return;
  const rest = it.ms - it.laps.reduce((a, b) => a + b, 0);
  if (rest > 2000 || !it.laps.length) it.laps.push(rest);
  setSets(it, it.laps.length);
}
// Fix an item by hand, during a run or afterwards: done without the timer, a wrong time,
// or a different number of sets. ms null = done, time not known (left out of averages).
export function editItem(run, now, i, { done, ms = null, sets }) {
  const it = run.items[i];
  if (!it) return;
  if (i === run.cur) markRun(run, now, done ? 'done' : 'skip');
  it.status = done ? 'done' : run.finishedAt == null ? null : 'skip';
  if (!done) { it.ms = 0; delete it.laps; delete it.manual; if (run.cur == null && run.finishedAt == null) { run.cur = i; run.curSince = now; } return; }
  const next = Math.max(0, Math.round(ms || 0));
  if (Math.floor(next / 1000) !== Math.floor(it.ms / 1000)) { it.ms = next; it.manual = true; delete it.laps; }
  if (sets && sets !== setsOf(it)) { setSets(it, sets); it.picked = true; delete it.laps; }
}
export function setsText(it) {
  const n = setsOf(it);
  if (it.laps && it.laps.length > 1) return `${n} sets: ${it.laps.map(clock).join(', ')}`;
  if (n < 2) return '';
  return it.ms ? `${n} sets, about ${clock(it.ms / n)} each` : `${n} sets`;
}

// With a plan (see plan.js) the run follows it; without one it is the full routine, for
// timing everything once.
const FULL = MORNING_SECTIONS.map(s => ({ id: s.id, title: s.title, items: s.items.map(([key, name, dose = '', exerciseIds = []]) => { const base = baseSets(key, dose); return { key, name, dose, exerciseIds, base, sets: base, scale: 1 }; }) }));
export const runSections = run => run.sections || FULL;
export function newRun(now, date, id, plan = null) {
  const secs = plan ? plan.sections : FULL;
  const items = secs.flatMap(s => s.items.map(it => ({ ...it, section: s.id, status: null, ms: 0 })));
  return { id, date, slot: plan ? plan.slot : 'morning', sections: secs.map(({ id: sid, title }) => ({ id: sid, title })), startedAt: now, finishedAt: null, pausedAt: null, pausedMs: 0, cur: 0, curSince: now, items };
}

// Move the running item's clock up to now. Clocks are timestamps, not ticks, so a
// locked phone or a closed app loses nothing.
function settle(run, now) {
  if (run.cur != null && run.pausedAt == null) run.items[run.cur].ms += Math.max(0, now - run.curSince);
  run.curSince = now;
}
export function itemMs(run, i, now) {
  const live = i === run.cur && run.pausedAt == null && run.finishedAt == null;
  return run.items[i].ms + (live ? Math.max(0, now - run.curSince) : 0);
}
export function totalMs(run, now) {
  const end = run.finishedAt ?? run.pausedAt ?? now;
  return Math.max(0, end - run.startedAt - run.pausedMs);
}
export function pauseRun(run, now) { if (run.pausedAt == null) { settle(run, now); run.pausedAt = now; } }
export function resumeRun(run, now) {
  if (run.pausedAt == null) return;
  run.pausedMs += now - run.pausedAt;
  run.pausedAt = null;
  run.curSince = now;
}
// Done or skipped: finish this section, then go to the first item still open, so must-do
// work jumped over comes before anything optional.
export function markRun(run, now, status) {
  if (run.cur == null) return;
  resumeRun(run, now);
  settle(run, now);
  const i = run.cur;
  run.items[i].status = status;
  if (status === 'done') closeSets(run.items[i]);
  const open = k => run.items[k].status == null;
  const order = [...run.items.keys()];
  const next = order.slice(i + 1).find(k => open(k) && run.items[k].section === run.items[i].section) ?? order.find(open);
  run.cur = next ?? null;
}
// Jump to any item; one already marked is reopened and its clock carries on.
export function jumpRun(run, now, i) {
  if (!run.items[i] || i === run.cur) return;
  resumeRun(run, now);
  settle(run, now);
  run.cur = i;
  run.items[i].status = null;
}
export function finishRun(run, now) {
  settle(run, now);
  if (run.pausedAt != null) { run.pausedMs += now - run.pausedAt; run.pausedAt = null; }
  run.finishedAt = now;
  run.cur = null;
}

export const doneItems = run => (run.items || []).filter(it => it.status === 'done');
// What the checklists need to see: the linked exercises that were marked done.
export function runAsSession(run) {
  return { date: run.date, exercises: doneItems(run).flatMap(it => it.exerciseIds.map(exerciseId => ({ exerciseId, sets: [{ done: true }] }))) };
}
// Average time per item over the runs where it was done.
export function averageMs(runs) {
  const acc = {};
  for (const r of runs || []) for (const it of doneItems(r)) {
    if (!(it.ms > 0)) continue; // ticked by hand without a time
    const a = acc[it.key] || (acc[it.key] = { sum: 0, n: 0 });
    a.sum += it.ms / (it.scale || 1); a.n++; // 2 of 3 Copenhagen rounds count as a full-length estimate
  }
  return Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, a.sum / a.n]));
}
export function sectionTimes(run) {
  return runSections(run).map(s => {
    const items = run.items.filter(it => it.section === s.id);
    return { id: s.id, title: s.title, done: items.filter(it => it.status === 'done').length, total: items.length, ms: items.reduce((n, it) => n + it.ms, 0) };
  });
}
export function clock(ms) {
  const s = Math.floor(Math.max(0, ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}
export function morningNoteFor(runs) {
  const recent = (runs || []).slice().sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
  if (!recent.length) return '';
  return `Mobility and PT routine (light work, not lifting):\n${recent.map(r => `- ${r.date}${r.slot === 'night' ? ' night' : ''}: ${Math.round(totalMs(r, r.finishedAt) / 60000)} min; did ${doneItems(r).map(it => it.name).join(', ') || 'nothing'}`).join('\n')}`;
}
