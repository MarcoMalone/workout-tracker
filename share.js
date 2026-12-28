// Share a workout as a one-page summary (Dec 28). Pure functions: buildShareModel turns
// one logged session plus the history before it into what the page shows;
// share-pdf.js draws it. No DOM, no DB, so it is unit-tested in Node.
import { getBestE1RM } from './metrics.js';
import { cardioMinutes, liftingMinutes, cardioLine } from './cardio.js';

const fmtNum = n => (Math.round(n * 10) / 10).toLocaleString('en-US');

// Sets that count: something was typed in. Drop sets stay (shown with a "drop" tag)
// but never count toward volume comparisons' top set or PRs.
const realSets = ex => (ex.sets || []).filter(s => s && (s.weight != null || s.reps != null || s.seconds != null));

// Volume = weight × reps over every set with both (drop sets included: work done).
export function exerciseVolume(ex) {
  return realSets(ex).reduce((n, s) => n + ((Number(s.weight) || 0) * (Number(s.reps) || 0)), 0);
}

// The heaviest non-drop set (ties broken by reps). Used for "+5 lb" / "+2 reps".
export function topSet(ex) {
  let best = null;
  for (const s of realSets(ex)) {
    if (s.isDropSet) continue;
    const w = Number(s.weight) || 0, r = Number(s.reps) || 0, sec = Number(s.seconds) || 0;
    if (!best || w > best.w || (w === best.w && r > best.r) || (w === best.w && r === best.r && sec > best.sec)) best = { w, r, sec };
  }
  return best;
}

// Compact set text. One-sided work done the same on both sides collapses to "each side";
// identical sets collapse to "3 × 12 @ 25". Otherwise list them: "115×10, 110×8, 100×6".
export function setsText(ex, unit = 'lbs') {
  const sets = realSets(ex);
  if (!sets.length) return '';
  const one = s => {
    if (s.seconds != null && s.weight == null) return `${s.seconds}s`;
    if (s.weight == null) return `${s.reps}`;
    return `${fmtNum(s.weight)}×${s.reps ?? '?'}`;
  };
  let rows = sets;
  let sideNote = '';
  const sided = sets.every(s => s.side === 'L' || s.side === 'R');
  if (sided) {
    const L = sets.filter(s => s.side === 'L').map(one), R = sets.filter(s => s.side === 'R').map(one);
    if (L.join() === R.join()) { rows = sets.filter(s => s.side === 'L'); sideNote = ' each side'; }
  }
  const parts = rows.map(s => one(s) + (s.isDropSet ? ' (drop)' : ''));
  const allSame = parts.every(p => p === parts[0]);
  const u = sets.some(s => s.weight != null) ? ` ${unit === 'kg' ? 'kg' : 'lb'}` : '';
  const isTimed = sets.every(s => s.seconds != null && s.weight == null);
  const isReps = sets.every(s => s.weight == null && s.seconds == null);
  if (allSame && parts.length > 1) {
    const p = parts[0];
    if (isTimed) return `${parts.length} × ${p}${sideNote}`;
    if (isReps) return `${parts.length} × ${p} reps${sideNote}`;
    const [w, r] = p.split('×');
    return `${parts.length} × ${r} @ ${w}${u}${sideNote}`;
  }
  if (isReps) return `${parts.join(', ')} reps${sideNote}`;
  return `${parts.join(', ')}${u}${sideNote}`;
}

// Change vs the last time this exercise was logged: top set weight first, then reps,
// then seconds. Returns { kind: 'up'|'down'|'same'|'new', text }.
export function exerciseChange(ex, prevEx, unit = 'lbs') {
  const now = topSet(ex);
  if (!now) return null;
  if (!prevEx) return { kind: 'new', text: 'first time' };
  const was = topSet(prevEx);
  if (!was) return { kind: 'new', text: 'first time' };
  const u = unit === 'kg' ? 'kg' : 'lb';
  if (now.w !== was.w && (now.w || was.w)) {
    const d = now.w - was.w;
    return { kind: d > 0 ? 'up' : 'down', text: `${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d))} ${u}` };
  }
  if (now.r !== was.r && (now.r || was.r)) {
    const d = now.r - was.r;
    return { kind: d > 0 ? 'up' : 'down', text: `${d > 0 ? '+' : '−'}${Math.abs(d)} rep${Math.abs(d) === 1 ? '' : 's'}` };
  }
  if (now.sec !== was.sec && (now.sec || was.sec)) {
    const d = now.sec - was.sec;
    return { kind: d > 0 ? 'up' : 'down', text: `${d > 0 ? '+' : '−'}${Math.abs(d)}s` };
  }
  return { kind: 'same', text: 'same as last' };
}

const sessionKey = s => `${s.date || ''}|${String(s.startedAt || 0).padStart(15, '0')}`;

// history: every logged session (any order). defs: exercise definitions by id (unit,
// isBodyweight). ptIds: exercise ids linked to a PT checklist (hidden when showPT is off).
export function buildShareModel(session, history, defs = {}, ptIds = new Set(), opts = {}) {
  const showPT = !!opts.showPT;
  const before = (history || []).filter(s => s && s.id !== session.id && sessionKey(s) < sessionKey(session))
    .sort((a, b) => sessionKey(b).localeCompare(sessionKey(a)));
  const lastOf = id => {
    for (const s of before) { const e = (s.exercises || []).find(x => x.exerciseId === id && realSets(x).length); if (e) return { ex: e, date: s.date }; }
    return null;
  };
  const bestBefore = id => {
    let best = 0;
    for (const s of before) for (const e of s.exercises || []) if (e.exerciseId === id) { const b = getBestE1RM(e.sets); if (b && b > best) best = b; }
    return best;
  };
  const exercises = [];
  let hiddenPT = 0;
  for (const ex of session.exercises || []) {
    if (!realSets(ex).length) continue;
    const isPT = ptIds.has(ex.exerciseId);
    if (isPT && !showPT) { hiddenPT++; continue; }
    const def = defs[ex.exerciseId] || {};
    const unit = def.unit || 'lbs';
    const prev = lastOf(ex.exerciseId);
    const change = exerciseChange(ex, prev && prev.ex, unit);
    const e1 = getBestE1RM(ex.sets);
    const prBefore = bestBefore(ex.exerciseId);
    const pr = !!(e1 && prev && e1 > prBefore);
    exercises.push({
      name: (ex.exerciseName || def.name || 'Exercise').replace(/_/g, ' '),
      sets: setsText(ex, unit), change, pr, isPT,
      supersetId: ex.supersetId || null,
      volume: exerciseVolume(ex), prevVolume: prev ? exerciseVolume(prev.ex) : null,
    });
  }
  const volume = exercises.reduce((n, e) => n + e.volume, 0);
  // Like for like only: skipped or added exercises would swing a whole-workout total.
  // Same workout done before → the exercises done both times, this time vs that day.
  // Otherwise each exercise against the last time it was logged anywhere.
  const sameBefore = session.templateId ? before.find(s => s.templateId === session.templateId) : null;
  let compare = null;
  if (sameBefore) {
    let was = 0, now = 0, count = 0;
    for (const ex of session.exercises || []) {
      if (!showPT && ptIds.has(ex.exerciseId)) continue;
      const p = (sameBefore.exercises || []).find(e => e.exerciseId === ex.exerciseId);
      const a = exerciseVolume(ex), b = p ? exerciseVolume(p) : 0;
      if (a > 0 && b > 0) { was += b; now += a; count++; }
    }
    if (was > 0) compare = { basis: 'workout', date: sameBefore.date, count, was, now, pct: Math.round((now - was) / was * 100) };
  }
  if (!compare) {
    const both = exercises.filter(e => e.prevVolume > 0 && e.volume > 0);
    const was = both.reduce((n, e) => n + e.prevVolume, 0), now = both.reduce((n, e) => n + e.volume, 0);
    if (was > 0) compare = { basis: 'exercises', count: both.length, was, now, pct: Math.round((now - was) / was * 100) };
  }
  const lift = liftingMinutes(session);
  const cmin = cardioMinutes(session);
  return {
    title: session.templateName || 'Workout',
    date: session.date,
    liftMin: lift, cardioMin: cmin,
    cardio: (session.cardio || []).map(cardioLine),
    exercises, hiddenPT,
    totals: {
      exercises: exercises.length,
      sets: (session.exercises || []).filter(x => showPT || !ptIds.has(x.exerciseId)).reduce((n, x) => n + realSets(x).filter(s => !s.isDropSet).length, 0),
      volume,
    },
    compare,
    ups: exercises.filter(e => e.change && e.change.kind === 'up').length,
    prs: exercises.filter(e => e.pr).length,
    showMetrics: !!opts.showMetrics,
    notes: opts.showNotes ? (session.sessionNotes || '') : '',
  };
}
