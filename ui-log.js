import { getTemplates, getTemplate, getExercise, getExercises, addExercise, getLastSessionForExercise, getSessionsForExercise, saveSession, getSetting, setSetting, addRunLog, addWalkLog, getRunLogs, getWalkLogs, getAllSessions, deleteTemplate, addTemplate, getReadiness, getReadinessLog, saveReadiness, getGoals, getGoalLog, saveGoals, setGoalProgress, getGoalChecks, setGoalChecked, getPainLog } from './db.js';
import { readinessScore, goalStreak, checklistHistory, rescaleChecklistLog, parseChecklist, checklistText, checklistTarget, checklistStatus, checklistCredit, dueItems, itemsCoveredBySession, sameItemElsewhere, sleepToHours, hoursToSleep, painSummary, calcE1RM, getBestE1RM, suggestProgression, computeACWR, todayStatus } from './metrics.js';
import { showHelpCenter } from './ui-help.js';
import { switchTab } from './app.js';
import { haptic } from './haptics.js';
import { acquire as acquireWakeLock, release as releaseWakeLock, wakeLockEnabled, wakeLockSupported, wakeLockHeld } from './wakelock.js';
import { infoBtnHTML, termSpan, wireInfo } from './help.js';
import { toast, showToast, confirmSheet, undoToast } from './ui-feedback.js';
import { showPasteTemplateModal } from './template-import.js';
import { groupExercises, roundSlots, leaveSuperset } from './supersets.js';
import { resolveVariant, isRotating } from './rotation.js';
import { enableReorderDrag } from './reorder-drag.js';
import { icon } from './icons.js';
import { mountReferencePhoto } from './ui-exercise-photo.js';
import { appNow, DAY_START_HOUR } from './appday.js';
import { cardioBlockHTML, wireCardioBlock } from './cardio.js';
import { renderMorningCard } from './ui-morning.js';
import { renderMessagesCard } from './ui-messages.js';
export { groupExercises, roundSlots, leaveSuperset };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function localDateStr(d = appNow()) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// Parse a cardio duration typed as whole minutes ("47") or mm:ss ("47:23") into
// minutes (float). Returns null if blank/unparseable. Shared by the run + walk forms.
export function parseDuration(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  if (s.includes(':')) {
    const [m, sec] = s.split(':').map(Number);
    if (Number.isNaN(m) || Number.isNaN(sec)) return null;
    return m + sec / 60;
  }
  const min = parseFloat(s);
  return Number.isNaN(min) ? null : min;
}

// Run pace (min/mile) = duration ÷ distance, rounded to 2 dp. Null if either is
// missing/zero. Shared by the Log run form and the History run-stats editor.
export function computeRunPace(distanceMiles, durationMinutes) {
  if (!distanceMiles || !durationMinutes) return null;
  return parseFloat((durationMinutes / distanceMiles).toFixed(2));
}

// Walk distance: an explicit override (treadmill readout) wins; otherwise compute
// from duration × speed. Blank/whitespace override → auto-calc. Shared by the Log
// walk form and the History walk-stats editor.
export function computeWalkDistance(durationMinutes, speedMph, overrideStr) {
  if (overrideStr != null && String(overrideStr).trim() !== '') {
    const v = parseFloat(overrideStr);
    return Number.isFinite(v) ? v : null;
  }
  if (!durationMinutes || !speedMph) return null;
  return parseFloat((durationMinutes / 60 * speedMph).toFixed(2));
}

// Decimal minutes → "m:ss" (used to prefill/display a run's duration). Rounds to
// whole seconds and carries 60s over into the minute so we never print ":60".
export function formatMinSec(durationMinutes) {
  const totalSec = Math.round((durationMinutes || 0) * 60);
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;
}

// "HH:MM" (24h, from an <input type="time">) → "h:mm AM/PM" for display. Returns
// '' for missing or malformed input. Used to show a run's start time.
export function formatClock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m) return '';
  const h = Number(m[1]);
  if (h > 23 || Number(m[2]) > 59) return '';
  const ampm = h < 12 ? 'AM' : 'PM';
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${ampm}`;
}

// Blank set(s) to append when adding a set to a logged exercise. If the exercise
// is unilateral (any existing set carries a side) we add an L/R pair, mirroring
// how the Log tab expands per-side work; otherwise a single set. Values start
// empty; the edit row picks weight×reps vs seconds from the exercise's own sets.
export function blankSetsFor(existingSets) {
  const uni = (existingSets || []).some(s => s.side);
  const mk = side => ({ setNumber: 0, weight: null, reps: null, seconds: null, side, isDropSet: false, parentSetIndex: null });
  return uni ? [mk('L'), mk('R')] : [mk(null)];
}

// Values to pre-fill a newly ADDED set with (so you don't retype): copy the most
// recent set in THIS session's exercise that has data; if nothing's entered yet,
// fall back to the last set from the previous time this exercise was performed.
// Returns nulls only when there's genuinely no source anywhere. Weight/reps for
// normal lifts, seconds for timed holds. Drop sets don't use this (you drop the load).
// Which side each one-sided exercise starts on this session. Alternates down the
// workout (1st one-sided exercise L, 2nd R, 3rd L...) so fatigue isn't always paid by
// the same side, AND flips the whole pattern every session of the template so a given
// exercise isn't stuck on one side forever (a fixed exercise order would otherwise
// always start e.g. Bulgarians on the left). Bilateral exercises get null and don't
// advance the count. isUni: boolean per exercise, in workout order. priorSessions: how
// many sessions of this template were logged before this one.
export function alternateStartSides(isUni, priorSessions = 0) {
  let k = (priorSessions || 0) % 2;
  return isUni.map(u => {
    if (!u) return null;
    const side = k % 2 === 0 ? 'L' : 'R';
    k++;
    return side;
  });
}

// The set from last session that corresponds to sets[sIdx]. For one-sided work this
// matches by SIDE (this session's 2nd R set <-> last session's 2nd R set) instead of by
// row number, because the start side alternates between sessions: row 0 can be L one
// week and R the next, and matching by row would prefill left numbers onto the right.
// Falls back to the same row when sides are unknown (old data, bilateral exercises).
export function matchPrevSet(prevSets, sets, sIdx) {
  if (!prevSets || !prevSets.length) return undefined;
  const cur = sets && sets[sIdx];
  const side = cur && cur.side;
  if (side === 'L' || side === 'R') {
    const drop = !!cur.isDropSet;
    let nth = 0;
    for (let i = 0; i < sIdx; i++) if (sets[i].side === side && !!sets[i].isDropSet === drop) nth++;
    let seen = 0;
    for (const p of prevSets) {
      if (p && p.side === side && !!p.isDropSet === drop) { if (seen === nth) return p; seen++; }
    }
    // Last session was sided but has no counterpart (e.g. you added a set) - no guess.
    if (prevSets.some(p => p && (p.side === 'L' || p.side === 'R'))) return undefined;
  }
  return prevSets[sIdx];
}

export function prefillForNewSet(sets, exDef, prev) {
  const timed = !!(exDef && exDef.isTimed);
  const has = s => s && (timed ? s.seconds != null : (s.weight != null || s.reps != null));
  const pick = s => timed ? { seconds: s.seconds ?? null } : { weight: s.weight ?? null, reps: s.reps ?? null };
  for (let i = (sets ? sets.length : 0) - 1; i >= 0; i--) { if (!sets[i].isDropSet && has(sets[i])) return pick(sets[i]); }
  const p = (prev && prev.sets) || [];
  for (let i = p.length - 1; i >= 0; i--) { if (!p[i].isDropSet && has(p[i])) return pick(p[i]); }
  return timed ? { seconds: null } : { weight: null, reps: null };
}

// Build the Log-home "This Week" bars + activity streak from logged data.
// Strength days scale by volume; cardio-only days show a short bar. Streak
// counts consecutive days of any activity ending today (or yesterday if today
// hasn't been trained yet).
export function computeHomeStats(sessions, runs, walks) {
  const map = {}; // dateStr -> { vol, strength }
  const bump = (dateStr, vol, strength) => {
    if (!dateStr) return;
    const m = map[dateStr] || (map[dateStr] = { vol: 0, strength: false });
    m.vol += vol;
    if (strength) m.strength = true;
  };
  for (const s of sessions) {
    const vol = (s.exercises || []).reduce((a, ex) =>
      a + ex.sets.reduce((b, st) => b + (st.weight || 0) * (st.reps || 0), 0), 0);
    bump(s.date, vol, true);
  }
  for (const r of runs) bump(r.date, 0, false);
  for (const w of walks) bump(w.date, 0, false);

  const today = appNow();
  const dow = today.getDay();               // 0 = Sun
  const fromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - fromMon);
  const dayLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const week = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const m = map[localDateStr(d)];
    // dom = day of month, so a bar reads "W 24" and you can tell which calendar day
    // (and which week) a past workout actually landed on.
    week.push({
      day: dayLabels[i], dom: d.getDate(), isToday: localDateStr(d) === localDateStr(today),
      vol: m ? m.vol : 0, active: !!m, strength: m ? m.strength : false,
    });
  }
  const maxVol = Math.max(1, ...week.map(w => w.vol));
  const bars = week.map(w => {
    let h = 0;
    if (w.vol > 0) h = Math.max(24, Math.round((w.vol / maxVol) * 100));
    else if (w.active) h = 22;
    return { day: w.day, dom: w.dom, isToday: w.isToday, h, hot: w.strength };
  });
  const weekCount = week.filter(w => w.active).length;

  let streak = 0;
  const cur = new Date(today);
  if (!map[localDateStr(cur)]) cur.setDate(cur.getDate() - 1); // today not trained yet is OK
  while (map[localDateStr(cur)]) { streak++; cur.setDate(cur.getDate() - 1); }

  return { bars, weekCount, streak };
}

export let activeSession = null;
let _persistBound = false;

// Live-PR celebration state. _prBest = each exercise's best estimated 1RM from
// PAST (saved) sessions, refreshed on render; _prCelebrated = the highest e1RM
// already celebrated this session, so we fire once per new high, not every set.
let _prBest = {};
let _prCelebrated = {};

// id→exercise-definition cache, refreshed each active-session render. Lets set rows
// resolve a cross-exercise drop's (altExerciseId) name/flags synchronously.
let _exDefById = {};

// Test-only: reset module-level session state between test cases.
export function _resetSessionForTest() { activeSession = null; }

// Autosave the in-progress session to localStorage so a reload / PWA-close /
// tab-switch resumes it instead of losing the workout. (It's per-device — each
// phone has its own storage; there's no server sync.)
function persistActiveSession() {
  try {
    if (activeSession) localStorage.setItem('activeSession', JSON.stringify(activeSession));
    else localStorage.removeItem('activeSession');
  } catch (e) {}
}
function loadPersistedSession() {
  try { const raw = localStorage.getItem('activeSession'); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function clearPersistedSession() {
  try { localStorage.removeItem('activeSession'); } catch (e) {}
}

let _pendingCoachNote = null;
export function setPendingCoachNote(note, bodyPart) {
  _pendingCoachNote = { note, bodyPart };
}

// Start a coach-built (or any) template: switch to the Log tab and open its
// pre-workout checklist, exactly as tapping the template card would.
export async function startPrescribedWorkout(template) {
  await switchTab('log');
  const el = document.getElementById('tab-content');
  if (el) showPreChecklist(el, template);
}

function toTimeInput(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// A time-of-day input is ALWAYS read on the session's own date (the day the workout
// started), never "today" — sessions are often finished/logged later, sometimes the
// next day. dateStr is 'YYYY-MM-DD'; omitted → today.
function fromTimeInput(timeStr, dateStr) {
  const [h, m] = timeStr.split(':').map(Number);
  let d = new Date();
  // On a dated session, a time before 4 am is the early morning after that day (the
  // app day runs 4 am to 4 am), so 12:30 am on Monday's workout is Tuesday 12:30 am.
  if (dateStr) { const [y, mo, day] = dateStr.split('-').map(Number); d = new Date(y, mo - 1, day + (h < DAY_START_HOUR ? 1 : 0)); }
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

// Start/end timestamps for a finished session, both anchored to the session's start
// date. An end time earlier than the start means the workout ran past midnight, so
// the end rolls to the next day — the session's date stays the start day.
export function sessionTimes(dateStr, startStr, endStr, fallbackStart, now = Date.now()) {
  const startedAt = startStr ? fromTimeInput(startStr, dateStr) : fallbackStart;
  let finishedAt = endStr ? fromTimeInput(endStr, dateStr) : now;
  if (endStr && startedAt && finishedAt < startedAt) finishedAt += 24 * 60 * 60 * 1000;
  return { startedAt, finishedAt };
}

// Mid-workout "peek" at the Log home: the workout stays active and saved, the home
// (daily goals, PT checklist, what is done today) shows, and the Resume bar goes back.
let _peekHome = false;
export function isPeekingHome() { return _peekHome && activeSession !== null; }
export function resumeWorkout() { _peekHome = false; }

// Exercises in the active session with at least one completed set, for the home's
// "In progress" card.
export function completedInSession(session, defsById = {}) {
  if (!session || !Array.isArray(session.exercises)) return [];
  return session.exercises
    .filter(ex => (ex.sets || []).some(st => st.done))
    .map(ex => {
      const done = (ex.sets || []).filter(st => st.done).length;
      return { name: ex.exerciseName || defsById[ex.exerciseId]?.name || 'Exercise', done, total: (ex.sets || []).length };
    });
}

export async function renderLogTab(el) {
  if (activeSession === null) {
    const saved = loadPersistedSession();
    if (saved) activeSession = saved; // resume an in-progress workout after a reload / tab switch
  }
  if (activeSession === null) _peekHome = false;
  if (activeSession !== null && !_peekHome) {
    renderActiveSession(el);
    return;
  }
  if (activeSession === null) releaseWakeLock(); // no active workout on the Log home → let the screen sleep
  const [templates, recent, runs, walks, todayReadiness, painLog] = await Promise.all([
    getTemplates(), getAllSessions(200), getRunLogs(60), getWalkLogs(60), getReadiness(localDateStr()), getPainLog()
  ]);
  // An example someone has logged is in use, so it sits with their own workouts.
  const examples = templates.filter(t => t.example && !recent.some(s => s.templateId === t.id));
  const own = templates.filter(t => !examples.includes(t));
  // Pitching days are the priority right now (Marco, 2026-12-18): list them first.
  const isPitch = t => /\(Pitching\)/.test(t.name || "") ? 1 : 0;
  templates.sort((a, b) => isPitch(b) - isPitch(a));
  const status = todayStatus({
    readiness: todayReadiness ? readinessScore(todayReadiness) : null,
    acwr: computeACWR(recent, runs, walks),
    painLog,
  });
  const todayChip = `<div class="today-chip today-${status.level}"><span class="today-dot"></span><span class="today-label">${status.label}</span>${status.reason ? `<span class="today-reason">${status.reason}</span>` : ''}</div>`;
  const lastArms = recent.find(s => s.bodyPartGroup === 'arms');
  const lastLegs = recent.find(s => s.bodyPartGroup === 'legs');
  const lastLine = (lastArms || lastLegs) ? `
    <p class="section-title" style="margin-bottom:6px;margin-top:24px">Last performed</p>
    <div class="last-workout-row">
      ${lastArms ? `<span class="last-chip"><span class="last-chip-label">Arms</span>${esc(lastArms.templateName)} · ${shortDate(lastArms.date)}</span>` : ''}
      ${lastLegs ? `<span class="last-chip"><span class="last-chip-label">Legs</span>${esc(lastLegs.templateName)} · ${shortDate(lastLegs.date)}</span>` : ''}
    </div>` : '';

  const doneNow = isPeekingHome() ? completedInSession(activeSession) : [];
  const inProgressCard = isPeekingHome()
    ? `<div class="card inprog-card" id="inprog-card">
        <p class="section-title" style="margin:0 0 6px">In progress: ${esc(activeSession.templateName || 'Workout')}</p>
        ${doneNow.length
          ? `<ul class="inprog-list">${doneNow.map(d => `<li>${esc(d.name)} <span class="inprog-sets">${d.done}/${d.total} sets</span></li>`).join('')}</ul>`
          : '<p class="inprog-empty">No sets checked off yet.</p>'}
       </div>`
    : '';
  const coachBanner = _pendingCoachNote
    ? `<div class="coach-pending-banner" id="coach-pending-banner">
        <span>Coach note ready for <strong>${esc(_pendingCoachNote.bodyPart)}</strong> — tap a template to start</span>
        <button class="coach-banner-dismiss" id="dismiss-coach-banner" aria-label="Dismiss">${icon('closeX', 18)}</button>
       </div>`
    : '';

  const { bars, weekCount, streak } = computeHomeStats(recent, runs, walks);
  const streakPill = streak > 0
    ? `<div class="log-streak">${icon('flame', 15)}&nbsp;<b>${streak}</b>-day streak</div>` : '';
  const barsHtml = bars.map(b =>
    `<div class="week-bar${b.hot ? ' hot' : ''}${b.isToday ? ' is-today' : ''}">${b.h > 0 ? `<span class="fill" style="height:${b.h}%"></span>` : ''}<span class="day">${b.day}<span class="day-num">${b.dom}</span></span></div>`
  ).join('');
  const now = appNow();
  const kicker = `${now.toLocaleDateString('en-US', { weekday: 'long' })} · ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  const runIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="4" r="1.7"/><path d="M12 21l1.5-5-3-2.5 1-5 3.5 3 3 .5"/><path d="M5 14l3-.5 1.5 2.5"/></svg>`;
  const walkIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="1.7"/><path d="M9 21l2-6 3 2v4"/><path d="M11 15l-1-5 4 1 2 3"/></svg>`;
  const readinessCard = todayReadiness
    ? `<div class="card readiness-card">
         <div class="rd-info"><span class="rd-label">Readiness ${infoBtnHTML('readiness')}</span><span class="rd-sub">logged today</span></div>
         <div class="rd-right"><span class="rd-score">${readinessScore(todayReadiness)}</span><button class="btn btn-ghost rd-btn" id="readiness-btn">Update</button></div>
       </div>`
    : `<div class="card readiness-card">
         <div class="rd-info"><span class="rd-label">Morning check-in ${infoBtnHTML('readiness')}</span><span class="rd-sub">30s — sharpens your coach</span></div>
         <button class="btn btn-secondary rd-btn" id="readiness-btn">Check in</button>
       </div>`;

  el.innerHTML = `
    <div class="screen">
      <div class="log-home-header">
        <button class="help-fab" id="help-btn" aria-label="Help and FAQ">?</button>
        <div class="log-kicker">${kicker}</div>
        <h1 class="log-hero">Let's<br><span class="hero-accent">move.</span></h1>
        ${streakPill}
        ${inProgressCard}
        ${coachBanner}
      </div>
      <div class="card week-card">
        <div class="week-hd"><b>This Week</b><span>${weekCount} active ${weekCount === 1 ? 'day' : 'days'}</span></div>
        <div class="week-bars-wrap"><div class="week-bars">${barsHtml}</div></div>
      </div>
      ${todayChip}
      ${readinessCard}
      <div id="morning-card"></div>
      <div id="messages-card"></div>
      <div id="daily-goals"></div>
      <div class="log-cardio-row">
        <button class="btn log-cardio-btn cardio-run" id="start-run-btn">${runIcon} Log a Run</button>
        <button class="btn log-cardio-btn cardio-walk" id="start-walk-btn">${walkIcon} Log a Walk</button>
      </div>
      ${lastLine}
      <div class="template-section">
        <p class="section-title">Workouts</p>
        ${own.length === 0 ? `<p class="tpl-empty">None of your own yet. Add one from your notes, build one, or try an example below.</p>` : ''}
        <div class="template-list" id="template-list"></div>
        <button class="btn btn-ghost btn-full" id="add-notes-btn" style="margin-top:10px">${icon('copy', 15)} Add from my notes</button>
        <button class="btn btn-ghost btn-full" id="new-template-btn" style="margin-top:8px">+ New Template</button>
        ${examples.length ? `<details class="settings-collapsible" id="examples"${own.length ? '' : ' open'}>
          <summary class="section-title" style="margin-top:18px">Marco’s workouts (examples) <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
          <p class="settings-hint">Use one as it is, or tap its gear to change it and make it yours. The gear also deletes it.</p>
          <div class="template-list" id="example-list"></div>
          <button class="btn btn-ghost btn-full" id="remove-examples-btn" style="margin-top:8px;color:var(--danger)">${icon('trash', 15)} Remove these examples</button>
        </details>` : ''}
      </div>
    </div>
  `;
  renderMessagesCard(el.querySelector('#messages-card')).catch(() => {});
  // Marco's own routine: only on a device that has his Daily PT list.
  if ((await getGoals()).some(g => g.id === 'goal-daily-pt')) {
    renderMorningCard(el.querySelector('#morning-card'), el, { onDone: tickChecklistsFromSession, onExit: () => renderLogTab(el) });
  }
  for (const tpl of templates) {
    const list = el.querySelector(examples.includes(tpl) ? '#example-list' : '#template-list');
    const tplSessions = recent.filter(s => s.templateId === tpl.id && s.finishedAt && s.startedAt && (s.finishedAt - s.startedAt) > 60000);
    let durationTag = '';
    if (tplSessions.length >= 2) {
      const avgMs = tplSessions.slice(0, 3).reduce((sum, s) => sum + (s.finishedAt - s.startedAt), 0) / Math.min(tplSessions.length, 3);
      durationTag = `<span class="tpl-duration">~${Math.round(avgMs / 60000)}m</span>`;
    }
    const card = document.createElement('div');
    card.className = 'template-card';
    card.innerHTML = `<span class="template-name">${esc(tpl.name)}</span><span class="tpl-card-right">${durationTag}<span class="template-tag tag-${esc(tpl.bodyPartGroup)}">${esc(tpl.bodyPartGroup)}</span><button class="tpl-gear-btn" title="Edit template">${icon('settingsGear', 16)}</button></span>`;
    card.addEventListener('click', e => {
      if (!e.target.closest('.tpl-gear-btn')) {
        if (isPeekingHome()) { toast('A workout is in progress. Tap Resume workout first.', { type: 'error' }); return; }
        const note = _pendingCoachNote?.note || '';
        _pendingCoachNote = null;
        showPreChecklist(el, tpl, note);
      }
    });
    card.querySelector('.tpl-gear-btn').addEventListener('click', e => {
      e.stopPropagation();
      import('./ui-settings.js').then(m => m.showTemplateEditor(el, tpl, () => renderLogTab(el)));
    });
    list.appendChild(card);
  }
  el.querySelector('#dismiss-coach-banner')?.addEventListener('click', () => {
    _pendingCoachNote = null;
    el.querySelector('#coach-pending-banner')?.remove();
  });
  el.querySelector('#add-notes-btn').addEventListener('click', () => showPasteTemplateModal(async r => {
    await renderLogTab(el);
    showToast(r.count > 1 ? `${r.count} workouts added` : 'Workout added');
  }));
  el.querySelector('#remove-examples-btn')?.addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Remove the examples?', body: 'Your own workouts and your history stay.', confirmLabel: 'Remove', danger: true }))) return;
    for (const t of examples) await deleteTemplate(t.id);
    await renderLogTab(el);
  });
  el.querySelector('#new-template-btn').addEventListener('click', () => {
    import('./ui-settings.js').then(m => m.showTemplateEditor(el, null, () => renderLogTab(el)));
  });
  el.querySelector('#start-run-btn').addEventListener('click', () => showRunForm(el));
  el.querySelector('#start-walk-btn').addEventListener('click', () => showWalkForm(el));
  el.querySelector('#readiness-btn')?.addEventListener('click', () => showReadinessCheckin(el));
  el.querySelector('#help-btn')?.addEventListener('click', () => showHelpCenter());
  renderGoalsSection(el.querySelector('#daily-goals'), el);
  wireInfo(el);
}

// ── Daily goals ───────────────────────────────────────────────────────────────
function refreshGoals(el) {
  const c = el.querySelector('#daily-goals');
  if (c) renderGoalsSection(c, el);
}

const isChecklist = g => Array.isArray(g.items) && g.items.length > 0;
const goalTarget = g => (isChecklist(g) ? checklistTarget(g) : (g.target || 1));
// Open/closed state of each checklist goal for this visit (default: open until done).
const checklistOpen = new Map();

const PRI_LABEL = { daily: 'every day', often: 'most days', sometimes: 'when you can' };
function checklistRowHTML(g, log, checks, today) {
  const target = checklistTarget(g);
  const ticked = new Set(((checks[g.id] || {})[today] || []).filter(id => g.items.some(it => it.id === id)));
  const st = checklistStatus(g, [...ticked]);
  const done = st.done;
  const streak = goalStreak(log[g.id] || {}, target);
  const open = checklistOpen.has(g.id) ? checklistOpen.get(g.id) : !done;
  const hist = checklistHistory(log[g.id] || {}, target, { days: 30, since: g.createdAt || null });
  const counted = hist.full + hist.partial + hist.missed;
  const histLine = counted > 0 ? `<p class="goal-cl-hist">Last 30 days: done <b>${hist.full}</b> of ${counted} days</p>` : '';
  const ruled = g.doneMin != null;
  const reqGroups = g.requiredGroups || [];
  const sub = done ? (ruled ? 'done today' : `${st.ticked}/${target} · done today`)
    : ruled ? `${st.reqTotal ? `${esc(reqGroups.join(', '))} ${st.reqDone}/${st.reqTotal} · ` : ''}${st.reqTotal ? 'others' : 'done'} ${Math.min(st.optDone, st.optNeed)}/${st.optNeed}`
    : `${st.ticked}/${target}`;
  const due = dueItems(g, checks[g.id] || {}, today, g.prioritySince || null).filter(d => !ticked.has(d.id));
  const dueLine = due.length
    ? `<p class="goal-cl-due">Due: ${due.slice(0, 4).map(d => `<span class="pri-${d.priority}">${esc(d.title)}</span> (${d.never ? 'not yet' : `${d.days} days`})`).join(', ')}</p>` : '';
  const hasPri = g.items.some(it => it.priority);
  const legend = hasPri ? `<p class="goal-cl-legend">Brightest first: <span class="pri-dot pri-daily"></span>every day <span class="pri-dot pri-often"></span>most days <span class="pri-dot pri-sometimes"></span>when you can</p>` : '';
  let group = null;
  const items = g.items.map(it => {
    let head = '';
    if ((it.group || '') !== (group ?? '')) {
      group = it.group || '';
      if (group) head = `<p class="goal-cl-group">${esc(group)}${reqGroups.includes(group) ? ' <span class="goal-cl-req">every item, every day</span>' : ''}</p>`;
    }
    const on = ticked.has(it.id);
    // Whitelisted: goal data can come from a restored backup.
    const p = Object.hasOwn(PRI_LABEL, it.priority) ? it.priority : null;
    const pri = p ? ` pri-${p}` : '';
    return `${head}<button class="goal-cl-item${on ? ' on' : ''}${pri}" role="checkbox" aria-checked="${on}" data-goal="${esc(g.id)}" data-item="${esc(it.id)}"${p ? ` title="${PRI_LABEL[p]}"` : ''}>
      <span class="goal-cl-box">${on ? icon('check', 14) : ''}</span>
      <span class="goal-cl-text"><span class="goal-cl-name">${p ? `<span class="pri-dot pri-${p}"></span>` : ''}${esc(it.title)}</span>${it.detail ? `<span class="goal-cl-detail">${esc(it.detail)}</span>` : ''}</span>
    </button>`;
  }).join('');
  return `<div class="goal-row goal-checklist${done ? ' goal-done' : ''}">
    <button class="goal-cl-head" data-id="${esc(g.id)}" aria-expanded="${open}">
      <span class="goal-main"><span class="goal-title">${esc(g.title)}${done ? ` ${icon('check', 14)}` : ''}</span><span class="goal-sub">${sub}${streak > 0 ? ` · ${icon('flame', 13)} ${streak}` : ''}</span></span>
      <span class="goal-cl-chev">${icon(open ? 'chevronUp' : 'chevronDown', 18)}</span>
    </button>
    ${!open && dueLine ? `<div class="goal-cl-body goal-cl-body-closed">${dueLine}</div>` : ''}
    ${open ? `<div class="goal-cl-body">${done && ruled ? `<p class="goal-cl-donemsg">PT done for today. Good job.</p>` : ''}${dueLine}${legend}${items}${histLine}<button class="goal-cl-edit" data-id="${esc(g.id)}">Edit list</button></div>` : ''}
  </div>`;
}

async function renderGoalsSection(container, el) {
  if (!container) return;
  const [goals, log, checks] = await Promise.all([getGoals(), getGoalLog(), getGoalChecks()]);
  const today = localDateStr();
  const rows = goals.map(g => {
    if (isChecklist(g)) return checklistRowHTML(g, log, checks, today);
    const target = g.target || 1;
    const count = (log[g.id] || {})[today] || 0;
    const done = count >= target;
    const streak = goalStreak(log[g.id] || {}, target);
    const sub = `${count}/${target}${g.unit ? ` ${esc(g.unit)}` : ''}${streak > 0 ? ` · ${icon('flame', 13)} ${streak}` : ''}`;
    const control = target > 1
      ? `<div class="goal-steps"><button class="goal-dec" data-id="${g.id}" aria-label="Decrease">−</button><button class="goal-inc" data-id="${g.id}" aria-label="Increase">+</button></div>`
      : `<button class="goal-toggle${done ? ' done' : ''}" data-id="${g.id}" aria-label="Toggle done">${done ? icon('check', 16) : ''}</button>`;
    return `<div class="goal-row${done ? ' goal-done' : ''}">
      <div class="goal-main" data-id="${g.id}"><span class="goal-title">${esc(g.title)}</span><span class="goal-sub">${sub}</span></div>
      ${control}
    </div>`;
  }).join('');
  container.innerHTML = `
    <div class="goals-head"><p class="section-title" style="margin:0">Daily Goals</p><button class="goals-add-btn" id="add-goal-btn">+ Goal</button></div>
    ${goals.length ? `<div class="goals-list">${rows}</div>` : `<p class="goals-empty">No goals yet — tap + Goal to set a daily target like "3× 1-min hangs" or "PT every day."</p>`}
  `;
  container.querySelector('#add-goal-btn').addEventListener('click', () => showGoalModal(el, null));
  container.querySelectorAll('div.goal-main').forEach(m => m.addEventListener('click', () => showGoalModal(el, m.dataset.id)));
  container.querySelectorAll('.goal-inc').forEach(b => b.addEventListener('click', () => bumpGoal(b.dataset.id, 1, el)));
  container.querySelectorAll('.goal-dec').forEach(b => b.addEventListener('click', () => bumpGoal(b.dataset.id, -1, el)));
  container.querySelectorAll('.goal-toggle').forEach(b => b.addEventListener('click', () => toggleGoal(b.dataset.id, el)));
  container.querySelectorAll('.goal-cl-head').forEach(b => b.addEventListener('click', () => {
    checklistOpen.set(b.dataset.id, b.getAttribute('aria-expanded') !== 'true');
    refreshGoals(el);
  }));
  container.querySelectorAll('.goal-cl-item').forEach(b => b.addEventListener('click', () => toggleChecklistItem(b.dataset.goal, b.dataset.item, el)));
  container.querySelectorAll('.goal-cl-edit').forEach(b => b.addEventListener('click', () => showGoalModal(el, b.dataset.id)));
}

async function toggleChecklistItem(goalId, itemId, el) {
  const [goals, checks] = await Promise.all([getGoals(), getGoalChecks()]);
  const g = goals.find(x => x.id === goalId);
  if (!g || !isChecklist(g)) return;
  const today = localDateStr();
  const valid = new Set(g.items.map(it => it.id));
  const cur = new Set(((checks[goalId] || {})[today] || []).filter(id => valid.has(id)));
  const on = !cur.has(itemId);
  if (on) cur.add(itemId); else cur.delete(itemId);
  // Keep the list open after the last tick so the "done" state is visible.
  checklistOpen.set(goalId, true);
  await setGoalChecked(goalId, today, [...cur], checklistCredit(g, [...cur]));
  for (const { goal, ids } of sameItemElsewhere(goals, goalId, itemId)) {
    const other = new Set((checks[goal.id] || {})[today] || []);
    ids.forEach(id => (on ? other.add(id) : other.delete(id)));
    await setGoalChecked(goal.id, today, [...other], checklistCredit(goal, [...other]));
  }
  refreshGoals(el);
}

async function bumpGoal(id, delta, el) {
  const log = await getGoalLog();
  const cur = (log[id] || {})[localDateStr()] || 0;
  await setGoalProgress(id, localDateStr(), Math.max(0, cur + delta));
  refreshGoals(el);
}

async function toggleGoal(id, el) {
  const [goals, log] = await Promise.all([getGoals(), getGoalLog()]);
  const g = goals.find(x => x.id === id);
  if (!g) return;
  const target = g.target || 1;
  const cur = (log[id] || {})[localDateStr()] || 0;
  await setGoalProgress(id, localDateStr(), cur >= target ? 0 : target);
  refreshGoals(el);
}

async function showGoalModal(el, goalId) {
  const goals = await getGoals();
  const existing = goalId ? goals.find(g => g.id === goalId) : null;
  const wasChecklist = !!existing && isChecklist(existing);
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
        <h2 class="modal-title" style="margin-bottom:0">${existing ? 'Edit' : 'New'} Goal</h2>
        <button class="modal-dismiss-btn" id="goal-dismiss" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <label class="form-label">Goal</label>
      <input class="input" id="goal-title" placeholder="e.g. Dead hangs" value="${esc(existing?.title || '')}">
      <div id="goal-count-fields" style="display:${wasChecklist ? 'none' : 'flex'};gap:10px">
        <div style="flex:1"><label class="form-label">Daily target</label><input type="number" class="input" id="goal-target" inputmode="numeric" min="1" value="${existing?.target || 1}"></div>
        <div style="flex:1"><label class="form-label">Unit <span class="form-hint">optional</span></label><input class="input" id="goal-unit" placeholder="hangs, min, sets" value="${esc(existing?.unit || '')}"></div>
      </div>
      <label class="form-label" style="margin-top:10px">Checklist <span class="form-hint">optional</span></label>
      <textarea class="input goal-items-input" id="goal-items" rows="${wasChecklist ? 10 : 3}" placeholder="One item per line, e.g.&#10;Radial nerve glides, 3×10">${esc(wasChecklist ? checklistText(existing.items) : '')}</textarea>
      <p class="settings-hint" style="margin-top:10px">${existing && existing.doneMin != null ? `This list is done when ${(existing.requiredGroups || []).length ? `every item under ${esc(existing.requiredGroups.join(', '))} and ` : ''}${Math.max(0, Math.floor(Number(existing.doneMin)) || 0)} other item${Number(existing.doneMin) === 1 ? ' is' : 's are'} ticked. Colors and workout links stay on items whose name you keep.` : 'With a checklist, the day counts as done when every item is ticked.'} Put details after a comma, and end a line with a colon to start a group. Without one, target 1 is a simple daily habit and higher targets show a counter.</p>
      <button class="btn btn-primary btn-full" id="goal-save" style="margin-top:14px">${existing ? 'Save' : 'Add Goal'}</button>
      ${existing ? `<button class="btn btn-ghost btn-full" id="goal-delete" style="margin-top:8px;color:var(--danger)">${icon('trash', 16)} Delete Goal</button>` : ''}
    </div>
  `;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  const itemsInput = overlay.querySelector('#goal-items');
  itemsInput.addEventListener('input', () => {
    overlay.querySelector('#goal-count-fields').style.display = itemsInput.value.trim() ? 'none' : 'flex';
  });
  overlay.querySelector('#goal-dismiss').addEventListener('click', close);
  overlay.querySelector('#goal-save').addEventListener('click', async () => {
    const title = overlay.querySelector('#goal-title').value.trim();
    if (!title) { toast('Give the goal a name.', { type: 'error' }); return; }
    const items = parseChecklist(itemsInput.value, wasChecklist ? existing.items : []);
    const target = items.length ? checklistTarget({ ...(existing || {}), items }) : Math.max(1, Number(overlay.querySelector('#goal-target').value) || 1);
    const unit = items.length ? '' : overlay.querySelector('#goal-unit').value.trim();
    const list = await getGoals();
    const id = existing ? goalId : crypto.randomUUID();
    if (existing) {
      const g = list.find(x => x.id === goalId);
      Object.assign(g, { title, target, unit });
      if (items.length) g.items = items; else delete g.items;
    } else {
      list.push({ id, title, target, unit, ...(items.length ? { items, createdAt: localDateStr() } : {}) });
    }
    await saveGoals(list);
    if (wasChecklist && items.length) {
      // The list changed length: keep past full days full, then recount today from its ticks.
      const oldTarget = checklistTarget(existing);
      if (oldTarget !== target) {
        const log = await getGoalLog();
        log[id] = rescaleChecklistLog(log[id] || {}, oldTarget, target);
        await setSetting('goalLog', log);
      }
      const today = localDateStr();
      const kept = (((await getGoalChecks())[id] || {})[today] || []).filter(x => items.some(it => it.id === x));
      await setGoalChecked(id, today, kept, checklistCredit({ ...existing, items }, kept));
    }
    close();
    refreshGoals(el);
  });
  if (existing) overlay.querySelector('#goal-delete').addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Delete goal?', body: `Delete "${existing.title}"?`, confirmLabel: 'Delete', danger: true }))) return;
    await saveGoals((await getGoals()).filter(g => g.id !== goalId));
    close();
    refreshGoals(el);
  });
}

const RD_METRICS = [
  { key: 'sleep', label: 'Sleep quality', lo: 'Poor', hi: 'Great' },
  { key: 'energy', label: 'Energy', lo: 'Drained', hi: 'Fresh' },
  { key: 'soreness', label: 'Soreness', lo: 'None', hi: 'Very sore' },
  { key: 'mood', label: 'Mood', lo: 'Low', hi: 'High' },
];

// Extra Garmin sleep numbers, typed from Garmin Connect when he has them (no API for a
// personal account). Most mornings these stay empty; the coach is told that.
export const RD_GARMIN = [
  { key: 'restingHr', label: 'Resting HR (bpm)', step: '1', ph: '—' },
  { key: 'sleepHr', label: 'Avg overnight HR (bpm)', step: '1', ph: '—' },
  { key: 'respiration', label: 'Avg respiration (brpm)', step: '0.1', ph: '—' },
  { key: 'skinTemp', label: 'Skin temp change (°F)', step: '0.1', ph: '+0.0' },
  { key: 'spo2', label: 'Avg SpO2 (%)', step: '1', ph: '—' },
];

async function showReadinessCheckin(el) {
  const existing = await getReadiness(localDateStr());
  const answers = { sleep: 3, energy: 3, soreness: 2, mood: 3, ...(existing || {}) };
  const slept = hoursToSleep(existing?.sleepHours);
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <h2 class="modal-title" style="margin-bottom:0">Morning Check-In</h2>
        <button class="modal-dismiss-btn" id="rd-dismiss" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <p class="settings-hint" style="margin-bottom:14px">How ready do you feel? This feeds your coach's pre-workout advice.</p>
      <div id="rd-rows"></div>
      <div class="rd-recovery">
        <p class="settings-hint" style="margin:16px 0 8px">Optional — read off your watch this morning:</p>
        <div class="rd-num-row"><label for="rd-sleep-h">Sleep</label><span class="rd-hm"><input type="number" inputmode="numeric" step="1" min="0" max="24" class="input" id="rd-sleep-h" value="${slept ? slept.h : ''}" placeholder="8" aria-label="Sleep hours"><span>h</span><input type="number" inputmode="numeric" step="1" min="0" max="59" class="input" id="rd-sleep-m" value="${slept ? slept.m : ''}" placeholder="0" aria-label="Sleep minutes"><span>min</span></span></div>
        <div class="rd-num-row"><label for="rd-hrv">HRV (ms)</label><input type="number" inputmode="numeric" step="1" min="0" class="input rd-num" id="rd-hrv" value="${esc(existing?.hrv ?? '')}" placeholder="—"></div>
        <div class="rd-num-row"><label for="rd-bb">Body Battery</label><input type="number" inputmode="numeric" step="1" min="0" max="100" class="input rd-num" id="rd-bb" value="${esc(existing?.bodyBattery ?? '')}" placeholder="0–100"></div>
        <details class="rd-more"${RD_GARMIN.some(f => existing?.[f.key] != null) ? ' open' : ''}>
          <summary class="settings-hint">More from Garmin sleep (optional)</summary>
          ${RD_GARMIN.map(f => `<div class="rd-num-row"><label for="rd-${f.key}">${f.label}</label><input type="number" inputmode="decimal" step="${f.step}" class="input rd-num" id="rd-${f.key}" value="${esc(existing?.[f.key] ?? '')}" placeholder="${f.ph}"></div>`).join('')}
        </details>
      </div>
      <button class="btn btn-primary btn-full" id="rd-save" style="margin-top:16px">Save Check-In</button>
    </div>
  `;
  const rows = overlay.querySelector('#rd-rows');
  RD_METRICS.forEach(m => {
    const row = document.createElement('div');
    row.className = 'rd-row';
    row.innerHTML = `
      <div class="rd-row-head"><span class="rd-metric">${m.label}</span></div>
      <div class="rd-scale" data-key="${m.key}">
        ${[1, 2, 3, 4, 5].map(n => `<button class="rd-pill${answers[m.key] === n ? ' on' : ''}" data-val="${n}">${n}</button>`).join('')}
      </div>
      <div class="rd-ends"><span>${m.lo}</span><span>${m.hi}</span></div>`;
    row.querySelector('.rd-scale').addEventListener('click', e => {
      const btn = e.target.closest('.rd-pill');
      if (!btn) return;
      answers[m.key] = Number(btn.dataset.val);
      row.querySelectorAll('.rd-pill').forEach(p => p.classList.toggle('on', p === btn));
    });
    rows.appendChild(row);
  });
  overlay.querySelector('#rd-dismiss').addEventListener('click', () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; });
  overlay.querySelector('#rd-save').addEventListener('click', async () => {
    const numField = id => { const v = overlay.querySelector(id).value.trim(); const n = Number(v); return v === '' || Number.isNaN(n) ? undefined : n; };
    const entry = { sleep: answers.sleep, energy: answers.energy, soreness: answers.soreness, mood: answers.mood };
    const sh = sleepToHours(overlay.querySelector('#rd-sleep-h').value, overlay.querySelector('#rd-sleep-m').value);
    if (Number.isNaN(sh)) { showToast('Check your sleep: hours up to 24, minutes up to 59'); return; }
    if (sh != null) entry.sleepHours = sh;
    const hrv = numField('#rd-hrv'); if (hrv != null) entry.hrv = hrv;
    const bb = numField('#rd-bb'); if (bb != null) entry.bodyBattery = bb;
    for (const f of RD_GARMIN) { const v = numField(`#rd-${f.key}`); if (v != null) entry[f.key] = v; }
    await saveReadiness(localDateStr(), entry);
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    showToast(`Readiness ${readinessScore(answers)}/100 logged`);
    renderLogTab(el);
  });
}

// Change the workout and re-render it without jumping back to the top. The rebuild
// wipes the page and refills it after async DB reads, so the scroller (#tab-content)
// collapses and its scroll position clamps to 0. Anchor on the card at anchorIdx
// instead of a raw pixel offset: remember where it sat on screen, and afterwards put
// whatever card now occupies that slot (the next exercise after a remove, the restored
// one after an undo) back in the same spot.
// The "Screen stays on" chip only claims what's true. iOS can refuse or drop the lock
// (no tap behind the request, app backgrounded, Low Power Mode); until a tap gets it
// back, say so instead of promising the screen will stay on.
function screenChipInner(held) {
  return held ? `${icon('sun', 14)} Screen stays on` : `${icon('warning', 14)} Screen may sleep — tap anywhere to keep it on`;
}
if (typeof document !== 'undefined') {
  document.addEventListener('wakelockchange', e => {
    const chip = document.getElementById('screen-on-chip');
    if (!chip) return;
    chip.innerHTML = screenChipInner(e.detail?.held);
    chip.classList.toggle('off', !e.detail?.held);
  });
}

async function mutateKeepingScroll(el, anchorIdx, mutate) {
  const screenTop = node => node.getBoundingClientRect().top - el.getBoundingClientRect().top;
  const cardAt = () => {
    const cards = [...el.querySelectorAll('[data-ex-idx]')];
    return cards.find(c => Number(c.dataset.exIdx) >= anchorIdx) || cards[cards.length - 1] || null;
  };
  const before = cardAt();
  const offset = before ? screenTop(before) : null;
  const top = el.scrollTop;
  mutate();
  await renderActiveSession(el);
  const after = cardAt();
  if (after && offset !== null) el.scrollTop += screenTop(after) - offset;
  else el.scrollTop = top;
}

async function renderActiveSession(el) {
  clearRest();
  acquireWakeLock(); // keep the screen awake for the duration of the workout
  el.innerHTML = `
    <div class="screen session-screen">
      <div class="session-header">
        <span class="session-name">${esc(activeSession.templateName)}</span>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" id="peek-home-btn" style="min-height:36px;font-size:14px" title="See today’s log and PT without ending the workout">Log</button>
          <button class="btn btn-ghost" id="discard-btn" style="min-height:36px;font-size:14px;color:var(--danger);border-color:var(--danger)">Discard</button>
          <button class="btn btn-ghost session-finish-btn" id="finish-btn" style="min-height:36px;font-size:14px">Finish</button>
        </div>
      </div>
      ${(wakeLockEnabled() && wakeLockSupported()) ? `<div class="screen-on-chip${wakeLockHeld() ? "" : " off"}" id="screen-on-chip">${screenChipInner(wakeLockHeld())}</div>` : ''}
      <div class="session-time-row">
        <span class="session-time-label">Date</span>
        <input type="date" class="session-time-input" id="session-date" value="${activeSession.date}">
      </div>
      <div class="session-time-row">
        <span class="session-time-label">Started</span>
        <input type="time" class="session-time-input" id="session-start-time" value="${toTimeInput(activeSession.startedAt)}">
      </div>
      ${activeSession.sorenessNote ? `<div class="soreness-banner">${icon('warning', 15)} ${esc(activeSession.sorenessNote)}</div>` : ''}
      <div id="exercise-cards"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn btn-ghost" id="add-exercise-btn" style="flex:1">+ Add Exercise</button>
        ${activeSession.exercises.length > 1 ? `<button class="btn btn-ghost" id="reorder-session-btn" style="flex:1">${icon('reorder', 16)} Reorder</button>` : ''}
      </div>
      <div id="session-cardio" style="margin-top:16px"></div>
      <div style="margin-top:16px">
        <p class="section-title" style="margin-bottom:6px">Session Notes</p>
        <textarea class="input" id="session-notes-during" rows="3" placeholder="Jot notes, observations, or anything to remember…" style="width:100%;box-sizing:border-box">${esc(activeSession.sessionNotes || '')}</textarea>
      </div>
      <div class="session-time-row" style="margin-top:12px">
        <span class="session-time-label">End Time</span>
        <input type="time" class="session-time-input" id="session-end-time" value="${activeSession._endTimeStr || ''}">
      </div>
      <div style="height:80px"></div>
    </div>
    <div id="rest-timer" class="rest-timer hidden"></div>
    <div class="sticky-finish-bar">
      <button class="btn btn-primary btn-full" id="sticky-finish-btn">Finish Workout</button>
    </div>
  `;
  // Iterate the session's own exercise list (the source of truth) — never the
  // original template, which drifts out of sync the moment an exercise is
  // deleted or added. Each card resolves its own definition by exerciseId.
  const cardsEl = el.querySelector('#exercise-cards');
  // Resolve each exercise's definition + prior session once, then render.
  // Refresh the id→def cache (used by cross-exercise drop rows + the drop picker).
  try { _exDefById = {}; for (const d of await getExercises()) _exDefById[d.id] = d; } catch (e) {}

  // Consecutive exercises sharing a supersetId render as one round-interleaved
  // superset block; everything else is a standalone card (unchanged).
  const meta = [];
  for (let i = 0; i < activeSession.exercises.length; i++) {
    const ex = activeSession.exercises[i];
    const exDef = (await getExercise(ex.exerciseId)) || stubDefFor(ex);
    const prev = await getLastSessionForExercise(ex.exerciseId);
    ex.exerciseName = exDef.name;
    prefillFromLastSession(ex, exDef, prev); // start from what you actually did last time
    // Best e1RM from past saved sessions — the bar a set must beat to be a PR.
    if (!exDef.isTimed && !exDef.isBodyweight) {
      let best = 0;
      for (const p of await getSessionsForExercise(ex.exerciseId, 100)) {
        const b = getBestE1RM(p.exercise.sets || []);
        if (b && b > best) best = b;
      }
      _prBest[ex.exerciseId] = best;
    }
    // For a rotating slot, resolve the display names of every variant for the switcher.
    let variants = null;
    if (isRotating(ex)) {
      variants = [];
      for (const vid of ex.variantIds) {
        try { const vd = await getExercise(vid); if (vd) variants.push({ id: vid, name: vd.name }); } catch (err) {}
      }
    }
    const swaps = await swapChoicesFor(ex, exDef);
    meta[i] = { exDef, prev, variants, swaps };
  }
  for (const g of groupExercises(activeSession.exercises)) {
    if (g.exIdxs.length < 2) {
      const i = g.exIdxs[0];
      cardsEl.appendChild(buildExerciseCard(i, meta[i].exDef, meta[i].prev, activeSession.exercises[i], el, meta[i].variants, meta[i].swaps));
    } else {
      cardsEl.appendChild(buildSupersetBlock(g, meta, el));
    }
  }
  el.querySelector('#finish-btn').addEventListener('click', () => showPostChecklist(el));
  renderSessionCardio(el);
  el.querySelector('#sticky-finish-btn').addEventListener('click', () => showPostChecklist(el));
  el.querySelector('#peek-home-btn')?.addEventListener('click', async () => {
    persistActiveSession();
    _peekHome = true;
    switchTab('log');
  });
  el.querySelector('#discard-btn').addEventListener('click', async () => {
    if (await confirmSheet({ title: 'Discard workout?', body: 'All logged data will be lost.', confirmLabel: 'Discard', danger: true })) {
      clearRest();
      activeSession = null;
      clearPersistedSession();
      renderLogTab(el);
    }
  });
  el.querySelector('#add-exercise-btn').addEventListener('click', () => showAddExerciseModal(el, cardsEl));
  el.querySelector('#reorder-session-btn')?.addEventListener('click', () => showSessionReorder(el));
  el.querySelector('#session-notes-during').addEventListener('input', e => {
    activeSession.sessionNotes = e.target.value;
  });
  el.querySelector('#session-date').addEventListener('change', e => {
    if (!e.target.value) return;
    const [y, mo, d] = e.target.value.split('-').map(Number);
    const old = new Date(activeSession.startedAt);
    activeSession.date = e.target.value;
    activeSession.startedAt = new Date(y, mo - 1, d, old.getHours(), old.getMinutes(), 0, 0).getTime();
    persistActiveSession();
  });
  el.querySelector('#session-start-time').addEventListener('change', e => {
    if (e.target.value) activeSession.startedAt = fromTimeInput(e.target.value, activeSession.date);
    persistActiveSession();
  });
  // Save on 'change' immediately — the delegated autosave below fires on input/click,
  // which can run BEFORE this handler, so without this the end time sat unsaved until
  // the next tap and was lost if the PWA was closed in between.
  el.querySelector('#session-end-time').addEventListener('change', e => {
    activeSession._endTimeStr = e.target.value;
    persistActiveSession();
  });
  // One delegated autosave listener on the persistent tab container (bound once)
  // captures every edit; renderActiveSession also persists structural changes.
  if (!_persistBound) {
    el.addEventListener('input', () => { if (activeSession) persistActiveSession(); });
    el.addEventListener('click', () => { if (activeSession) persistActiveSession(); });
    _persistBound = true;
  }
  persistActiveSession();
}

// Overwrite a session exercise's sets with the values from its most recent
// session (matched by set index), once. Runs only on first render (guarded by
// _prefilled) so it never clobbers edits after a delete/add re-render. Exercises
// with no history keep their template defaults.
function prefillFromLastSession(sessionEx, exDef, prev) {
  if (sessionEx._prefilled) return;
  sessionEx._prefilled = true;
  if (!prev) return;
  sessionEx.sets.forEach((set, si) => {
    const ps = matchPrevSet(prev.sets, sessionEx.sets, si);
    if (!ps) return;
    if (exDef.isTimed) {
      if (ps.seconds != null) set.seconds = ps.seconds;
    } else {
      if (ps.weight != null) set.weight = ps.weight;
      if (ps.reps != null) set.reps = ps.reps;
    }
  });
}

// Equipment swaps: the exercise this card started as (exObj.swapFrom once swapped) plus
// its library swapIds. Empty when the exercise has no swaps.
async function swapChoicesFor(exObj, exDef) {
  const baseId = exObj.swapFrom || exObj.exerciseId;
  const baseDef = exObj.swapFrom ? await getExercise(baseId).catch(() => null) : exDef;
  const ids = baseDef && Array.isArray(baseDef.swapIds) ? baseDef.swapIds : [];
  if (!ids.length) return [];
  const out = [{ id: baseId, name: baseDef.name }];
  for (const id of ids) {
    try { const d = await getExercise(id); if (d) out.push({ id, name: d.name }); } catch (err) {}
  }
  return out;
}

function swapRowHTML(swaps, currentId, extraClass = '') {
  if (!swaps || swaps.length < 2) return '';
  // Folded away until needed; open while a swap is in use so the way back shows.
  const open = swaps[0].id !== currentId ? ' open' : '';
  return `<details class="ex-swaps"${open}><summary class="ex-swaps-label">Equipment taken? Swap</summary><div class="ex-swaps-row" role="group" aria-label="Swap for">${swaps.map(v => `<button type="button" class="ex-swap-chip${extraClass}${v.id === currentId ? ' on' : ''}" data-vid="${esc(v.id)}">${esc((v.name || '').replace(/_/g, ' '))}</button>`).join('')}</div></details>`;
}

// Switch a session exercise to another exercise (a rotation variant or an equipment
// swap): rebuild its sets for the new one (respecting unilateral L/R doubling), clear
// logged values and re-render so prefill + hints come from the new exercise's history.
async function switchSessionExercise(exObj, curDef, vid, el, isSwap) {
  if (!vid || vid === exObj.exerciseId) return;
  let newUni = false;
  try { const nd = await getExercise(vid); newUni = !!(nd && nd.isUnilateral); } catch (err) {}
  const base = curDef.isUnilateral ? Math.max(1, Math.round(exObj.sets.length / 2)) : exObj.sets.length;
  const rows = Math.max(1, base) * (newUni ? 2 : 1);
  if (isSwap) {
    const origin = exObj.swapFrom || exObj.exerciseId;
    exObj.swapFrom = vid === origin ? null : origin;
  } else {
    exObj.swapFrom = null;
  }
  exObj.exerciseId = vid;
  exObj.exerciseName = '';
  exObj._prefilled = false;
  exObj.sets = Array.from({ length: rows }, (_, i) => ({ setNumber: i + 1, weight: null, reps: exObj.targetReps ?? null, seconds: null, side: null, isDropSet: false, parentSetIndex: null }));
  haptic('tap');
  renderActiveSession(el);
}

function buildExerciseCard(exIdx, exDef, prev, sessionEx, el, variants = null, swaps = null) {
  const card = document.createElement('div');
  card.className = `exercise-card card${sessionEx.optional ? ' optional' : ''}`;
  card.dataset.exIdx = exIdx;

  // Rotating-slot variant switcher: chips for each variant, current one highlighted.
  // Tapping another swaps this session's exercise and re-prefills from its history.
  const variantSwitcher = (variants && variants.length > 1 && !sessionEx.swapFrom)
    ? `<div class="ex-variants" role="group" aria-label="Choose variant">
        ${variants.map(v => `<button type="button" class="ex-variant-chip${v.id === sessionEx.exerciseId ? ' on' : ''}" data-vid="${esc(v.id)}">${esc((v.name || '').replace(/_/g, ' '))}</button>`).join('')}
      </div>`
    : '';

  const prevSets = prev ? prev.sets.filter(s => s.seconds != null || s.weight != null || s.reps != null) : [];
  const prevText = prevSets.length
    ? prevSets.map(s => s.seconds != null ? `${s.seconds}s` : `${s.weight}×${s.reps}`).join(', ')
    : 'No previous data';
  const displayName = (exDef.name || '').replace(/_/g, ' ');
  const machineLabel = exDef.machineId ? ` (${esc(exDef.machineId)})` : '';
  // Progressive-overload nudge: if every working set last time hit the rep target,
  // suggest a small load bump. Purely informational — the athlete still types the weight.
  const prog = suggestProgression(prev ? prev.sets : null, sessionEx.targetReps, exDef);
  const progHint = prog
    ? `<div class="ex-progress-hint">${icon('arrowUp', 14)} You hit all your reps last time — try ${prog.to} ${esc(exDef.unit || 'lbs')} today</div>`
    : '';

  card.innerHTML = `
    ${sessionEx.optional ? '<span class="optional-badge">Optional</span>' : ''}
    <div class="ex-header">
      <span class="ex-name">${esc(displayName)}${machineLabel}</span>
      <div style="display:flex;gap:4px;align-items:center">
        <button class="ex-settings-btn" title="Exercise settings">${icon('settingsGear', 18)}</button>
        <button class="ex-remove-btn" title="Remove exercise">${icon('closeX', 18)}</button>
      </div>
    </div>
    ${variantSwitcher}
    ${swapRowHTML(swaps, sessionEx.exerciseId)}
    <div class="ex-setup" id="setup-${exIdx}"></div>
    <div class="ex-prev">Previous: ${esc(prevText)}</div>
    ${progHint}
    <div class="ex-sets" id="sets-${exIdx}"></div>
    ${exDef.isUnilateral ? `<div class="asym-chip hidden" id="asym-${exIdx}"></div>` : ''}
    <div class="ex-settings-slot"></div>
    <div class="ex-actions">
      <button class="btn btn-ghost ex-add-set">+ Add Set</button>
      <button class="btn btn-ghost ex-repeat-set">Repeat</button>
      <button class="btn btn-ghost ex-add-drop">+ Drop Set</button>
    </div>
  `;

  const setsEl = card.querySelector(`#sets-${exIdx}`);
  refreshSets(setsEl, exIdx, exDef, prev);

  // Variant switch: rebuild this exercise's sets for the picked variant (respecting
  // its unilateral L/R doubling), clear logged values, and re-render so prefill +
  // hint recompute from the new variant's own history.
  card.querySelectorAll('.ex-variant-chip').forEach(chip => chip.addEventListener('click', () =>
    switchSessionExercise(activeSession.exercises[exIdx], exDef, chip.dataset.vid, el, false)));
  card.querySelectorAll('.ex-swap-chip').forEach(chip => chip.addEventListener('click', () =>
    switchSessionExercise(activeSession.exercises[exIdx], exDef, chip.dataset.vid, el, true)));

  // Consolidated ⚙ settings panel: start-side, persistent machine setup, this-workout
  // note, and superset link — all behind the gear so the card stays focused on reps.
  // Shared with superset members (see attachExerciseSettings) so linked exercises
  // get exactly the same per-exercise settings as standalone ones.
  const settings = attachExerciseSettings({
    exIdx, exDef, el,
    setupLine: card.querySelector(`#setup-${exIdx}`),
    panelHost: card.querySelector('.ex-settings-slot'),
    refresh: () => refreshSets(setsEl, exIdx, exDef, prev),
  });
  card.querySelector('.ex-settings-btn').addEventListener('click', settings.toggle);
  card.querySelector('.ex-remove-btn').addEventListener('click', async () => {
    const removed = activeSession.exercises[exIdx];
    await mutateKeepingScroll(el, exIdx, () => activeSession.exercises.splice(exIdx, 1));
    undoToast(`Removed ${displayName}`, async () => {
      await mutateKeepingScroll(el, exIdx, () => activeSession.exercises.splice(exIdx, 0, removed));
    });
  });
  card.querySelector('.ex-add-set').addEventListener('click', () => {
    const sets = activeSession.exercises[exIdx].sets;
    const n = exDef.isUnilateral ? 2 : 1; // unilateral adds an L/R pair, never a lone set
    const pf = prefillForNewSet(sets, exDef, prev); // carry over last set's weight/reps
    for (let k = 0; k < n; k++) {
      const newIdx = sets.length;
      sets.push({ setNumber: newIdx + 1, weight: pf.weight ?? null, reps: pf.reps ?? null, seconds: pf.seconds ?? null, side: null, isDropSet: false, parentSetIndex: null });
      appendSetRow(setsEl, exIdx, newIdx, exDef, prev);
    }
  });
  card.querySelector('.ex-add-drop').addEventListener('click', () => {
    const sets = activeSession.exercises[exIdx].sets;
    // Insert the drop set right after the last completed (checked) set, so it
    // attaches to the set you just finished — not only at the very end.
    let insertAt = sets.length;
    for (let i = sets.length - 1; i >= 0; i--) { if (sets[i].done) { insertAt = i + 1; break; } }
    sets.splice(insertAt, 0, {
      setNumber: insertAt + 1, weight: null, reps: null, seconds: null,
      side: null, isDropSet: true, parentSetIndex: insertAt - 1
    });
    sets.forEach((s, i) => { s.setNumber = i + 1; });
    refreshSets(setsEl, exIdx, exDef, prev);
    updateAsym();
  });
  // Repeat last set: clone the exercise's last set's values, append it already
  // marked done, start rest, and pulse — one tap for a straight set.
  card.querySelector('.ex-repeat-set').addEventListener('click', () => {
    const sets = activeSession.exercises[exIdx].sets;
    const clone = cloneLastSet(sets);
    if (!clone) return;
    sets.push(clone);
    appendSetRow(setsEl, exIdx, sets.length - 1, exDef, prev, false);
    pulseRow(setsEl.lastElementChild);
    haptic('tap');
    startRest(exDef.id);
    updateAsym();
  });

  // Live L/R asymmetry flag (unilateral exercises only): recompute as sets/sides change.
  const asymEl = card.querySelector(`#asym-${exIdx}`);
  const updateAsym = () => {
    if (!asymEl) return;
    const a = computeAsymmetry(sessionEx, exDef);
    if (a) {
      asymEl.innerHTML = `${icon('warning', 14)} ${termSpan('L/R imbalance', 'asymmetry')} — ${a.weaker} side ${a.gap}% lower`;
      wireInfo(asymEl);
      asymEl.classList.remove('hidden');
    } else {
      asymEl.classList.add('hidden');
    }
  };
  updateAsym();
  if (exDef.isUnilateral) {
    card.addEventListener('input', updateAsym);
    card.addEventListener('change', updateAsym);
  }

  return card;
}

// Per-exercise ⚙ settings — ONE implementation for standalone cards AND every
// member of a superset, so linking exercises never loses features. Renders:
//   • reference photo — library start/finish pair or the user's own (ui-exercise-photo.js)
//   • start side (unilateral only) — persisted on the exercise def
//   • machine setup — persisted on the def, surfaced as a chip above the sets
//   • this-workout note — per session exercise (activeSession.exercises[exIdx].notes)
//   • superset controls — link (standalone) or leave-superset / add-another (member)
//   • remove from workout (members only; standalone cards have the × in the header)
// Each superset member owns its own panel + its own def + its own note, whether
// the group is 2 exercises or 10.
// opts: { exIdx, exDef, el, setupLine, panelHost, refresh, inSuperset }
//   setupLine — element that shows the machine-setup chip (may be null)
//   panelHost — element the settings panel is appended to
//   refresh   — re-render this exercise's set rows (after start-side flips)
// Returns { panel, toggle, open }.
function attachExerciseSettings(opts) {
  const { exIdx, exDef, el, setupLine, panelHost, refresh, inSuperset = false } = opts;
  const sessionEx = activeSession.exercises[exIdx];
  const curStart = (sessionEx.startSide || exDef.startSide) === 'R' ? 'R' : 'L';
  const panel = document.createElement('div');
  panel.className = 'ex-settings-panel hidden';
  const canLink = activeSession.exercises.length > 1;
  const supersetControls = inSuperset
    ? `<div class="ex-settings-actions">
         ${canLink ? `<button type="button" class="btn btn-ghost ex-link-btn">${icon('chainLink', 16)} Add another exercise to this superset</button>` : ''}
         <button type="button" class="btn btn-ghost ex-leave-ss-btn">Take out of superset</button>
         <button type="button" class="btn btn-ghost ex-member-remove-btn" style="color:var(--danger)">Remove from workout</button>
       </div>`
    : (canLink ? `<button type="button" class="btn btn-ghost ex-link-btn" style="margin-top:8px">${icon('chainLink', 16)} Superset with another exercise</button>` : '');
  panel.innerHTML = `
    ${exDef.isUnilateral ? `
    <label class="form-label" style="margin-top:2px">Start side</label>
    <div class="side-toggle">
      <button type="button" class="side-opt${curStart === 'R' ? '' : ' on'}" data-side="L">Left first</button>
      <button type="button" class="side-opt${curStart === 'R' ? ' on' : ''}" data-side="R">Right first</button>
    </div>
    <p class="form-hint" style="margin:4px 0 0">Alternates on its own between exercises and workouts. Changing it here only affects this workout.</p>` : ''}
    <label class="form-label" style="margin-top:10px">Machine setup <span class="form-hint">— shows every time you log this</span></label>
    <textarea class="input ex-setup-input" placeholder="Seat height, pad positions, pin, angle…" rows="2">${esc(exDef.setupNotes || '')}</textarea>
    <button type="button" class="btn btn-primary ex-setup-save" style="margin-top:6px;min-height:36px">Save setup</button>
    <label class="form-label" style="margin-top:12px">Note <span class="form-hint">— just this workout</span></label>
    <textarea class="input ex-note-input" placeholder="e.g. felt tweaky, dropped the weight…" rows="2">${esc(sessionEx.notes || '')}</textarea>
    ${supersetControls}
  `;
  panelHost.appendChild(panel);
  // Reference photo sits at the top of the panel; it loads the first time the panel opens.
  const refPhoto = mountReferencePhoto(panel, exDef);

  const renderSetupLine = () => {
    if (!setupLine) return;
    const txt = exDef.setupNotes || '';
    setupLine.innerHTML = txt
      ? `<button type="button" class="ex-setup-chip" title="Edit in settings">${icon('settingsGear', 13)} ${esc(txt)}</button>`
      : '';
    setupLine.querySelector('.ex-setup-chip')?.addEventListener('click', () => { panel.classList.remove('hidden'); refPhoto.load(); });
  };
  renderSetupLine();

  // Start side (unilateral): override which side leads FOR THIS WORKOUT. Sides alternate
  // automatically across exercises and sessions (alternateStartSides), so this is not
  // saved on the exercise. Reassigns the current sets' L/R by row parity and re-renders.
  panel.querySelectorAll('.side-opt').forEach(b => b.addEventListener('click', () => {
    const side = b.dataset.side === 'R' ? 'R' : 'L';
    activeSession.exercises[exIdx].startSide = side;
    panel.querySelectorAll('.side-opt').forEach(o => o.classList.toggle('on', o.dataset.side === side));
    const first = side, second = side === 'L' ? 'R' : 'L';
    activeSession.exercises[exIdx].sets.forEach((s, i) => { s.side = i % 2 === 0 ? first : second; });
    if (refresh) refresh();
  }));

  // Persistent machine-setup note — stored on the exercise def, shown every session.
  panel.querySelector('.ex-setup-save').addEventListener('click', async () => {
    const val = panel.querySelector('.ex-setup-input').value.trim();
    exDef.setupNotes = val || '';
    if (_exDefById[exDef.id]) _exDefById[exDef.id].setupNotes = exDef.setupNotes;
    // Only claim success if the write actually landed — a silent catch here is how a
    // setup could look saved and be gone on the next launch.
    try {
      await addExercise(exDef);
    } catch (e) {
      toast('Could not save setup', { type: 'error' });
      return;
    }
    renderSetupLine();
    toast('Setup saved', { duration: 1400 });
  });
  // This-workout note (per-session, per-exercise).
  panel.querySelector('.ex-note-input').addEventListener('input', e => {
    activeSession.exercises[exIdx].notes = e.target.value;
  });
  // Superset controls.
  panel.querySelector('.ex-link-btn')?.addEventListener('click', () => showSupersetPicker(exIdx, el));
  panel.querySelector('.ex-leave-ss-btn')?.addEventListener('click', () => {
    leaveSuperset(exIdx, activeSession.exercises);
    renderActiveSession(el);
  });
  panel.querySelector('.ex-member-remove-btn')?.addEventListener('click', async () => {
    const removed = activeSession.exercises[exIdx];
    const name = (exDef.name || removed.exerciseName || '').replace(/_/g, ' ');
    await mutateKeepingScroll(el, exIdx, () => activeSession.exercises.splice(exIdx, 1));
    undoToast(`Removed ${name}`, async () => {
      await mutateKeepingScroll(el, exIdx, () => activeSession.exercises.splice(exIdx, 0, removed));
    });
  });

  return {
    panel,
    toggle: () => { if (!panel.classList.toggle('hidden')) refPhoto.load(); },
    open: () => { panel.classList.remove('hidden'); refPhoto.load(); },
  };
}

// ── Supersets (round-interleaved) ─────────────────────────────────────────────
// groupExercises / roundSlots are pure and shared with the history view; they
// live in ./supersets.js and are re-exported here so existing imports/tests hold.

// Subtle "do the next exercise" cue shown when an earlier exercise in a superset
// round is checked (rest waits for the group's last exercise).
function showNextCue(name) {
  if (name) toast(`Next: ${name}`, { duration: 1600 });
}

// Choose the exercise for a cross-exercise drop set (or reset it to a normal
// same-exercise drop). Variation-group siblings of the parent are listed first.
function showDropExercisePicker(exIdx, sIdx, parentDef, reRender) {
  const set = activeSession.exercises[exIdx].sets[sIdx];
  const all = Object.values(_exDefById);
  const gid = parentDef && parentDef.variationGroupId;
  const siblings = gid ? all.filter(d => d.variationGroupId === gid && d.id !== parentDef.id) : [];
  const sibIds = new Set(siblings.map(d => d.id));
  const others = all.filter(d => d.id !== (parentDef && parentDef.id) && !sibIds.has(d.id))
    .sort((a, b) => (a.bodyPartGroup || '').localeCompare(b.bodyPartGroup || '') || a.name.localeCompare(b.name));
  const optBtn = d => `<button class="btn btn-ghost btn-full dpick" data-id="${esc(d.id)}" style="text-align:left;text-transform:capitalize;margin-top:6px">${esc((d.name || '').replace(/_/g, ' '))}</button>`;
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <h2 class="modal-title" style="margin-bottom:0">Drop into…</h2>
        <button class="modal-dismiss-btn" id="dpick-dismiss" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <p class="settings-hint" style="margin-bottom:8px">Pick the movement for this drop — it logs under that exercise's name and won't affect ${esc((parentDef && parentDef.name || 'this exercise').replace(/_/g, ' '))}'s 1-rep-max.</p>
      <button class="btn btn-ghost btn-full dpick" data-id="" style="text-align:left;margin-top:2px">${icon('returnArrow', 15)} Same exercise (normal drop)</button>
      ${siblings.length ? `<p class="settings-hint" style="margin:10px 0 0">Variations</p>${siblings.map(optBtn).join('')}` : ''}
      <p class="settings-hint" style="margin:10px 0 0">All exercises</p>
      <input class="input" id="dpick-search" type="search" placeholder="Search exercises…" autocomplete="off" autocapitalize="off" style="margin:6px 0 4px">
      <div id="dpick-list" style="max-height:44vh;overflow-y:auto"></div>
    </div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  const listEl = overlay.querySelector('#dpick-list');
  const searchEl = overlay.querySelector('#dpick-search');
  const renderList = () => {
    const matches = filterExercises(others, searchEl.value);
    listEl.innerHTML = matches.length ? matches.map(optBtn).join('')
      : '<p class="settings-hint" style="padding:10px 4px">No exercises match.</p>';
  };
  const pick = id => {
    if (id) { set.altExerciseId = id; set.altName = (_exDefById[id] && _exDefById[id].name) || ''; }
    else { delete set.altExerciseId; delete set.altName; }
    set.done = false;
    haptic('tap');
    close();
    reRender();
  };
  renderList();
  searchEl.addEventListener('input', renderList);
  overlay.querySelector('#dpick-dismiss').addEventListener('click', close);
  // Static buttons (Same exercise + variation siblings) bind directly; the filtered
  // list is delegated so re-rendering on each keystroke keeps working.
  overlay.querySelectorAll('.dpick').forEach(b => { if (!listEl.contains(b)) b.addEventListener('click', () => pick(b.dataset.id)); });
  listEl.addEventListener('click', e => { const b = e.target.closest('.dpick'); if (b) pick(b.dataset.id); });
}

// Reorder the exercises in the LIVE workout — same chip-drag UI as the template
// editor, but operating on activeSession.exercises. Consecutive exercises sharing a
// supersetId form a locked block that moves together; "unlink" splits one (clearing
// its supersetId). On Done the session's exercise order is rewritten and re-rendered.
function showSessionReorder(el) {
  const exs = activeSession.exercises;
  if (!exs || exs.length < 2) return;
  let groups = [];
  exs.forEach((ex, i) => {
    const prev = exs[i - 1];
    if (i > 0 && ex.supersetId && prev && ex.supersetId === prev.supersetId) groups[groups.length - 1].push(ex);
    else groups.push([ex]);
  });
  const host = document.createElement('div');
  host.className = 'modal-overlay'; // z-index 100 — above the sticky finish bar (90) + rest timer (95)
  document.body.appendChild(host);
  const close = () => host.remove();
  const nameOf = ex => (ex.exerciseName || _exDefById[ex.exerciseId]?.name || ex.exerciseId || '').replace(/_/g, ' ');

  function render() {
    const blocks = groups.map((g, gi) => {
      const linked = g.length > 1;
      const names = g.map(ex => `<span class="reorder-name">${esc(nameOf(ex))}</span>`).join('');
      const unlink = linked ? `<button type="button" class="reorder-unlink" data-gi="${gi}">unlink</button>` : '';
      const tag = linked ? `<span class="reorder-super">superset · moves together</span>` : '';
      return `<div class="reorder-group${linked ? ' linked' : ''}" data-gi="${gi}">
        <button type="button" class="reorder-handle" data-gi="${gi}" aria-label="Drag to reorder">${icon('dragHandle', 18)}</button>
        <div class="reorder-body">${tag}${names}</div>
        ${unlink}
      </div>`;
    }).join('');
    // Keep the list's scroll position across the post-drop rebuild (else it snaps to the top).
    const keepScroll = host.querySelector('.reorder-scroll')?.scrollTop || 0;
    host.innerHTML = `
      <div class="modal-sheet reorder-sheet">
        <div class="reorder-sheet-head">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
            <h2 class="modal-title" style="margin-bottom:0">Reorder exercises</h2>
            <button class="modal-dismiss-btn" id="sreorder-dismiss">&times;</button>
          </div>
          <p class="settings-hint" style="margin-bottom:0">Drag the handle to move an exercise — hold it near the top or bottom edge to keep scrolling. Supersets move as one block — tap "unlink" to split one.</p>
        </div>
        <div class="reorder-scroll"><div class="reorder-list">${blocks}</div></div>
        <div class="reorder-sheet-foot"><button class="btn btn-primary btn-full" id="sreorder-done">Done</button></div>
      </div>`;
    host.querySelector('.reorder-scroll').scrollTop = keepScroll;
    host.querySelector('#sreorder-dismiss').addEventListener('click', close);
    host.querySelector('#sreorder-done').addEventListener('click', () => {
      activeSession.exercises.splice(0, activeSession.exercises.length, ...groups.flat());
      close();
      renderActiveSession(el);
    });
    host.querySelectorAll('.reorder-unlink').forEach(b => b.addEventListener('click', () => {
      const gi = +b.dataset.gi;
      const freed = groups[gi];
      freed.forEach(ex => { ex.supersetId = null; });
      groups.splice(gi, 1, ...freed.map(ex => [ex]));
      render();
    }));
    enableReorderDrag(host.querySelector('.reorder-list'), order => { groups = order.map(i => groups[i]); render(); });
  }

  render();
}

// Ad-hoc superset: choose which other exercise to pair this one with. Lists every
// other exercise in the session (including ones already supersetted — picking one
// merges into that group).
function showSupersetPicker(srcIdx, el) {
  const others = activeSession.exercises.map((ex, i) => ({ ex, i })).filter(o => o.i !== srcIdx);
  if (!others.length) return;
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  const srcName = (activeSession.exercises[srcIdx].exerciseName || '').replace(/_/g, ' ');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <h2 class="modal-title" style="margin-bottom:0;text-transform:capitalize">Superset ${esc(srcName)} with…</h2>
        <button class="modal-dismiss-btn" id="ssp-dismiss" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <p class="settings-hint" style="margin-bottom:10px">Pick the exercise to pair it with — it moves next to it and logs in rounds. Link more in (or pick one that's already a superset) to build a 3+ exercise circuit.</p>
      ${others.map(o => {
        const nm = (o.ex.exerciseName || o.ex.exerciseId).replace(/_/g, ' ');
        const tag = o.ex.supersetId ? ' <span class="uni-tag">superset</span>' : '';
        return `<button class="btn btn-ghost btn-full ssp-pick" data-i="${o.i}" style="text-align:left;text-transform:capitalize;margin-top:6px">${esc(nm)}${tag}</button>`;
      }).join('')}
    </div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  overlay.querySelector('#ssp-dismiss').addEventListener('click', close);
  overlay.querySelectorAll('.ssp-pick').forEach(b => b.addEventListener('click', () => {
    const targetIdx = Number(b.dataset.i);
    close();
    linkExercises(srcIdx, targetIdx, el);
  }));
}

// Merge the source exercise into the target's superset group: share a group id and
// move the source to sit right after the target's group (adjacency drives grouping).
function linkExercises(srcIdx, targetIdx, el) {
  const exs = activeSession.exercises;
  const src = exs[srcIdx];
  const target = exs[targetIdx];
  if (!src || !target) return;
  const gid = target.supersetId || crypto.randomUUID();
  target.supersetId = gid;
  src.supersetId = gid;
  exs.splice(exs.indexOf(src), 1);
  let end = exs.indexOf(target);
  while (end + 1 < exs.length && exs[end + 1].supersetId === gid) end++;
  exs.splice(end + 1, 0, src);
  haptic('tap');
  renderActiveSession(el);
}

// A superset renders as rounds: round r shows, for each exercise in group order,
// that exercise's r-th working set (+ its drops) as a labeled row. "+ drop" adds
// a drop to that exercise in that round; "+ Add round" adds a set to every
// exercise so they stay aligned. Rest fires only after the group's last exercise.
function buildSupersetBlock(g, meta, el) {
  const block = document.createElement('div');
  block.className = 'superset-block';
  const names = g.exIdxs.map(i => (meta[i].exDef.name || '').replace(/_/g, ' ')).join(' + ');
  const firstEx = activeSession.exercises[g.exIdxs[0]]; // one note per link, stored here
  const noteVal = firstEx.supersetNote || '';
  block.innerHTML = `
    <div class="superset-hd"><span class="superset-tag">${icon('chainLink', 13)} Superset</span><span class="superset-ex-names">${esc(names)}</span><div style="display:flex;gap:6px;align-items:center"><button class="ss-note-btn" title="Note for this superset">${icon('note', 16)}</button><button class="superset-unlink" title="Break this superset apart">unlink</button></div></div>
    <div class="ss-note-row${noteVal ? '' : ' hidden'}"><textarea class="input ss-note-input" rows="2" placeholder="Note for this superset…">${esc(noteVal)}</textarea></div>
    <div class="superset-rounds"></div>
    <button class="btn btn-ghost btn-full superset-add-round" style="margin-top:6px">+ Add round</button>
  `;
  block.querySelector('.ss-note-btn').addEventListener('click', () => block.querySelector('.ss-note-row').classList.toggle('hidden'));
  block.querySelector('.ss-note-input').addEventListener('input', e => { firstEx.supersetNote = e.target.value; });
  const roundsEl = block.querySelector('.superset-rounds');
  const reRender = () => renderRounds(roundsEl, g, meta, el);
  reRender();
  block.querySelector('.superset-unlink').addEventListener('click', () => {
    for (const i of g.exIdxs) activeSession.exercises[i].supersetId = null;
    renderActiveSession(el);
  });
  block.querySelector('.superset-add-round').addEventListener('click', () => {
    for (const i of g.exIdxs) {
      const sets = activeSession.exercises[i].sets;
      const n = meta[i].exDef.isUnilateral ? 2 : 1; // unilateral member gets an L/R pair
      const pf = prefillForNewSet(sets, meta[i].exDef, meta[i].prev); // carry over each member's last set
      for (let k = 0; k < n; k++) sets.push({ setNumber: sets.length + 1, weight: pf.weight ?? null, reps: pf.reps ?? null, seconds: pf.seconds ?? null, side: null, isDropSet: false, parentSetIndex: null });
    }
    reRender();
  });
  return block;
}

function renderRounds(roundsEl, g, meta, el) {
  roundsEl.innerHTML = '';
  const reRender = () => renderRounds(roundsEl, g, meta, el);
  const slotsByEx = {};
  let roundCount = 1;
  for (const i of g.exIdxs) {
    slotsByEx[i] = roundSlots(activeSession.exercises[i].sets);
    roundCount = Math.max(roundCount, slotsByEx[i].length);
  }
  const lastExIdx = g.exIdxs[g.exIdxs.length - 1];

  for (let r = 0; r < roundCount; r++) {
    const roundEl = document.createElement('div');
    roundEl.className = 'ss-round';
    roundEl.innerHTML = `<div class="ss-round-hd">Round ${r + 1}</div>`;
    for (let gi = 0; gi < g.exIdxs.length; gi++) {
      const exIdx = g.exIdxs[gi];
      const { exDef, prev } = meta[exIdx];
      const slot = slotsByEx[exIdx][r];
      const isLast = exIdx === lastExIdx;
      const nextName = isLast ? null : (meta[g.exIdxs[gi + 1]].exDef.name || '').replace(/_/g, ' ');
      const onCheck = () => { if (isLast) startRest(exDef.id); else showNextCue(nextName); };

      const exWrap = document.createElement('div');
      exWrap.className = 'ss-ex';
      const uni = exDef.isUnilateral ? ' <span class="uni-tag">per side</span>' : '';
      const sessEx = activeSession.exercises[exIdx];
      const variants = meta[exIdx].variants;
      const swaps = meta[exIdx].swaps;
      // Show the variant chips + previous data once per exercise (round 1 only).
      let head = '';
      if (r === 0) {
        if (variants && variants.length > 1 && !sessEx.swapFrom) {
          head += `<div class="ex-variants">${variants.map(v => `<button type="button" class="ex-variant-chip ss-variant-chip${v.id === sessEx.exerciseId ? ' on' : ''}" data-vid="${esc(v.id)}">${esc((v.name || '').replace(/_/g, ' '))}</button>`).join('')}</div>`;
        }
        head += swapRowHTML(swaps, sessEx.exerciseId, ' ss-swap-chip');
        const prevSets = prev ? prev.sets.filter(s => s.seconds != null || s.weight != null || s.reps != null) : [];
        const prevText = prevSets.length ? prevSets.map(s => s.seconds != null ? `${s.seconds}s` : `${s.weight}×${s.reps}`).join(', ') : 'No previous data';
        head += `<div class="ss-ex-prev">Previous: ${esc(prevText)}</div>`;
        // Per-member machine-setup chip + ⚙ settings panel slot (round 1 only).
        head += `<div class="ex-setup ss-ex-setup"></div><div class="ex-settings-slot"></div>`;
      }
      const machineLabel = exDef.machineId ? ` <span class="ss-ex-machine">(${esc(exDef.machineId)})</span>` : '';
      exWrap.innerHTML = `<div class="ss-ex-name"><span class="ss-ex-title">${esc((exDef.name || '').replace(/_/g, ' '))}${machineLabel}${uni}</span><div class="ss-ex-tools"></div></div>${head}<div class="ss-ex-sets"></div>`;
      const nameEl = exWrap.querySelector('.ss-ex-tools');
      const setsHost = exWrap.querySelector('.ss-ex-sets');
      if (r === 0) {
        // Every linked exercise gets the SAME settings a standalone card has — its own
        // start side, machine setup, this-workout note, and superset controls.
        const settings = attachExerciseSettings({
          exIdx, exDef, el, inSuperset: true,
          setupLine: exWrap.querySelector('.ss-ex-setup'),
          panelHost: exWrap.querySelector('.ex-settings-slot'),
          refresh: reRender,
        });
        const gearBtn = document.createElement('button');
        gearBtn.type = 'button';
        gearBtn.className = 'ss-ex-settings-btn';
        gearBtn.title = 'Exercise settings';
        gearBtn.innerHTML = icon('settingsGear', 16);
        gearBtn.addEventListener('click', settings.toggle);
        nameEl.appendChild(gearBtn);
      }
      // Variant switch inside a superset (either/or slots stay switchable when linked).
      exWrap.querySelectorAll('.ss-variant-chip').forEach(chip => chip.addEventListener('click', () =>
        switchSessionExercise(sessEx, exDef, chip.dataset.vid, el, false)));
      exWrap.querySelectorAll('.ss-swap-chip').forEach(chip => chip.addEventListener('click', () =>
        switchSessionExercise(sessEx, exDef, chip.dataset.vid, el, true)));

      if (slot && slot.workIdx != null) {
        // "+ drop" rides on the exercise header line (right of the name, directly
        // above Set 1) so it doesn't eat a full row; an added drop appears below.
        const dropBtn = document.createElement('button');
        dropBtn.className = 'ss-add-drop';
        dropBtn.textContent = '+ drop';
        dropBtn.addEventListener('click', () => {
          const sets = activeSession.exercises[exIdx].sets;
          const insertAt = (slot.dropIdxs.length ? slot.dropIdxs[slot.dropIdxs.length - 1] : slot.workIdx) + 1;
          sets.splice(insertAt, 0, { setNumber: insertAt + 1, weight: null, reps: null, seconds: null, side: null, isDropSet: true, parentSetIndex: slot.workIdx });
          sets.forEach((s, i) => { s.setNumber = i + 1; });
          reRender();
        });
        nameEl.appendChild(dropBtn);
        appendSetRow(setsHost, exIdx, slot.workIdx, exDef, prev, false, { label: `Set ${r + 1}`, onCheck, reRender });
        slot.dropIdxs.forEach((di, k) => {
          appendSetRow(setsHost, exIdx, di, exDef, prev, true, { label: `Drop ${k + 1}`, onCheck, reRender });
        });
      } else {
        // This exercise has fewer rounds than a linked partner — offer to catch up.
        const addBtn = document.createElement('button');
        addBtn.className = 'btn btn-ghost ss-add-slot';
        addBtn.textContent = '+ add set';
        addBtn.addEventListener('click', () => {
          const sets = activeSession.exercises[exIdx].sets;
          const pf = prefillForNewSet(sets, exDef, prev); // carry over last set's weight/reps
          sets.push({ setNumber: sets.length + 1, weight: pf.weight ?? null, reps: pf.reps ?? null, seconds: pf.seconds ?? null, side: null, isDropSet: false, parentSetIndex: null });
          reRender();
        });
        exWrap.appendChild(addBtn);
      }
      roundEl.appendChild(exWrap);
    }
    roundsEl.appendChild(roundEl);
  }
}

// Side-to-side imbalance for a unilateral exercise, from the current session's
// sets. Uses weight (loaded), reps (bodyweight), or seconds (timed). Returns
// { gap, weaker } when both sides have data and the gap exceeds 15%, else null.
export function computeAsymmetry(sessionEx, exDef) {
  if (!exDef || !exDef.isUnilateral) return null;
  const metric = exDef.isTimed ? 'seconds' : (exDef.isBodyweight ? 'reps' : 'weight');
  const sides = { L: [], R: [] };
  for (const s of sessionEx.sets) {
    const v = s[metric];
    if (v != null && (s.side === 'L' || s.side === 'R')) sides[s.side].push(v);
  }
  if (!sides.L.length || !sides.R.length) return null;
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const l = avg(sides.L), r = avg(sides.R);
  const hi = Math.max(l, r), lo = Math.min(l, r);
  if (hi <= 0) return null;
  const gap = Math.round((1 - lo / hi) * 100);
  if (gap < 15) return null;
  return { gap, weaker: l < r ? 'L' : 'R' };
}

function refreshSets(setsEl, exIdx, exDef, prev) {
  setsEl.innerHTML = '';
  activeSession.exercises[exIdx].sets.forEach((set, sIdx) => {
    appendSetRow(setsEl, exIdx, sIdx, exDef, prev, set.isDropSet);
  });
}

// opts (optional, used by the superset round view):
//   label     — override the "Set N" label (e.g. "Set 1" / "Drop 1" in a round)
//   onCheck    — called instead of the default startRest() when a set is checked
//                (used for group-aware rest: only the group's last exercise rests)
//   reRender   — called instead of refreshSets() after a set is removed
function appendSetRow(setsEl, exIdx, sIdx, exDef, prev, isDropSet = false, opts = {}) {
  const sessionEx = activeSession.exercises[exIdx];
  const currentSet = sessionEx.sets[sIdx];
  // Pre-select side by set index from THIS session's start side (it alternates across
  // exercises and sessions, see alternateStartSides): even rows -> start side, odd ->
  // the other. Resolved before the history lookup so that lookup can match by side.
  const firstSide = (sessionEx.startSide || exDef.startSide) === 'R' ? 'R' : 'L';
  const autoSide = sIdx % 2 === 0 ? firstSide : (firstSide === 'L' ? 'R' : 'L');
  const side = currentSet.side ?? autoSide;
  if (exDef.isUnilateral && !currentSet.side) currentSet.side = side;
  const prevSet = matchPrevSet(prev?.sets, sessionEx.sets, sIdx);
  const weight = currentSet.weight ?? prevSet?.weight ?? '';
  const reps = currentSet.reps ?? prevSet?.reps ?? '';
  const unit = exDef.unit || 'lbs';
  const setLabel = opts.label ?? `Set ${sIdx + 1}${isDropSet ? ' ↓' : ''}`;
  const row = document.createElement('div');
  row.className = `set-row${isDropSet ? ' drop-set' : ''}`;

  const sideSelect = `<select class="set-side"><option value="L"${side === 'L' ? ' selected' : ''}>L</option><option value="R"${side === 'R' ? ' selected' : ''}>R</option></select>`;

  const isAltDrop = isDropSet && !!currentSet.altExerciseId;
  const openDropPicker = () => showDropExercisePicker(exIdx, sIdx, exDef, () => (opts.reRender ? opts.reRender() : refreshSets(setsEl, exIdx, exDef, prev)));

  if (isAltDrop) {
    // Cross-exercise drop: this drop row is a DIFFERENT movement (e.g. pushdowns as
    // the drop for overhead extension). Renders weight+reps (or reps only if the
    // alt is bodyweight); values live on this set with altExerciseId set.
    const altDef = _exDefById[currentSet.altExerciseId] || {};
    const altName = (currentSet.altName || altDef.name || 'exercise').replace(/_/g, ' ');
    const altBw = !!altDef.isBodyweight;
    const aw = currentSet.weight ?? '';
    const ar = currentSet.reps ?? '';
    // Cross-exercise drop rows carry an extra element (the exercise-name button), so
    // the alt name gets its own full-width line and the weight/reps/✓/× wrap below it
    // — otherwise the long name pushes the right side of the row off-screen.
    row.className = 'set-row drop-set alt-drop';
    row.innerHTML = `<span class="set-num">${setLabel}</span><button class="drop-ex-btn" title="Change the drop exercise">${esc(altName)} ${icon('swap', 15)}</button><div class="set-fields">${altBw ? '' : `<input type="number" class="set-input w-input" value="${aw}" inputmode="decimal"><span class="set-unit">${esc(altDef.unit || 'lbs')}</span>`}<input type="number" class="set-input r-input" value="${ar}" inputmode="numeric"><span class="set-unit">reps</span><button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button></div>`;
    if (!altBw) row.querySelector('.w-input').addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].weight = Number(e.target.value) || null; });
    row.querySelector('.r-input').addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].reps = Number(e.target.value) || null; });
    row.querySelector('.drop-ex-btn').addEventListener('click', openDropPicker);
  } else if (exDef.isTimed && exDef.isUnilateral) {
    // Timed + unilateral (Side Plank, Side Star Plank, Kneeling Hip Flexor Stretch, Modified Pigeon)
    const seconds = currentSet.seconds ?? prevSet?.seconds ?? '';
    row.innerHTML = `<span class="set-num">${setLabel}</span><input type="number" class="set-input r-input" value="${seconds}" inputmode="numeric" data-field="seconds"><span class="set-unit">sec</span>${sideSelect}<button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    row.querySelector('[data-field="seconds"]').addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].seconds = Number(e.target.value) || null; });
    row.querySelector('.set-side').addEventListener('change', e => { activeSession.exercises[exIdx].sets[sIdx].side = e.target.value; });
  } else if (exDef.isTimed) {
    const seconds = currentSet.seconds ?? prevSet?.seconds ?? '';
    row.innerHTML = `<span class="set-num">${setLabel}</span><input type="number" class="set-input r-input" value="${seconds}" inputmode="numeric" data-field="seconds"><span class="set-unit">sec</span><button class="set-check" aria-label="Mark done">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    row.querySelector('[data-field="seconds"]').addEventListener('input', e => {
      activeSession.exercises[exIdx].sets[sIdx].seconds = Number(e.target.value) || null;
    });
  } else if (exDef.isBodyweight && exDef.isUnilateral) {
    // Bodyweight unilateral: reps + side, no weight (Straight Leg Raise VMO, Glute Iso, etc.)
    row.innerHTML = `<span class="set-num">${setLabel}</span><button class="step-btn step-dn">−</button><input type="number" class="set-input r-input" value="${reps}" inputmode="numeric"><button class="step-btn step-up">+</button><span class="set-unit">reps</span>${sideSelect}<button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    const rInp = row.querySelector('.r-input');
    rInp.addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].reps = Number(e.target.value) || null; });
    row.querySelector('.set-side').addEventListener('change', e => { activeSession.exercises[exIdx].sets[sIdx].side = e.target.value; });
    row.querySelector('.step-dn').addEventListener('click', () => { const v = Math.max(0, (Number(rInp.value) || 0) - 1); rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
    row.querySelector('.step-up').addEventListener('click', () => { const v = (Number(rInp.value) || 0) + 1; rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
  } else if (exDef.isBodyweight) {
    // Bodyweight: reps only, no weight (Butterfly Bridge, Dead Bug, Bird Dog, Ab Wheel, etc.)
    row.innerHTML = `<span class="set-num">${setLabel}</span><button class="step-btn step-dn">−</button><input type="number" class="set-input r-input" value="${reps}" inputmode="numeric"><button class="step-btn step-up">+</button><span class="set-unit">reps</span><button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    const rInp = row.querySelector('.r-input');
    rInp.addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].reps = Number(e.target.value) || null; });
    row.querySelector('.step-dn').addEventListener('click', () => { const v = Math.max(0, (Number(rInp.value) || 0) - 1); rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
    row.querySelector('.step-up').addEventListener('click', () => { const v = (Number(rInp.value) || 0) + 1; rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
  } else if (exDef.isUnilateral) {
    row.innerHTML = `<span class="set-num">${setLabel}</span><input type="number" class="set-input w-input" value="${weight}" inputmode="decimal"><span class="set-unit">${unit}</span><button class="step-btn step-dn">−</button><input type="number" class="set-input r-input" value="${reps}" inputmode="numeric"><button class="step-btn step-up">+</button>${sideSelect}<button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    row.querySelector('.w-input').addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].weight = Number(e.target.value) || null; });
    const rInp = row.querySelector('.r-input');
    rInp.addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].reps = Number(e.target.value) || null; });
    row.querySelector('.set-side').addEventListener('change', e => { activeSession.exercises[exIdx].sets[sIdx].side = e.target.value; });
    row.querySelector('.step-dn').addEventListener('click', () => { const v = Math.max(0, (Number(rInp.value) || 0) - 1); rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
    row.querySelector('.step-up').addEventListener('click', () => { const v = (Number(rInp.value) || 0) + 1; rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
  } else {
    row.innerHTML = `<span class="set-num">${setLabel}</span><input type="number" class="set-input w-input" value="${weight}" inputmode="decimal"><span class="set-unit">${unit}</span><button class="step-btn step-dn">−</button><input type="number" class="set-input r-input" value="${reps}" inputmode="numeric"><button class="step-btn step-up">+</button><button class="set-check">${icon('check', 18)}</button><button class="set-remove-btn" title="Remove set">${icon('removeX', 15)}</button>`;
    row.querySelector('.w-input').addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].weight = Number(e.target.value) || null; });
    const rInp = row.querySelector('.r-input');
    rInp.addEventListener('input', e => { activeSession.exercises[exIdx].sets[sIdx].reps = Number(e.target.value) || null; });
    row.querySelector('.step-dn').addEventListener('click', () => { const v = Math.max(0, (Number(rInp.value) || 0) - 1); rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
    row.querySelector('.step-up').addEventListener('click', () => { const v = (Number(rInp.value) || 0) + 1; rInp.value = v; activeSession.exercises[exIdx].sets[sIdx].reps = v; });
  }

  // Any normal (same-exercise) drop can be converted into a cross-exercise drop.
  if (isDropSet && !isAltDrop) {
    const chk = row.querySelector('.set-check');
    if (chk) {
      const swap = document.createElement('button');
      swap.className = 'drop-ex-btn';
      swap.innerHTML = icon('swap', 16);
      swap.title = 'Make this drop a different exercise';
      swap.addEventListener('click', openDropPicker);
      chk.parentNode.insertBefore(swap, chk);
    }
  }

  row.querySelector('.set-check').addEventListener('click', function () {
    const nowDone = !this.classList.contains('done');
    this.classList.toggle('done');
    row.classList.toggle('set-done');
    activeSession.exercises[exIdx].sets[sIdx].done = nowDone; // model-backed: survives re-render
    // Cross-exercise drops celebrate/rest against nothing here — they're a different
    // movement and are excluded from this exercise's PR math (see getBestE1RM).
    if (nowDone) { haptic('tap'); pulseRow(row); if (!isAltDrop) maybeCelebratePR(exDef, exIdx, sIdx, row); if (opts.onCheck) opts.onCheck(); else startRest(exDef.id); }
  });
  row.querySelector('.set-remove-btn').addEventListener('click', () => {
    const setsArr = activeSession.exercises[exIdx].sets;
    if (exDef.isUnilateral && !isDropSet) {
      if (setsArr.length <= 2) return;      // keep at least one L/R pair
      const partner = sIdx ^ 1;             // remove the tapped row and its pair partner
      [sIdx, partner].sort((a, b) => b - a).forEach(idx => { if (idx >= 0 && idx < setsArr.length) setsArr.splice(idx, 1); });
    } else {
      if (setsArr.length <= 1) return;      // drops (incl. cross-exercise) remove as a single row
      setsArr.splice(sIdx, 1);
    }
    setsArr.forEach((s, i) => { s.setNumber = i + 1; });
    if (opts.reRender) opts.reRender(); else refreshSets(setsEl, exIdx, exDef, prev);
  });
  // Restore a previously-committed set's checked state after any re-render.
  if (currentSet.done) {
    row.classList.add('set-done');
    row.querySelector('.set-check')?.classList.add('done');
  }
  setsEl.appendChild(row);
}

// ── Rest timer ────────────────────────────────────────────────────────────────
// Rest countdown that auto-starts when a set is checked off. Docked above the
// finish bar; +15s extends, Skip cancels. Anchored to a wall-clock END time rather
// than a decrementing counter, so it stays accurate across app backgrounding: iOS
// throttles/pauses setInterval when the PWA isn't in the foreground, so we recompute
// remaining = (endAt − now) every tick AND the instant the app becomes visible
// again. (iOS PWAs still can't fire reliable background notifications, so the cue is
// visible-while-open — but now the number is correct the moment you look at it.)
const REST_DEFAULT = 90;
let restInterval = null;
let restEndAt = 0; // wall-clock ms when the current rest ends (0 = no rest running)
let restTarget = REST_DEFAULT;
let restExId = null;
let restDoneTimeout = null; // auto-hide of the "Rest done" cue; cleared when a new set restarts rest

function restRemainingSec() {
  return restEndAt ? Math.round((restEndAt - Date.now()) / 1000) : 0;
}

async function startRest(exId) {
  try { if (localStorage.getItem('restTimer') === 'off') return; } catch (e) {}
  const bar = document.getElementById('rest-timer');
  if (!bar) return;
  // A new set logged mid-"Rest done" cue: cancel its pending auto-hide so it doesn't
  // hide the fresh timer we're about to show.
  clearTimeout(restDoneTimeout); restDoneTimeout = null;
  restExId = exId || null;
  const map = (await getSetting('restByExercise')) || {};
  restTarget = (restExId && map[restExId]) || REST_DEFAULT;
  restEndAt = Date.now() + restTarget * 1000;
  clearInterval(restInterval);
  bar.classList.remove('hidden', 'rest-done');
  renderRest(bar);
  restInterval = setInterval(updateRest, 1000);
}

// Remember the chosen rest for this exercise so it auto-starts there next time.
async function persistRest() {
  if (!restExId) return;
  const map = (await getSetting('restByExercise')) || {};
  map[restExId] = restTarget;
  await setSetting('restByExercise', map);
}

// Single source of truth for advancing the rest timer — called every second AND on
// visibilitychange (see below). Reads the wall clock, so a throttled/paused interval
// while backgrounded can't drift: on return it either shows the true remaining time
// or fires the "done" cue if rest already elapsed.
function updateRest() {
  const bar = document.getElementById('rest-timer');
  if (!bar || bar.classList.contains('hidden')) { clearInterval(restInterval); restInterval = null; return; }
  if (!restEndAt) return;
  if (restRemainingSec() <= 0) {
    clearInterval(restInterval);
    restInterval = null;
    restEndAt = 0;
    bar.classList.add('rest-done');
    renderRest(bar, true);
    haptic('rest');
    maybeRestBeep();
    restDoneTimeout = setTimeout(() => {
      const b = document.getElementById('rest-timer');
      if (b) { b.classList.add('hidden'); b.classList.remove('rest-done'); b.innerHTML = ''; }
    }, 4000);
    return;
  }
  renderRest(bar);
}

function renderRest(bar, done = false) {
  const secs = Math.max(restRemainingSec(), 0);
  const label = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  bar.innerHTML = done
    ? `<span class="rest-label">Rest done — go</span><button class="rest-btn" id="rest-dismiss">Got it</button>`
    : `<span class="rest-big">${label}</span><div class="rest-actions"><button class="rest-btn" id="rest-sub">−15</button><button class="rest-btn" id="rest-add">+15</button><button class="rest-btn rest-skip" id="rest-skip">Skip</button></div>`;
  bar.querySelector('#rest-add')?.addEventListener('click', () => { restTarget += 15; restEndAt += 15000; persistRest(); renderRest(bar); });
  bar.querySelector('#rest-sub')?.addEventListener('click', () => { restTarget = Math.max(15, restTarget - 15); restEndAt = Math.max(Date.now() + 1000, restEndAt - 15000); persistRest(); renderRest(bar); });
  bar.querySelector('#rest-skip')?.addEventListener('click', clearRest);
  bar.querySelector('#rest-dismiss')?.addEventListener('click', clearRest);
}

function clearRest() {
  clearInterval(restInterval);
  restInterval = null;
  clearTimeout(restDoneTimeout);
  restDoneTimeout = null;
  restEndAt = 0;
  restExId = null;
  const bar = document.getElementById('rest-timer');
  if (bar) { bar.classList.add('hidden'); bar.classList.remove('rest-done'); bar.innerHTML = ''; }
}

// Recompute the moment the app returns to the foreground — iOS freezes the interval
// while backgrounded, so this is what makes the timer "catch up" to the wall clock.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && restEndAt) updateRest();
  });
}

// When a just-checked weighted set beats the exercise's best estimated 1RM (from
// past sessions and earlier this workout), celebrate it once — a success toast,
// a PR haptic, and a gold flash on the row. Timed/bodyweight sets don't apply.
function maybeCelebratePR(exDef, exIdx, sIdx, row) {
  if (!exDef || exDef.isTimed || exDef.isBodyweight) return;
  const set = activeSession.exercises[exIdx].sets[sIdx];
  const e = calcE1RM(set.weight, set.reps);
  if (!e) return;
  const exId = exDef.id;
  const bar = Math.max(_prBest[exId] || 0, _prCelebrated[exId] || 0);
  if (e <= bar) return;
  _prCelebrated[exId] = e;
  haptic('pr');
  if (row) { row.classList.remove('set-pr'); void row.offsetWidth; row.classList.add('set-pr'); }
  const name = (exDef.name || '').replace(/_/g, ' ');
  toast(`🎉 New PR — ${name}: ${e} lb est. 1RM`, { type: 'success', duration: 3500 });
}

// Short volt-lime flash on a set row to confirm a commit without reading text.
// CSS honors prefers-reduced-motion; this just toggles the class (restarting the
// animation via a forced reflow).
function pulseRow(row) {
  if (!row) return;
  row.classList.remove('set-pulse');
  void row.offsetWidth;
  row.classList.add('set-pulse');
  setTimeout(() => row.classList.remove('set-pulse'), 400);
}

// Drop sets with no logged data (no weight/reps/seconds) and renumber, so a
// half-added or skipped set never persists as "null × null". Applied on finish.
// Finish-time cleanup for optional exercises: one you never checked a single set on
// was skipped, so it's left out of the saved workout (its prefilled numbers would
// otherwise be saved as if you did them). Required exercises are never touched.
export function dropSkippedOptionals(exercises) {
  return (exercises || []).filter(ex => !ex.optional || (ex.sets || []).some(s => s.done));
}

export function stripEmptySets(exercises) {
  return (exercises || []).map(ex => ({
    ...ex,
    sets: (ex.sets || [])
      .filter(s => s.weight != null || s.reps != null || s.seconds != null)
      .map((s, i) => ({ ...s, setNumber: i + 1 })),
  }));
}

// Clone an exercise's last set for one-tap "Repeat set". Carries weight/reps/
// seconds/side, marks it done, and is never a drop set. Returns null if empty.
export function cloneLastSet(sets) {
  if (!sets || !sets.length) return null;
  const last = sets[sets.length - 1];
  return {
    setNumber: sets.length + 1,
    weight: last.weight ?? null,
    reps: last.reps ?? null,
    seconds: last.seconds ?? null,
    side: last.side ?? null,
    isDropSet: false,
    parentSetIndex: null,
    done: true,
  };
}

// Optional short beep when the rest timer hits zero (off by default). Web Audio,
// no asset to load; fully guarded so an unsupported context never throws.
function maybeRestBeep() {
  try {
    if (localStorage.getItem('restBeep') !== 'on') return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    osc.onended = () => { try { ctx.close(); } catch (e) {} };
  } catch (e) {}
}

function formatDate(d) {
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

// Used only by the "Last performed" chips on the home tab. The weekday is the point:
// "Legs B · Sep 19" never answered "was that a Sunday?" — "Legs B · Fri, Sep 19" does.
// Noon-anchored so the date can never slide a day across a DST boundary.
function shortDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// showToast/toast/confirmSheet/undoToast now come from ui-feedback.js.

async function generateAdjustedTemplate(template, sorenessNote, apiKey) {
  const [{ buildAdjustedWorkoutTemplate }, exercises, painLog] = await Promise.all([
    import('./claude-api.js'),
    getExercises(),
    getPainLog()
  ]);
  const healthContext = await getSetting('healthContext');
  const combinedNote = [painSummary(painLog), sorenessNote].filter(Boolean).join(' ');
  const adjustments = await buildAdjustedWorkoutTemplate(template, exercises, combinedNote, healthContext, apiKey);
  if (!adjustments || adjustments.length === 0) return null;

  const today = appNow();
  const dateStr = today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const adjustedTemplate = {
    id: `tpl-adjusted-${Date.now()}`,
    name: `${dateStr} ${template.name} (adjusted)`,
    bodyPartGroup: template.bodyPartGroup,
    createdAt: Date.now(),
    exercises: template.exercises.map((ex, idx) => {
      const adj = adjustments.find(a => a.idx === idx);
      if (!adj) return { ...ex };
      if (adj.skip) return null;
      return {
        ...ex,
        defaultWeight: (adj.defaultWeight != null) ? adj.defaultWeight : ex.defaultWeight,
        targetReps: (adj.targetReps != null) ? adj.targetReps : ex.targetReps,
      };
    }).filter(Boolean)
  };
  await addTemplate(adjustedTemplate);
  return adjustedTemplate;
}

const ARM_STRETCH_ITEMS = [
  'Massage gun mid-back (if tight)',
  'Lat stretch',
  'Chest / doorway stretch',
  'Tricep stretch',
  'Cross-body shoulder stretch',
  'Wrist flexor stretch',
  'Wrist extensor stretch',
  'Prayer stretch',
  'Quad stretch',
  'Calf stretch',
  'Ankle circles',
];

const ARM_WARMUP_ITEMS = [
  'Massage gun to left mid-back (if tight)',
  'Arm circles — 10 forward, 10 backward',
  'Banded pull-aparts — 2×15',
  'Wrist circles — 10 each direction',
  'Light shoulder rotations — 10 each',
];

const LEG_WARMUP_ITEMS = [
  'Walking hamstring stretch (5 each leg)',
  'Quad stretches — standing (5 each)',
  'Walking hip rotations / stepovers',
  'Straight-leg kicks (10 each)',
  "World's greatest stretch — lunge into glute (5 each)",
  'Butt kicks (10)',
  'High knee skips (10)',
  'Skips (20)',
  'Calf stretch (30s each)',
  'Side-to-side lunges (5 each)',
];

const DEFAULT_CHECKLIST_ITEMS = [
  'Dynamic warm-up done? (arm circles, leg swings — 5 min)',
  'Joints feel okay? (no unusual pain)',
  'Hydrated?',
  'Any new soreness since last session?',
];

async function showPreChecklist(el, template, prefilledNote = '') {
  const isLegDay = template.bodyPartGroup === 'legs';
  const isArmDay = template.bodyPartGroup === 'arms';
  const raw = await getSetting('preChecklist');
  const items = isArmDay ? ARM_WARMUP_ITEMS : isLegDay ? LEG_WARMUP_ITEMS : (raw ?? DEFAULT_CHECKLIST_ITEMS);
  const answers = {};
  items.forEach((_, i) => { answers[i] = false; });

  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  const modalTitle = isArmDay ? 'Arm Day Warm-Up' : isLegDay ? 'Leg Day Warm-Up' : 'Pre-Workout Check';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
        <h2 class="modal-title" style="margin-bottom:0">${modalTitle}</h2>
        <button class="modal-dismiss-btn" id="dismiss-checklist" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <div class="checklist" id="pre-checklist"></div>
      <input type="text" class="input" id="soreness-note" placeholder="Anything sore or tight today? (e.g. left hip, slept 5 hrs)" style="margin-bottom:14px" value="${esc(prefilledNote)}">
      <button class="btn btn-primary btn-full" id="start-session-btn">Start ${esc(template.name)}</button>

    </div>
  `;
  const list = overlay.querySelector('#pre-checklist');
  items.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'checklist-row';
    row.innerHTML = `<button class="toggle-btn" data-idx="${i}" aria-pressed="false"><span class="toggle-label">N</span></button><span class="checklist-item">${item}</span>`;
    row.querySelector('.toggle-btn').addEventListener('click', function () {
      answers[i] = !answers[i];
      this.setAttribute('aria-pressed', answers[i]);
      this.querySelector('.toggle-label').textContent = answers[i] ? 'Y' : 'N';
      this.classList.toggle('checked', answers[i]);
    });
    list.appendChild(row);
  });
  overlay.querySelector('#dismiss-checklist').addEventListener('click', () => {
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  });
  overlay.querySelector('#start-session-btn').addEventListener('click', async () => {
    const sorenessNote = overlay.querySelector('#soreness-note').value.trim();
    if (sorenessNote.length > 5 && !template.id.startsWith('tpl-pt')) {
      const apiKey = await getSetting('anthropicApiKey');
      if (apiKey) {
        const startBtn = overlay.querySelector('#start-session-btn');
        startBtn.textContent = 'Tailoring workout…';
        startBtn.disabled = true;
        try {
          const adjusted = await generateAdjustedTemplate(template, sorenessNote, apiKey);
          if (adjusted) {
            overlay.classList.add('hidden');
            overlay.innerHTML = '';
            showToast(`Adjusted: ${adjusted.name} (delete after workout)`);
            startSession(el, adjusted, answers, sorenessNote);
            return;
          }
        } catch (e) { /* fall through to original */ }
      }
    }
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    startSession(el, template, answers, sorenessNote);
  });
}

async function startSession(el, template, answers, sorenessNote = '') {
  _prBest = {};
  _prCelebrated = {}; // fresh workout → celebrate PRs again
  const exercises = [];
  // Past sessions of THIS template drive rotation (which grip/variant comes next).
  const templateSessions = (await getAllSessions(200)).filter(s => s.templateId === template.id);
  const uniFlags = [];
  for (const e of template.exercises) {
    // Rotating slot → resolve which variant to use this session (auto advances,
    // choice stays); a plain slot resolves to its own exerciseId.
    const resolvedId = resolveVariant(e, templateSessions);
    const rotating = isRotating(e);
    // Unilateral: defaultSets means sets PER SIDE, so generate twice as many rows
    // (render alternates L/R by index) — a unilateral exercise is never odd.
    let isUni = false;
    try { const d = await getExercise(resolvedId); isUni = !!(d && d.isUnilateral); } catch (err) {}
    const rows = (e.defaultSets || 1) * (isUni ? 2 : 1);
    uniFlags.push(isUni);
    exercises.push({
      exerciseId: resolvedId,
      exerciseName: '',
      supersetId: e.supersetId ?? null,
      targetReps: e.targetReps ?? null, // kept for the progressive-overload hint
      variantIds: rotating ? e.variantIds.slice() : null,   // carried for the in-workout switcher
      variantMode: rotating ? (e.variantMode === 'choice' ? 'choice' : 'auto') : null,
      optional: !!e.optional, // template marks it skippable — badge on the card, dropped on Finish if untouched
      notes: '',
      sets: Array.from({ length: rows }, (_, i) => ({
        setNumber: i + 1,
        weight: e.defaultWeight ?? null,
        reps: e.targetReps ?? null,
        seconds: e.defaultSeconds ?? null,
        side: null, isDropSet: false, parentSetIndex: null
      }))
    });
  }
  // Alternate which side leads across the one-sided exercises (and flip it each session).
  const starts = alternateStartSides(uniFlags, templateSessions.length);
  exercises.forEach((ex, i) => {
    if (!starts[i]) return;
    ex.startSide = starts[i];
    const other = starts[i] === 'L' ? 'R' : 'L';
    ex.sets.forEach((st, j) => { st.side = j % 2 === 0 ? starts[i] : other; });
  });
  activeSession = {
    id: crypto.randomUUID(),
    templateId: template.id,
    templateName: template.name,
    bodyPartGroup: template.bodyPartGroup,
    date: localDateStr(),
    startedAt: Date.now(),
    finishedAt: null,
    sessionRating: null,
    sorenessNote,
    preChecklist: answers,
    postChecklist: {},
    sessionNotes: '',
    exercises,
  };
  renderActiveSession(el);
}

async function showPostChecklist(el) {
  clearRest();
  const raw = await getSetting('postChecklist');
  const items = raw ?? ['Static stretches done?', 'Hydrated?', 'Anything to note for next time?'];
  const isArmDay = activeSession?.bodyPartGroup === 'arms';
  const answers = {};
  items.forEach((_, i) => { answers[i] = false; });
  const stretchAnswers = {};
  if (isArmDay) ARM_STRETCH_ITEMS.forEach((_, i) => { stretchAnswers[i] = false; });

  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <h2 class="modal-title">Finish Workout</h2>
      <div class="checklist" id="post-checklist"></div>
      ${isArmDay ? `<p class="section-title" style="margin:12px 0 6px">Arm Stretches</p><div class="checklist" id="arm-stretch-checklist"></div>` : ''}
      <div class="rating-row">
        <p class="section-title">Session Rating</p>
        <div class="stars" id="star-rating">
          ${[1, 2, 3, 4, 5].map(n => `<button class="star-btn" data-val="${n}">${icon('star', 26)}</button>`).join('')}
        </div>
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <div style="flex:1">
          <label class="form-label" style="margin-bottom:4px">Start Time</label>
          <input type="time" class="input" id="start-time" value="${toTimeInput(activeSession?.startedAt || Date.now())}">
        </div>
        <div style="flex:1">
          <label class="form-label" style="margin-bottom:4px">End Time</label>
          <input type="time" class="input" id="end-time" value="${activeSession?._endTimeStr || toTimeInput(Date.now())}">
        </div>
      </div>
      <div style="margin-top:12px">
        <label class="form-label" style="margin-bottom:4px">Name this workout <span class="form-hint">— optional</span></label>
        <input class="input" id="workout-label" placeholder="e.g. Workout with Orlando" value="${esc(activeSession?.workoutLabel || '')}">
      </div>
      <div style="margin-top:8px">
        <label class="form-label" style="margin-bottom:4px">Context tag <span class="form-hint">— shows on progress chart</span></label>
        <input class="input" id="workout-context" placeholder="e.g. Pitching in 2 days, Tired, Full energy" value="${esc(activeSession?.workoutContext || '')}">
      </div>
      <textarea class="input session-notes-input" placeholder="How did it go? Anything to note…" rows="3" id="session-notes" style="margin-top:8px">${esc(activeSession?.sessionNotes || '')}</textarea>
      <button class="btn btn-primary btn-full" id="save-session-btn" style="margin-top:16px">Save Workout</button>
      <button class="btn btn-ghost btn-full" id="cancel-finish-btn" style="margin-top:8px">${icon('backArrow', 15)} Back to Workout</button>
    </div>
  `;

  const list = overlay.querySelector('#post-checklist');
  items.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'checklist-row';
    row.innerHTML = `<button class="toggle-btn" data-idx="${i}"><span class="toggle-label">N</span></button><span class="checklist-item">${item}</span>`;
    row.querySelector('.toggle-btn').addEventListener('click', function () {
      answers[i] = !answers[i];
      this.querySelector('.toggle-label').textContent = answers[i] ? 'Y' : 'N';
      this.classList.toggle('checked', answers[i]);
    });
    list.appendChild(row);
  });
  if (isArmDay) {
    const stretchList = overlay.querySelector('#arm-stretch-checklist');
    ARM_STRETCH_ITEMS.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'checklist-row';
      row.innerHTML = `<button class="toggle-btn" data-idx="${i}"><span class="toggle-label">N</span></button><span class="checklist-item">${item}</span>`;
      row.querySelector('.toggle-btn').addEventListener('click', function () {
        stretchAnswers[i] = !stretchAnswers[i];
        this.querySelector('.toggle-label').textContent = stretchAnswers[i] ? 'Y' : 'N';
        this.classList.toggle('checked', stretchAnswers[i]);
      });
      stretchList.appendChild(row);
    });
  }

  let rating = null;
  overlay.querySelector('#star-rating').addEventListener('click', e => {
    if (!e.target.classList.contains('star-btn')) return;
    rating = Number(e.target.dataset.val);
    overlay.querySelectorAll('.star-btn').forEach(s => s.classList.toggle('filled', Number(s.dataset.val) <= rating));
  });

  overlay.querySelector('#save-session-btn').addEventListener('click', async () => {
    const startTimeVal = overlay.querySelector('#start-time').value;
    const endTimeVal = overlay.querySelector('#end-time').value;
    Object.assign(activeSession, sessionTimes(activeSession.date, startTimeVal, endTimeVal, activeSession.startedAt));
    activeSession.postChecklist = answers;
    activeSession.sessionNotes = overlay.querySelector('#session-notes').value;
    activeSession.sessionRating = rating;
    const labelVal = overlay.querySelector('#workout-label').value.trim();
    activeSession.workoutLabel = labelVal || null;
    const ctxVal = overlay.querySelector('#workout-context').value.trim();
    activeSession.workoutContext = ctxVal || null;
    activeSession.exercises = stripEmptySets(dropSkippedOptionals(activeSession.exercises));
    await saveSession(activeSession);
    await tickChecklistsFromSession(activeSession);
    activeSession = null;
    clearPersistedSession();
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    await switchTab('log');
  });
  overlay.querySelector('#cancel-finish-btn').addEventListener('click', () => {
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  });
}

// Filter the exercise library for the in-workout Add Exercise search. Case-
// insensitive; every whitespace-separated term must appear in the exercise's name
// or body-part group, so "leg press" and "bulg" both match and typing "legs"
// narrows to leg exercises. Empty query returns everything.
export function filterExercises(exercises, query) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return (exercises || []).slice();
  return (exercises || []).filter(ex => {
    const hay = `${ex.name || ''} ${ex.bodyPartGroup || ''}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  });
}

// A logged exercise whose definition was deleted still renders (from its saved name).
function stubDefFor(ex) {
  const timed = (ex.sets || []).some(st => st.seconds != null && st.reps == null);
  return { id: ex.exerciseId, name: ex.exerciseName || 'Deleted exercise', bodyPartGroup: 'arms', equipment: '', unit: timed ? 'seconds' : 'lbs', isTimed: timed, isUnilateral: (ex.sets || []).some(st => st.side), isBodyweight: false, notes: '' };
}

// Custom exercises: anything not shipped with the app (repo ids start with "ex-").
export const isCustomExercise = d => !!d && (d.custom === true || !String(d.id || '').startsWith('ex-'));
const normName = n => String(n || '').replace(/[_-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
export function findSameName(name, defs) {
  const n = normName(name);
  return n ? (defs || []).find(d => normName(d.name) === n) || null : null;
}
// Build a custom exercise definition from the create form's answers.
export function buildCustomExercise({ name, group, sides, load, measure }, newId = () => crypto.randomUUID()) {
  const timed = measure === 'time';
  const bodyweight = load === 'bodyweight';
  return {
    id: newId(), name: String(name).trim(), bodyPartGroup: ['arms', 'legs', 'core'].includes(group) ? group : 'arms',
    equipment: bodyweight ? 'bodyweight' : '', machineId: null,
    unit: timed ? 'seconds' : (bodyweight ? 'reps' : 'lbs'),
    isTimed: timed, isUnilateral: sides === 'one', isBodyweight: bodyweight && !timed,
    notes: '', custom: true, createdAt: Date.now(),
  };
}

async function showAddExerciseModal(el, cardsEl) {
  // Sort by group then name so the unfiltered list is easy to scan.
  const exercises = (await getExercises()).slice().sort((a, b) =>
    (a.bodyPartGroup || '').localeCompare(b.bodyPartGroup || '') || (a.name || '').localeCompare(b.name || ''));
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet modal-sheet-top">
      <h2 class="modal-title" style="margin-bottom:10px">Add Exercise</h2>
      <input class="input" id="add-ex-search" type="search" placeholder="Search exercises…" autocomplete="off" autocapitalize="off" style="margin-bottom:10px">
      <div id="add-ex-list" style="flex:1;min-height:0;overflow-y:auto"></div>
      <button class="btn btn-secondary btn-full" id="create-ex-btn" style="margin-top:12px">+ Create new exercise</button>
      <button class="btn btn-ghost btn-full" id="cancel-add-ex" style="margin-top:8px">Cancel</button>
    </div>
  `;
  const listEl = overlay.querySelector('#add-ex-list');
  const searchEl = overlay.querySelector('#add-ex-search');
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };

  function renderList() {
    const matches = filterExercises(exercises, searchEl.value);
    listEl.innerHTML = matches.length
      ? matches.map(ex => `<button class="template-card add-ex-pick" data-id="${esc(ex.id)}" style="margin-bottom:8px"><span class="template-name">${esc(ex.name)}${isCustomExercise(ex) ? ' <span class="custom-tag">custom</span>' : ''}</span><span class="template-tag tag-${esc(ex.bodyPartGroup)}">${esc(ex.bodyPartGroup)}</span></button>`).join('')
      : '<p class="settings-hint" style="padding:12px 4px">No exercises match. Tap “Create new exercise” below to make it.</p>';
  }

  async function pick(exId) {
    const exDef = await getExercise(exId);
    const prev = await getLastSessionForExercise(exId);
    const newIdx = activeSession.exercises.length;
    // Unilateral exercises are logged per side, so 3 sets = 3 PAIRED L/R rows (6 total);
    // appendSetRow assigns the L/R by index parity.
    const rows = 3 * (exDef && exDef.isUnilateral ? 2 : 1);
    activeSession.exercises.push({
      exerciseId: exId,
      exerciseName: exDef.name,
      notes: '',
      sets: Array.from({ length: rows }, (_, i) => ({
        setNumber: i + 1, weight: null, reps: null, seconds: null,
        side: null, isDropSet: false, parentSetIndex: null
      }))
    });
    close();
    cardsEl.appendChild(buildExerciseCard(newIdx, exDef, prev, activeSession.exercises[newIdx], el));
  }

  renderList();
  searchEl.addEventListener('input', renderList);
  // Delegate clicks so we don't rebind on every keystroke re-render.
  listEl.addEventListener('click', e => {
    const btn = e.target.closest('.add-ex-pick');
    if (btn) pick(btn.dataset.id);
  });
  overlay.querySelector('#cancel-add-ex').addEventListener('click', close);
  overlay.querySelector('#create-ex-btn').addEventListener('click', () => showCreateForm(searchEl.value));
  searchEl.focus();

  // Create a brand-new exercise, save it to the library (marked custom) and add it now.
  function showCreateForm(prefill = '') {
    const seg = (name, opts) => `<div class="seg-control cx-seg" data-seg="${name}">${opts.map(([v, label], i) =>
      `<button type="button" class="seg-btn${i === 0 ? ' active' : ''}" data-v="${v}">${label}</button>`).join('')}</div>`;
    overlay.querySelector('.modal-sheet').innerHTML = `
      <h2 class="modal-title" style="margin-bottom:10px">New exercise</h2>
      <div style="flex:1;min-height:0;overflow-y:auto">
        <label class="cx-label" for="cx-name">Name</label>
        <input class="input" id="cx-name" type="text" autocomplete="off" value="${esc(prefill)}" placeholder="e.g. Stair Stepper Intervals">
        <p class="cx-warn hidden" id="cx-warn"></p>
        <label class="cx-label">Body area</label>
        ${seg('group', [['arms', 'Arms'], ['legs', 'Legs'], ['core', 'Core']])}
        <label class="cx-label">Sides</label>
        ${seg('sides', [['both', 'Both at once'], ['one', 'One side at a time']])}
        <label class="cx-label">Load</label>
        ${seg('load', [['weighted', 'Weighted'], ['bodyweight', 'Bodyweight']])}
        <label class="cx-label">Measured by</label>
        ${seg('measure', [['reps', 'Sets and reps'], ['time', 'Time (hold)']])}
      </div>
      <button class="btn btn-primary btn-full" id="cx-save" style="margin-top:12px">Create and add</button>
      <button class="btn btn-ghost btn-full" id="cx-back" style="margin-top:8px">Back</button>`;
    const sheet = overlay.querySelector('.modal-sheet');
    const answers = { group: activeSession?.bodyPartGroup || 'arms', sides: 'both', load: 'weighted', measure: 'reps' };
    sheet.querySelectorAll('.cx-seg').forEach(segEl => {
      const key = segEl.dataset.seg;
      segEl.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.v === answers[key]));
      segEl.addEventListener('click', e => {
        const b = e.target.closest('.seg-btn'); if (!b) return;
        answers[key] = b.dataset.v;
        segEl.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
      });
    });
    const nameEl = sheet.querySelector('#cx-name');
    const warnEl = sheet.querySelector('#cx-warn');
    const checkName = () => {
      const same = findSameName(nameEl.value, exercises);
      warnEl.classList.toggle('hidden', !same);
      warnEl.innerHTML = same ? `“${esc(same.name)}” already exists. <button type="button" class="link-btn" id="cx-use">Use that one</button>` : '';
      sheet.querySelector('#cx-use')?.addEventListener('click', () => pick(same.id));
      return same;
    };
    nameEl.addEventListener('input', checkName);
    checkName();
    sheet.querySelector('#cx-back').addEventListener('click', () => showAddExerciseModal(el, cardsEl));
    sheet.querySelector('#cx-save').addEventListener('click', async () => {
      const name = nameEl.value.trim();
      if (!name) { toast('Give it a name first.', { type: 'error' }); nameEl.focus(); return; }
      if (checkName()) { toast('That name already exists. Use it, or pick a different name.', { type: 'error' }); return; }
      const def = buildCustomExercise({ name, ...answers });
      await addExercise(def);
      exercises.push(def);
      toast(`Saved “${def.name}” to your exercises.`);
      pick(def.id);
    });
    nameEl.focus();
  }
}

function showWalkForm(el) {
  const todayStr = localDateStr();
  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  el.innerHTML = `
    <div class="screen">
      <div class="session-header">
        <h2>${icon('walk', 22)} Log a Walk</h2>
        <button class="btn btn-ghost" id="cancel-walk">Cancel</button>
      </div>
      <div class="run-form">
        <label class="form-label">Date</label>
        <input type="date" class="input" id="walk-date" value="${todayStr}">
        <label class="form-label">Start time</label>
        <input type="time" class="input" id="walk-time" value="${nowHHMM}">
        <label class="form-label">Duration (minutes or mm:ss)</label>
        <input type="text" class="input" id="walk-dur" placeholder="90 or 47:23" pattern="[0-9]+(:[0-5][0-9])?">
        <label class="form-label">Speed (mph)</label>
        <input type="number" class="input" id="walk-speed" step="0.1" inputmode="decimal" value="2.2">
        <p class="walk-dist-preview" id="walk-dist-preview"></p>
        <label class="form-label">Treadmill Distance (mi) <span class="form-hint">— optional, overrides calculation</span></label>
        <input type="number" class="input" id="walk-dist-override" step="0.01" inputmode="decimal" placeholder="leave blank to auto-calculate">
        <label class="form-label">Calories <span class="form-hint">— treadmill estimate</span></label>
        <input type="number" class="input" id="walk-cals" step="1" inputmode="numeric" placeholder="optional">
        <label class="form-label">Context tag <span class="form-hint">— shows in history</span></label>
        <input type="text" class="input" id="walk-context" placeholder="e.g. Recovery day, Tired, Full energy">
        <label class="form-label">Notes</label>
        <textarea class="input" id="walk-notes" rows="2" placeholder="How did it go?"></textarea>
        <button class="btn btn-primary btn-full" id="save-walk-btn" style="margin-top:16px">Save Walk</button>
      </div>
    </div>
  `;

  function updateDistPreview() {
    const dur = parseDuration(el.querySelector('#walk-dur').value);
    const speed = parseFloat(el.querySelector('#walk-speed').value);
    const preview = el.querySelector('#walk-dist-preview');
    if (dur && speed) {
      preview.textContent = `≈ ${(dur / 60 * speed).toFixed(2)} mi`;
      preview.style.cssText = 'text-align:center;color:var(--accent);font-size:18px;font-weight:700;padding:4px 0';
    } else {
      preview.textContent = '';
    }
  }

  el.querySelector('#walk-dur').addEventListener('input', updateDistPreview);
  el.querySelector('#walk-speed').addEventListener('input', updateDistPreview);
  el.querySelector('#cancel-walk').addEventListener('click', () => renderLogTab(el));
  el.querySelector('#save-walk-btn').addEventListener('click', async () => {
    const dur = parseDuration(el.querySelector('#walk-dur').value);
    const speed = parseFloat(el.querySelector('#walk-speed').value);
    if (!dur || dur <= 0 || !speed) { toast('Enter duration and speed.', { type: 'error' }); return; }
    const distanceMiles = computeWalkDistance(dur, speed, el.querySelector('#walk-dist-override').value);
    const calsVal = el.querySelector('#walk-cals').value;
    await addWalkLog({
      id: crypto.randomUUID(),
      date: el.querySelector('#walk-date').value,
      startTime: el.querySelector('#walk-time').value || null,
      durationMinutes: dur,
      speedMph: speed,
      distanceMiles,
      calories: calsVal ? Number(calsVal) : null,
      workoutContext: el.querySelector('#walk-context').value.trim() || null,
      notes: el.querySelector('#walk-notes').value
    });
    await switchTab('history');
  });
}

function showRunForm(el) {
  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  el.innerHTML = `
    <div class="screen">
      <div class="session-header">
        <h2>Log a Run</h2>
        <button class="btn btn-ghost" id="cancel-run">Cancel</button>
      </div>
      <div class="run-form">
        <label class="form-label">Date</label>
        <input type="date" class="input" id="run-date" value="${localDateStr()}">
        <label class="form-label">Start time</label>
        <input type="time" class="input" id="run-time" value="${nowHHMM}">
        <label class="form-label">Distance (miles)</label>
        <input type="number" class="input" id="run-dist" step="0.01" inputmode="decimal" placeholder="2.5">
        <label class="form-label">Duration (minutes or mm:ss)</label>
        <input type="text" class="input" id="run-dur" placeholder="16 or 28:30" pattern="[0-9]+(:[0-5][0-9])?">
        <label class="form-label">Perceived Effort (1–10)</label>
        <input type="range" id="run-effort" min="1" max="10" value="6">
        <div style="text-align:center; color:var(--accent); font-size:20px; font-weight:700" id="effort-display">6</div>
        <label class="form-label">Context tag <span class="form-hint">— shows in history</span></label>
        <input type="text" class="input" id="run-context" placeholder="e.g. Recovery day, Tired, Full energy">
        <label class="form-label">Notes</label>
        <textarea class="input" id="run-notes" rows="2" placeholder="How did it feel?"></textarea>
        <button class="btn btn-primary btn-full" id="save-run-btn" style="margin-top:16px">Save Run</button>
      </div>
    </div>
  `;
  el.querySelector('#run-effort').addEventListener('input', e => {
    el.querySelector('#effort-display').textContent = e.target.value;
  });
  el.querySelector('#cancel-run').addEventListener('click', () => renderLogTab(el));
  el.querySelector('#save-run-btn').addEventListener('click', async () => {
    const dist = parseFloat(el.querySelector('#run-dist').value);
    const durationMinutes = parseDuration(el.querySelector('#run-dur').value); // minutes or mm:ss
    if (!dist || !durationMinutes || durationMinutes <= 0) { toast('Enter distance and duration.', { type: 'error' }); return; }
    await addRunLog({
      id: crypto.randomUUID(),
      date: el.querySelector('#run-date').value,
      startTime: el.querySelector('#run-time').value || null,
      distanceMiles: dist,
      durationMinutes,
      paceMinPerMile: computeRunPace(dist, durationMinutes),
      perceivedEffort: Number(el.querySelector('#run-effort').value),
      workoutContext: el.querySelector('#run-context').value.trim() || null,
      notes: el.querySelector('#run-notes').value,
      bodyPartGroup: 'legs'
    });
    await switchTab('history');
  });
}

// A finished workout ticks the checklist items it covers (PT exercises done in the gym),
// on the workout's own day, so they do not have to be ticked twice.
export async function tickChecklistsFromSession(session) {
  try {
    const [goals, checks] = await Promise.all([getGoals(), getGoalChecks()]);
    for (const g of goals) {
      if (!isChecklist(g)) continue;
      const covered = itemsCoveredBySession(g, session);
      if (!covered.length) continue;
      const valid = new Set(g.items.map(it => it.id));
      const cur = new Set(((checks[g.id] || {})[session.date] || []).filter(id => valid.has(id)));
      const before = cur.size;
      covered.forEach(id => cur.add(id));
      if (cur.size === before) continue;
      await setGoalChecked(g.id, session.date, [...cur], checklistCredit(g, [...cur]));
      toast(`${g.title}: ticked ${cur.size - before} from this workout`);
    }
  } catch (err) { console.warn('checklist auto-tick failed', err); }
}

// Cardio in the active workout: its own block under the exercises, re-rendered alone.
function renderSessionCardio(el) {
  const box = el.querySelector('#session-cardio');
  if (!box || !activeSession) return;
  box.innerHTML = cardioBlockHTML(activeSession);
  wireCardioBlock(box, activeSession, async list => {
    activeSession.cardio = list;
    persistActiveSession();
    renderSessionCardio(el);
  });
}
