import { appNow } from './appday.js';
// Morning readiness: four 1-5 subjective inputs → a 0-100 score. Soreness is
// inverted (less sore = more ready). Sub-5-item wellness questionnaires track
// fatigue as well as most objective metrics, with zero hardware.
export function readinessScore({ sleep = 0, energy = 0, soreness = 0, mood = 0 } = {}) {
  const raw = sleep + energy + mood + (6 - soreness); // range 4..20
  return Math.round(((raw - 4) / 16) * 100);
}

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Training load for a strength session, in minutes. Uses real elapsed time when
// it looks sane; falls back to a nominal 40 min for imported/edited sessions
// that lack reliable timestamps.
export function sessionLoadMinutes(s) {
  if (s.startedAt && s.finishedAt) {
    const min = (s.finishedAt - s.startedAt) / 60000;
    if (min >= 1 && min <= 240) return Math.round(min);
  }
  return 40;
}

// Intensity-weighted load (minutes) for a cardio record, so a threshold run counts
// more than an easy jog and an easy walk counts less than either. Runs use the 1–10
// perceived effort (effort 5 = neutral = 1×), falling back to avg HR; walks are light
// by default. Factors are clamped to [0.4, 2]× so one session can't dominate.
export function activityLoad(a, kind) {
  const mins = Math.round((a && a.durationMinutes) || 0);
  if (mins <= 0) return 0;
  const effortFactor = e => Math.max(0.4, Math.min(2, e / 5));
  const hrFactor = hr => Math.max(0.5, Math.min(2, (hr - 100) / 40 + 0.5));
  if (kind === 'run') {
    if (a.perceivedEffort > 0) return Math.round(mins * effortFactor(a.perceivedEffort));
    if (a.avgHr > 0) return Math.round(mins * hrFactor(a.avgHr));
    return mins;
  }
  if (kind === 'walk') {
    if (a.avgHr > 0) return Math.round(mins * hrFactor(a.avgHr));
    return Math.round(mins * 0.5);
  }
  return mins;
}

// Acute:Chronic Workload Ratio using training minutes as a transparent external
// load. acute = last 7 days total; chronic = 28-day average week (coupled).
// ratio in 0.8-1.3 is the evidence-backed "sweet spot"; <0.8 detraining, >1.5
// spike/injury-risk. Returns hasBaseline:false until ~4 weeks of history exist.
export function computeACWR(sessions, runs, walks, today = appNow()) {
  const load = {};
  const add = (date, mins) => { if (date && mins > 0) load[date] = (load[date] || 0) + mins; };
  for (const s of sessions) add(s.date, sessionLoadMinutes(s));
  for (const r of runs) add(r.date, activityLoad(r, 'run'));
  for (const w of walks) add(w.date, activityLoad(w, 'walk'));

  const sumDays = (offset, count) => {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset - i);
      sum += load[dayKey(d)] || 0;
    }
    return sum;
  };
  const acute = sumDays(0, 7);
  const chronicWeekly = sumDays(0, 28) / 4;
  const priorWindow = sumDays(7, 21);            // days 8-28 must have data to trust a baseline
  const hasBaseline = priorWindow > 0 && chronicWeekly > 0;
  const ratio = hasBaseline ? acute / chronicWeekly : null;
  let zone = 'baseline';
  if (ratio != null) {
    if (ratio < 0.8) zone = 'low';
    else if (ratio <= 1.3) zone = 'optimal';
    else if (ratio <= 1.5) zone = 'caution';
    else zone = 'high';
  }
  return { acute, chronicWeekly: Math.round(chronicWeekly), ratio, zone, hasBaseline };
}

// Hard-set counts landed on each body-part group in the current week (Mon-Sun).
// Each set counts if any of weight/reps/seconds was logged. Group is taken from
// the exercise definition, falling back to the session's group.
export function computeWeeklyVolume(sessions, exerciseGroupById = {}, today = appNow()) {
  const dow = today.getDay();
  const fromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - fromMon);
  const weekKeys = new Set();
  for (let i = 0; i < 7; i++) { const d = new Date(monday); d.setDate(monday.getDate() + i); weekKeys.add(dayKey(d)); }
  const counts = { arms: 0, legs: 0, core: 0 };
  for (const s of sessions) {
    if (!weekKeys.has(s.date)) continue;
    for (const ex of (s.exercises || [])) {
      const group = exerciseGroupById[ex.exerciseId] || s.bodyPartGroup;
      if (!(group in counts)) continue;
      for (const set of ex.sets) {
        if (set.reps != null || set.seconds != null || set.weight != null) counts[group]++;
      }
    }
  }
  return counts;
}

// Weekly (Mon–Sun) running + walking totals, so cardio is visible on the Progress
// tab (the hard-set volume board counts strength only — runs/walks are invisible
// there by design). Pure. Minutes are rounded; miles kept to one decimal.
export function computeWeeklyCardio(runs, walks, today = appNow()) {
  const dow = today.getDay();
  const fromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - fromMon);
  const weekKeys = new Set();
  for (let i = 0; i < 7; i++) { const d = new Date(monday); d.setDate(monday.getDate() + i); weekKeys.add(dayKey(d)); }
  let runMin = 0, walkMin = 0, runMiles = 0, walkMiles = 0, runCount = 0, walkCount = 0;
  for (const r of (runs || [])) if (weekKeys.has(r.date)) { runMin += Math.round(r.durationMinutes || 0); runMiles += r.distanceMiles || 0; runCount++; }
  for (const w of (walks || [])) if (weekKeys.has(w.date)) { walkMin += Math.round(w.durationMinutes || 0); walkMiles += w.distanceMiles || 0; walkCount++; }
  const round1 = n => Math.round(n * 10) / 10;
  return { runMin, walkMin, runMiles: round1(runMiles), walkMiles: round1(walkMiles), runCount, walkCount };
}

// Weekly cardio series for the Progress bar chart: one entry per week (oldest→
// newest), each with that week's sessions (date + miles + minutes) and total miles.
// Pure. `logs` are run OR walk logs (each has date + distanceMiles + durationMinutes).
export function weeklyCardioSeries(logs, weeks = 8, today = appNow()) {
  const dow = today.getDay();
  const fromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - fromMon);
  monday.setHours(0, 0, 0, 0);
  const out = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = new Date(monday); start.setDate(monday.getDate() - w * 7);
    const end = new Date(start); end.setDate(start.getDate() + 6);
    const startKey = dayKey(start), endKey = dayKey(end);
    const sessions = (logs || [])
      .filter(l => l && l.date >= startKey && l.date <= endKey)
      .map(l => ({ date: l.date, miles: l.distanceMiles || 0, durationMinutes: l.durationMinutes || 0 }))
      .sort((a, b) => a.date.localeCompare(b.date));
    const total = Math.round(sessions.reduce((s, x) => s + x.miles, 0) * 10) / 10;
    out.push({ weekStart: startKey, label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), sessions, total });
  }
  return out;
}

// Progressive-overload nudge: if EVERY working set of the last session hit or beat
// the rep target, suggest bumping the load next time. +5 lb for machines/barbell,
// +2.5 lb for dumbbells (finer jumps). Only for loaded lifts — never timed or
// bodyweight moves. Returns { from, to, inc } or null. Pure.
export function suggestProgression(prevSets, targetReps, exDef) {
  if (!prevSets || !prevSets.length || !targetReps) return null;
  if (exDef && (exDef.isTimed || exDef.isBodyweight)) return null;
  const working = prevSets.filter(s => s && !s.isDropSet && s.weight != null && s.reps != null);
  if (!working.length) return null;
  if (!working.every(s => s.reps >= targetReps)) return null;
  const topWeight = Math.max(...working.map(s => s.weight));
  if (!(topWeight > 0)) return null;
  const inc = (exDef && exDef.equipment === 'dumbbell') ? 2.5 : 5;
  return { from: topWeight, to: topWeight + inc, inc };
}

// One-line summary of active pain regions (level > 0), worst first, for the
// coach context and AI template adjustment. Empty string when nothing hurts.
export function painSummary(painLog = {}) {
  const active = Object.entries(painLog)
    .filter(([, v]) => v && v.level > 0)
    .sort((a, b) => b[1].level - a[1].level);
  if (!active.length) return '';
  return 'Active pain/soreness: ' + active.map(([region, v]) => `${region} ${v.level}/10${v.note ? ` (${v.note})` : ''}`).join(', ') + '.';
}

// Combine today's readiness, ACWR zone, and active pain into one go/caution/stop
// signal for the Log tab. Pure — takes already-computed inputs; every input is optional.
export function todayStatus({ readiness = null, acwr = null, painLog = {} } = {}) {
  const rank = { green: 0, amber: 1, red: 2 };
  let level = 'green';
  const reasons = [];
  const bump = (to, why) => { if (rank[to] > rank[level]) level = to; if (why) reasons.push(why); };

  const maxPain = Object.values(painLog || {}).reduce((m, v) => Math.max(m, (v && v.level) || 0), 0);
  if (maxPain >= 6) bump('red', `pain ${maxPain}/10`);
  else if (maxPain >= 3) bump('amber', `pain ${maxPain}/10`);

  if (acwr && acwr.hasBaseline) {
    if (acwr.zone === 'high') bump('red', 'load spiking');
    else if (acwr.zone === 'caution') bump('amber', 'load climbing');
    else if (acwr.zone === 'low') bump('amber', 'detraining');
  }

  if (readiness != null) {
    if (readiness < 34) bump('red', `readiness ${readiness}`);
    else if (readiness < 55) bump('amber', `readiness ${readiness}`);
  }

  const label = level === 'green' ? 'Good to go' : level === 'amber' ? 'Ease in today' : 'Back off today';
  return { level, label, reason: reasons.join(' · ') };
}

// Roll L/R imbalance across history per unilateral exercise, so the rehab story is the
// gap CLOSING over weeks (the in-session flag is only today's set). For each unilateral
// exercise it builds a chronological gap% series (per session, avg of each side's metric),
// then reports the current gap + weaker side, a trend, and whether it's still flagged
// (>=15%). Sorted worst-first. Pure — sessions can be any order.
export function asymmetryBoard(sessions, exercises) {
  const defById = {};
  for (const e of (exercises || [])) defById[e.id] = e;
  const dated = (sessions || []).filter(s => s && s.date).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  const byEx = {};
  for (const sess of dated) {
    for (const ex of (sess.exercises || [])) {
      const def = defById[ex.exerciseId];
      if (!def || !def.isUnilateral) continue;
      const metric = def.isTimed ? 'seconds' : (def.isBodyweight ? 'reps' : 'weight');
      const sides = { L: [], R: [] };
      for (const s of (ex.sets || [])) {
        const v = s[metric];
        if (v != null && (s.side === 'L' || s.side === 'R')) sides[s.side].push(v);
      }
      if (!sides.L.length || !sides.R.length) continue;
      const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
      const l = avg(sides.L), r = avg(sides.R);
      const hi = Math.max(l, r);
      if (hi <= 0) continue;
      const rec = byEx[ex.exerciseId] || (byEx[ex.exerciseId] = { name: def.name || ex.exerciseName || ex.exerciseId, gaps: [], weaker: [] });
      rec.gaps.push(Math.round((1 - Math.min(l, r) / hi) * 100));
      rec.weaker.push(l < r ? 'L' : 'R');
    }
  }
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const out = [];
  for (const [exerciseId, rec] of Object.entries(byEx)) {
    if (rec.gaps.length < 2) continue;
    const gaps = rec.gaps;
    let trend = 'flat';
    if (gaps.length >= 4) {
      const half = Math.floor(gaps.length / 2);
      const d = mean(gaps.slice(half)) - mean(gaps.slice(0, half));
      trend = d <= -3 ? 'improving' : d >= 3 ? 'worsening' : 'flat';
    }
    out.push({
      exerciseId,
      name: String(rec.name).replace(/_/g, ' '),
      currentGap: gaps[gaps.length - 1],
      weaker: rec.weaker[rec.weaker.length - 1],
      trend,
      series: gaps,
      flagged: gaps[gaps.length - 1] >= 15,
      sessions: gaps.length,
    });
  }
  return out.sort((a, b) => b.currentGap - a.currentGap);
}

// Aerobic efficiency factor: speed (m/min) per heart beat. Rising over time = fitter
// (more distance per heartbeat, even at the same pace). Null without HR/distance/time.
export function efficiencyFactor(run) {
  if (!(run && run.avgHr > 0 && run.distanceMiles > 0 && run.durationMinutes > 0)) return null;
  const metersPerMin = (run.distanceMiles * 1609.344) / run.durationMinutes;
  return Math.round((metersPerMin / run.avgHr) * 100) / 100;
}

// Efficiency + cadence series over recent runs that have heart rate, oldest→newest,
// capped at `limit`. Cadence is per-leg ×2 (steps/min); null when the run lacks it.
export function runEfficiencySeries(runs, limit = 12) {
  return (runs || [])
    .filter(r => efficiencyFactor(r) != null)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(-limit)
    .map(r => ({ date: r.date, ef: efficiencyFactor(r), cadence: r.avgCadence != null ? Math.round(r.avgCadence * 2) : null }));
}

// Detect a stalled lift from a chronological e1RM series (oldest→newest).
// Stalled when the best estimate is 3+ sessions in the past (no PR since) and
// there are at least 4 data points. Returns sessions-since-best for the nudge.
export function detectStall(series) {
  const vals = series.filter(v => v != null);
  if (vals.length < 4) return { stalled: false, sinceBest: 0 };
  const best = Math.max(...vals);
  let sinceBest = 0;
  for (let i = vals.length - 1; i >= 0; i--) {
    if (vals[i] >= best) break;
    sinceBest++;
  }
  return { stalled: sinceBest >= 3, sinceBest, best };
}

// Consecutive days a daily goal has been met (count >= target), ending today —
// or yesterday if today isn't met yet, so an untouched today doesn't break it.
export function goalStreak(logForGoal = {}, target = 1, today = appNow()) {
  const met = d => (logForGoal[dayKey(d)] || 0) >= target;
  let streak = 0;
  const cur = new Date(today);
  if (!met(cur)) cur.setDate(cur.getDate() - 1);
  while (met(cur)) { streak++; cur.setDate(cur.getDate() - 1); }
  return streak;
}

// Full / partial / missed day counts for a checklist goal over the last `days` days.
// Today only counts once it is full (an unfinished today is not a partial day yet), and
// days before the goal existed (`since`, YYYY-MM-DD) are not counted as missed.
export function checklistHistory(logForGoal = {}, target = 1, { days = 30, today = appNow(), since = null } = {}) {
  const out = { full: 0, partial: 0, missed: 0 };
  const cur = new Date(today);
  for (let i = 0; i < days; i++, cur.setDate(cur.getDate() - 1)) {
    const key = dayKey(cur);
    if (since && key < since) break;
    const n = logForGoal[key] || 0;
    if (n >= target) out.full++;
    else if (i === 0) continue;
    else if (n > 0) out.partial++;
    else out.missed++;
  }
  return out;
}

// When a checklist's item count changes, keep past days meaning what they meant: a day
// that was full stays full, a partial day stays partial. Returns a new log object.
export function rescaleChecklistLog(logForGoal = {}, oldTarget, newTarget) {
  if (!oldTarget || oldTarget === newTarget) return { ...logForGoal };
  const out = {};
  for (const [date, n] of Object.entries(logForGoal)) {
    if (n >= oldTarget) out[date] = newTarget;
    else if (newTarget > 1 && n > 0) out[date] = Math.min(n, newTarget - 1);
  }
  return out;
}

// Checklist text <-> items. One item per line as "Name, detail"; a line ending in a
// colon starts a group. Items keep their id when the name is unchanged, so today's
// ticks survive an edit.
export function parseChecklist(text, prevItems = [], makeId = () => crypto.randomUUID()) {
  const byTitle = new Map(prevItems.map(it => [it.title.toLowerCase(), it.id]));
  const used = new Set();
  const items = [];
  let group = '';
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.endsWith(':')) { group = line.slice(0, -1).trim(); continue; }
    const cut = line.indexOf(',');
    const title = (cut === -1 ? line : line.slice(0, cut)).trim();
    const detail = cut === -1 ? '' : line.slice(cut + 1).trim();
    if (!title) continue;
    let id = byTitle.get(title.toLowerCase());
    if (!id || used.has(id)) id = makeId();
    used.add(id);
    // Keep fields the text box cannot show (priority, exercise links) on an unchanged item.
    const prev = prevItems.find(it => it.id === id) || {};
    items.push({ ...prev, id, title, detail, group });
  }
  return items;
}

// ── Checklist "done" rules (Dec 2026) ─────────────────────────────────────────
// A checklist goal may carry `requiredGroups` (every item in those groups must be
// ticked) and `doneMin` (how many of the other items are also needed). Without them,
// the day is done when every item is ticked. The day's goalLog value is a CREDIT:
// the target when the day is done, otherwise at most target-1, so streaks and history
// read "done" / "not done" with no partial credit.
const isReq = (g, it) => Array.isArray(g.requiredGroups) && g.requiredGroups.includes(it.group || '');
export function checklistTarget(g) {
  const items = (g && g.items) || [];
  if (g == null || g.doneMin == null) return items.length;
  const req = items.filter(it => isReq(g, it)).length;
  return req + Math.min(g.doneMin, items.length - req);
}
export function checklistStatus(g, tickedIds = []) {
  const items = (g && g.items) || [];
  const on = new Set(tickedIds);
  const req = items.filter(it => isReq(g, it));
  const opt = items.filter(it => !isReq(g, it));
  const reqDone = req.filter(it => on.has(it.id)).length;
  const optDone = opt.filter(it => on.has(it.id)).length;
  const optNeed = g && g.doneMin != null ? Math.min(g.doneMin, opt.length) : opt.length;
  const done = items.length > 0 && reqDone === req.length && optDone >= optNeed;
  return { reqDone, reqTotal: req.length, optDone, optNeed, ticked: reqDone + optDone, done };
}
export function checklistCredit(g, tickedIds = []) {
  const target = checklistTarget(g);
  const s = checklistStatus(g, tickedIds);
  return s.done ? target : Math.min(s.ticked, Math.max(0, target - 1));
}

// Priority = how often an item should be done: daily (green), often (yellow),
// sometimes (red, mostly gym-only). An item is "due" once it has gone this many days
// without a tick, counted from its last tick or from when priorities were set.
export const PRIORITY_DUE_DAYS = { daily: 2, often: 4, sometimes: 10 };
export function dueItems(g, checksForGoal = {}, todayKey, since = null) {
  const out = [];
  const dayMs = 86400000;
  const t = new Date(`${todayKey}T12:00:00`);
  const dates = Object.keys(checksForGoal).filter(d => d <= todayKey).sort().reverse();
  for (const it of (g && g.items) || []) {
    const limit = PRIORITY_DUE_DAYS[it.priority];
    if (!limit) continue;
    const last = dates.find(d => (checksForGoal[d] || []).includes(it.id)) || null;
    const from = last || since;
    if (!from) continue;
    const days = Math.round((t - new Date(`${from}T12:00:00`)) / dayMs);
    if (days >= limit) out.push({ id: it.id, title: it.title, priority: it.priority, days, never: !last });
  }
  return out.sort((a, b) => b.days / PRIORITY_DUE_DAYS[b.priority] - a.days / PRIORITY_DUE_DAYS[a.priority]);
}

// Which checklist items a finished workout covers: an item with `exerciseIds` is ticked
// when the session has one of those exercises with at least one logged set.
export function itemsCoveredBySession(g, session) {
  const did = new Set(((session && session.exercises) || [])
    .filter(ex => (ex.sets || []).some(s => s.done || s.weight != null || s.reps != null || s.seconds != null))
    .map(ex => ex.exerciseId));
  return ((g && g.items) || []).filter(it => (it.exerciseIds || []).some(id => did.has(id))).map(it => it.id);
}
// The same exercise on other checklists (they share an exercise link), so one tick
// covers it everywhere. Returns [{ goal, ids }].
export function sameItemElsewhere(goals, goalId, itemId) {
  const item = ((goals || []).find(g => g.id === goalId)?.items || []).find(it => it.id === itemId);
  const ids = new Set((item && item.exerciseIds) || []);
  if (!ids.size) return [];
  return (goals || []).filter(g => g.id !== goalId && Array.isArray(g.items))
    .map(goal => ({ goal, ids: goal.items.filter(it => (it.exerciseIds || []).some(id => ids.has(id))).map(it => it.id) }))
    .filter(x => x.ids.length);
}

// Sleep is typed as hours + minutes and kept as decimal hours (8 h 7 min -> 8.12).
// null = left empty; NaN = not a real length of sleep.
export function sleepToHours(h, m) {
  const a = String(h ?? '').trim(), b = String(m ?? '').trim();
  if (!a && !b) return null;
  const hrs = Number(a || 0), mins = Number(b || 0);
  if (!(hrs >= 0 && hrs <= 24 && mins >= 0 && mins < 60)) return NaN;
  return Math.round((hrs + mins / 60) * 100) / 100;
}
export function hoursToSleep(dec) {
  if (dec == null || dec === '' || !Number.isFinite(Number(dec))) return null;
  const t = Math.round(Number(dec) * 60);
  return { h: Math.floor(t / 60), m: t % 60 };
}
export function checklistText(items = []) {
  const lines = [];
  let group = null;
  for (const it of items) {
    if ((it.group || '') !== (group ?? '')) { group = it.group || ''; if (group) lines.push(`${group}:`); }
    lines.push(it.detail ? `${it.title}, ${it.detail}` : it.title);
  }
  return lines.join('\n');
}

export function calcE1RM(weight, reps) {
  if (!weight || !reps || reps > 20) return null;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + reps / 30));
}

export function getBestE1RM(sets) {
  // Skip ALL drop sets — they're intentionally lighter and shouldn't set/pollute the
  // e1RM, PR, or chart (cross-exercise drops carry altExerciseId; both are excluded).
  const vals = (sets || []).filter(s => s && !s.isDropSet && !s.altExerciseId).map(s => calcE1RM(s.weight, s.reps)).filter(v => v != null);
  return vals.length ? Math.max(...vals) : null;
}

export function findPRIndices(data) {
  let max = -Infinity;
  return data.map(v => {
    if (v == null) return false;
    const isPR = v > max;
    if (isPR) max = v;
    return isPR;
  });
}

export function percentChange(data) {
  const valid = data.filter(v => v != null);
  if (valid.length < 2) return 0;
  return Math.round(((valid[valid.length - 1] - valid[0]) / valid[0]) * 100);
}

function localDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildConsistencyMap(activityByDate, weeks = 12, today = appNow()) {
  const LEVEL = { arms: 3, legs: 3, core: 3, run: 2, walk: 1 };
  const dayOfWeek = today.getDay(); // 0=Sun
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const currentMonday = new Date(today);
  currentMonday.setDate(today.getDate() - daysFromMonday);
  currentMonday.setHours(0, 0, 0, 0);

  const cells = [];
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(currentMonday);
      date.setDate(currentMonday.getDate() - (weeks - 1 - w) * 7 + d);
      if (date > today) continue;
      const key = localDateKey(date);
      const activity = activityByDate[key] || null;
      cells.push({ weekIdx: w, dayIdx: d, level: activity ? (LEVEL[activity] ?? 0) : 0, date: key, activity });
    }
  }
  return cells;
}
