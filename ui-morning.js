// Daily routine: the home card, today's plan, the one-exercise-at-a-time timer, and the
// summary.
import { getSetting, setSetting, getGoals, getGoalChecks, getAllSessions, getTemplates } from './db.js';
import { runSections, newRun, itemMs, totalMs, pauseRun, resumeRun, markRun, jumpRun, finishRun, doneItems, runAsSession, averageMs, sectionTimes, clock, setSets, setsOf, setsText, markSet, editItem, chosenSets, MAX_SETS } from './morning.js';
import { appDayKey } from './appday.js';
import { buildPlan, suggestWorkout, LIMITS } from './plan.js';
import { haptic } from './haptics.js';
import { acquire, release } from './wakelock.js';
import { toast, confirmSheet } from './ui-feedback.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LIVE_KEY = 'morningRun';
const RUNS_KEY = 'routineRuns';

// Runs can come in through a restored backup, so only well-formed ones are used.
const validRun = r => r && typeof r.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(r.startedAt) && Number.isFinite(r.finishedAt) && Array.isArray(r.items)
  && r.items.every(it => it && ['ms', 'sets', 'rounds', 'base', 'scale'].every(k => it[k] == null || Number.isFinite(it[k])) && (it.laps == null || (Array.isArray(it.laps) && it.laps.every(Number.isFinite))));
export const getMorningRuns = async () => { const runs = await getSetting(RUNS_KEY); return Array.isArray(runs) ? runs.filter(validRun) : []; };
function loadLive() {
  try { const r = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null'); return r && Array.isArray(r.items) ? r : null; } catch (e) { return null; }
}
function saveLive(run) {
  try { run ? localStorage.setItem(LIVE_KEY, JSON.stringify(run)) : localStorage.removeItem(LIVE_KEY); } catch (e) {}
}

const OPTS_KEY = 'planOpts';
// "Tired" and "threw yesterday" last one day; the time limit is remembered.
async function getOpts(today) {
  const o = (await getSetting(OPTS_KEY)) || {};
  const sameDay = o.date === today;
  return { date: today, limit: LIMITS.includes(o.limit) ? o.limit : 30, tired: sameDay && !!o.tired, threw: sameDay && !!o.threw };
}
const slotNow = () => { const h = new Date().getHours(); return h >= 17 || h < 4 ? 'night' : 'morning'; };

// Today's plan and suggested lift, worked out from what is saved on this phone.
export async function loadPlan(slot = slotNow()) {
  const today = appDayKey();
  const [runs, goals, checks, sessions, templates, opts] = await Promise.all([getMorningRuns(), getGoals(), getGoalChecks(), getAllSessions(200), getTemplates(), getOpts(today)]);
  return { plan: buildPlan({ runs, goals, checks, sessions }, today, opts, slot), workout: suggestWorkout(sessions, templates, today, opts), opts, runs };
}

const mins = sec => `${Math.max(1, Math.round(sec / 60))} min`;
const TITLES = { morning: 'This morning', night: 'Tonight' };

// onDone(session): tick the PT checklists. onExit(): go back to the Log home.
export async function renderMorningCard(box, el, cb) {
  if (!box) return;
  const live = loadLive();
  const { plan, workout, runs } = await loadPlan();
  const did = runs.find(r => r.date === plan.date && (r.slot || 'morning') === plan.slot);
  const must = plan.sections[0];
  const sub = live ? `In progress · ${doneItems(live).length} done`
    : did ? `Done in ${clock(totalMs(did, did.finishedAt))} · ${doneItems(did).length} exercises`
      : `Must do: ${must.items.length} exercises, about ${mins(plan.mustSec)}`;
  box.innerHTML = `<div class="card mr-card"><div><span class="rd-label">${live ? 'Routine' : TITLES[plan.slot]}</span><span class="rd-sub">${esc(sub)}</span>
    ${workout ? `<span class="rd-sub">Lift: ${esc(workout.text)}</span>` : ''}</div>
    <button class="btn btn-primary rd-btn" id="mr-start">${live ? 'Resume' : 'See plan'}</button></div>`;
  box.querySelector('#mr-start').addEventListener('click', () => {
    const run = loadLive();
    if (run) runScreen(el, run, averageMs(runs), cb); else planScreen(el, plan.slot, cb);
  });
}

async function planScreen(el, slot, cb) {
  const { plan, workout, opts, runs } = await loadPlan(slot);
  const set = async patch => { await setSetting(OPTS_KEY, { ...opts, ...patch }); planScreen(el, slot, cb); };
  const chip = (id, label, on) => `<button class="mr-chip${on ? ' on' : ''}" id="${id}" aria-pressed="${on}">${label}</button>`;
  el.scrollTop = 0;
  el.innerHTML = `<div class="screen mr-screen">
    <div class="mr-head"><button class="btn btn-ghost mr-small" id="mp-home">Home</button>
      <div class="mr-chips">${chip('mp-morning', 'Morning', slot === 'morning')}${chip('mp-night', 'Night', slot === 'night')}</div></div>
    <h1 class="tab-title" style="margin:8px 0 10px">${TITLES[slot]}</h1>
    ${slot === 'morning' ? `<div class="mr-chips">${LIMITS.map(n => chip(`mp-l${n}`, `${n} min`, opts.limit === n)).join('')}</div>` : ''}
    <div class="mr-chips">${chip('mp-tired', 'Tired today', opts.tired)}${chip('mp-threw', 'Threw yesterday', opts.threw)}</div>
    ${workout ? `<div class="card mr-lift"><b>${workout.done || workout.rest ? '' : "Today's lift: "}${esc(workout.text)}</b>${workout.why ? `<span>${esc(workout.why)}</span>` : ''}</div>` : ''}
    ${plan.notes.map(n => `<p class="mr-note">${esc(n)}</p>`).join('')}
    <button class="btn btn-primary btn-full mr-done" id="mp-start">Start</button>
    ${plan.sections.map(s => `<p class="section-title mr-st">${esc(s.title)}${s.id === 'must' ? ` · about ${mins(plan.mustSec)}` : ''}</p>
      ${s.id === 'must' && plan.mustSec > plan.limitSec + 30 ? `<p class="mr-note">Your required work alone runs past ${mins(plan.limitSec)}.</p>` : ''}
      ${s.items.map(it => `<div class="mr-item"><span>${esc(it.name)}${it.dose ? `<small>${esc(it.dose)}</small>` : ''}</span><span>${clock(it.est * 1000)}</span></div>`).join('')}`).join('')}
    <p class="mr-note" style="margin-top:16px">${plan.timed ? 'Times are your own averages where you have timed an exercise.' : 'Times are estimates until you time a run.'}</p>
    ${slot === 'morning' ? '<button class="btn btn-ghost btn-full" id="mp-full">Time the full routine instead</button>' : ''}</div>`;
  const on = (id, fn) => el.querySelector(id)?.addEventListener('click', fn);
  on('#mp-home', () => cb.onExit());
  on('#mp-morning', () => planScreen(el, 'morning', cb));
  on('#mp-night', () => planScreen(el, 'night', cb));
  LIMITS.forEach(n => on(`#mp-l${n}`, () => set({ limit: n })));
  on('#mp-tired', () => set({ tired: !opts.tired }));
  on('#mp-threw', () => set({ threw: !opts.threw }));
  const start = p => { const run = newRun(Date.now(), appDayKey(), crypto.randomUUID(), p); if (!p) { const c = chosenSets(runs); run.items.forEach(it => c[it.key] && setSets(it, c[it.key])); } saveLive(run); runScreen(el, run, averageMs(runs), cb); };
  on('#mp-start', () => start(plan));
  on('#mp-full', () => start(null));
}

function runScreen(el, run, avg, cb) {
  acquire();
  el.scrollTop = 0;
  const now = Date.now();
  const cur = run.cur != null ? run.items[run.cur] : null;
  const section = cur && runSections(run).find(s => s.id === cur.section);
  const paused = run.pausedAt != null;
  const laps = (cur && cur.laps) || [];
  el.innerHTML = `
    <div class="screen mr-screen">
      <div class="mr-head"><button class="btn btn-ghost mr-small" id="mr-home">Home</button>
        <div class="mr-total"><span id="mr-total">${clock(totalMs(run, now))}</span><small>total</small></div>
        <button class="btn btn-ghost mr-small" id="mr-finish">Finish</button></div>
      ${cur ? `<div class="card mr-now">
        <div class="mr-sec">${esc(section.title)}</div>
        <h2 class="mr-name">${esc(cur.name)}</h2>
        ${cur.dose ? `<p class="mr-dose">${esc(cur.dose)}</p>` : ''}
        ${stepper(setsOf(cur))}
        <div class="mr-clock${paused ? ' paused' : ''}" id="mr-clock">${clock(itemMs(run, run.cur, now))}</div>
        <p class="mr-avg">${paused ? 'Paused' : avg[cur.key] ? `Usually ${clock(avg[cur.key] * (cur.scale || 1))}` : 'First time'}</p>
        ${laps.length ? `<p class="mr-avg">Sets: ${laps.map(clock).join(', ')}</p>` : ''}
        <button class="btn btn-primary btn-full mr-done" id="mr-done">Done, next</button>
        ${setsOf(cur) > 1 && laps.length < setsOf(cur) - 1 ? `<button class="btn btn-secondary btn-full" id="mr-set" style="margin-top:8px">Set ${laps.length + 1} of ${setsOf(cur)} done</button>` : ''}
        <div class="mr-row"><button class="btn btn-ghost" id="mr-pause">${paused ? 'Resume' : 'Pause'}</button><button class="btn btn-ghost" id="mr-skip">Skip</button></div>
      </div>` : `<div class="card mr-now"><h2 class="mr-name">That's everything</h2><p class="mr-dose">Tap Finish to save your times.</p></div>`}
      ${runSections(run).map(s => `<p class="section-title mr-st">${esc(s.title)}</p>${run.items.map((it, i) => it.section !== s.id ? '' :
        `<div class="mr-line"><button class="mr-item ${i === run.cur ? 'cur' : it.status || ''}" data-i="${i}"><span>${esc(it.name)}</span><span>${it.status === 'skip' ? 'skipped' : it.status === 'done' ? (it.ms ? clock(it.ms) : 'done') : i === run.cur ? 'now' : ''}</span></button>
          <button class="mr-edit" data-edit="${i}" aria-label="${it.status === 'done' ? 'Edit' : 'Add time for'} ${esc(it.name)}">${it.status === 'done' ? 'Edit' : '+ Time'}</button></div>`).join('')}`).join('')}
      <button class="btn btn-ghost btn-full mr-discard" id="mr-discard">Discard this run</button>
    </div>`;
  const root = el.querySelector('.mr-screen');
  const timer = setInterval(() => {
    if (!root.isConnected) { clearInterval(timer); return; }
    const t = Date.now();
    root.querySelector('#mr-total').textContent = clock(totalMs(run, t));
    if (run.cur != null) root.querySelector('#mr-clock').textContent = clock(itemMs(run, run.cur, t));
  }, 500);
  const step = fn => { clearInterval(timer); fn(Date.now()); haptic('tap'); saveLive(run); runScreen(el, run, avg, cb); };
  const on = (id, fn) => root.querySelector(id)?.addEventListener('click', fn);
  on('#mr-done', () => step(t => markRun(run, t, 'done')));
  on('#mr-skip', () => step(t => markRun(run, t, 'skip')));
  on('#mr-pause', () => step(t => (run.pausedAt != null ? resumeRun(run, t) : pauseRun(run, t))));
  on('#mr-set', () => step(t => markSet(run, t)));
  root.querySelectorAll('.mr-now [data-step]').forEach(b => b.addEventListener('click', () => step(() => {
    const n = Math.max(laps.length + 1, setsOf(cur) + Number(b.dataset.step));
    if (n <= MAX_SETS) { setSets(cur, n); cur.picked = true; }
  })));
  root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.edit);
    editSheet(run.items[i], i === run.cur ? itemMs(run, i, Date.now()) : run.items[i].ms, avg, change => { if (change) step(t => editItem(run, t, i, change)); });
  }));
  root.querySelectorAll('.mr-item').forEach(b => b.addEventListener('click', () => step(t => jumpRun(run, t, Number(b.dataset.i)))));
  on('#mr-home', () => { clearInterval(timer); cb.onExit(); });
  on('#mr-discard', async () => {
    if (!(await confirmSheet({ title: 'Discard this run?', body: 'The times from this run will be lost.', confirmLabel: 'Discard', danger: true }))) return;
    clearInterval(timer); saveLive(null); release(); cb.onExit();
  });
  on('#mr-finish', async () => {
    if (!doneItems(run).length) { toast('Mark at least one exercise done first.'); return; }
    const left = run.items.filter(it => it.status == null).length;
    if (left && !(await confirmSheet({ title: 'Finish the routine?', body: `${doneItems(run).length} done. The ${left} you didn't mark count as not done.`, confirmLabel: 'Finish' }))) return;
    clearInterval(timer);
    finishRun(run, Date.now());
    await setSetting(RUNS_KEY, [...(await getMorningRuns()).filter(r => r.id !== run.id), run]);
    saveLive(null);
    release();
    await cb.onDone(runAsSession(run));
    await cb.onExit();
    showMorningSummary(run, cb.onExit, cb.onDone);
  });
}

const stepper = n => `<div class="mr-sets"><button class="mr-chip" data-step="-1" aria-label="One set less">−</button><span><b data-n>${Number(n) || 1}</b> ${n === 1 ? 'set' : 'sets'}</span><button class="mr-chip" data-step="1" aria-label="One set more">+</button></div>`;

// Type in what the timer missed: done or not, minutes and seconds, sets.
function editSheet(it, ms, avg, onClose) {
  const overlay = document.getElementById('modal-overlay');
  const sec = Math.floor(ms / 1000);
  let sets = setsOf(it);
  const usual = avg[it.key] ? ` You usually take ${clock(avg[it.key] * (it.scale || 1))}.` : '';
  overlay.classList.remove('hidden');
  overlay.innerHTML = `<div class="modal-sheet">
    <h2 class="modal-title" style="margin-bottom:2px">${esc(it.name)}</h2>
    <p class="settings-hint">Total time for all sets. Leave it empty if you don't know.${usual}</p>
    <div class="rd-num-row" style="margin:14px 0"><span>Time</span><span class="rd-hm"><input type="number" inputmode="numeric" min="0" max="180" class="input" id="me-m" value="${sec ? Math.floor(sec / 60) : ''}" placeholder="0" aria-label="Minutes"><span>min</span><input type="number" inputmode="numeric" min="0" max="59" class="input" id="me-s" value="${sec ? sec % 60 : ''}" placeholder="0" aria-label="Seconds"><span>sec</span></span></div>
    <div id="me-sets">${stepper(sets)}</div>
    <button class="btn btn-primary btn-full" id="me-save" style="margin-top:16px">Save as done</button>
    ${it.status === 'done' ? '<button class="btn btn-ghost btn-full" id="me-undo" style="margin-top:8px">I did not do this one</button>' : ''}
    <button class="btn btn-ghost btn-full" id="me-cancel" style="margin-top:8px">Cancel</button></div>`;
  const close = change => { overlay.classList.add('hidden'); overlay.innerHTML = ''; onClose(change); };
  const box = overlay.querySelector('#me-sets');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    sets = Math.min(MAX_SETS, Math.max(1, sets + Number(b.dataset.step)));
    box.innerHTML = stepper(sets);
  });
  overlay.querySelector('#me-save').addEventListener('click', () => {
    const m = Number(overlay.querySelector('#me-m').value || 0), s = Number(overlay.querySelector('#me-s').value || 0);
    if (!(m >= 0 && m <= 180 && s >= 0 && s < 60)) { toast('Check the time: seconds go up to 59.'); return; }
    close({ done: true, ms: (m * 60 + s) * 1000, sets });
  });
  overlay.querySelector('#me-undo')?.addEventListener('click', () => close({ done: false }));
  overlay.querySelector('#me-cancel').addEventListener('click', () => close(null));
}

// onTick(session): tick the checklists again after an edit adds something.
export function showMorningSummary(run, onChange, onTick) {
  const overlay = document.getElementById('modal-overlay');
  const row = (it, i) => `<button class="mr-sumrow" data-edit="${i}"><span>${esc(it.name)}${it.status === 'done' && setsText(it) ? `<small>${esc(setsText(it))}</small>` : ''}</span><span>${it.status !== 'done' ? '+ Time' : it.ms ? clock(it.ms) : 'done'}</span></button>`;
  overlay.classList.remove('hidden');
  overlay.innerHTML = `<div class="modal-sheet">
    <h2 class="modal-title" style="margin-bottom:2px">${run.slot === 'night' ? 'Night' : 'Morning'} routine</h2>
    <p class="settings-hint">${esc(run.date)} · ${clock(totalMs(run, run.finishedAt))} total · ${doneItems(run).length} exercises</p>
    <p class="settings-hint">Did one but skipped it in the timer, or a time is off? Tap it to fix it.</p>
    ${sectionTimes(run).filter(s => s.ms > 0 || s.done).map(s => `<div class="mr-sumsec"><b>${esc(s.title)}</b><b>${clock(s.ms)}</b></div>
      ${run.items.map((it, i) => (it.section === s.id && it.status === 'done' ? row(it, i) : '')).join('')}`).join('')}
    ${run.items.some(it => it.status !== 'done') ? `<div class="mr-sumsec"><b>Not marked done</b></div>${run.items.map((it, i) => (it.status !== 'done' ? row(it, i) : '')).join('')}` : ''}
    <button class="btn btn-primary btn-full" id="mr-close" style="margin-top:16px">Close</button>
    <button class="btn btn-ghost btn-full" id="mr-del" style="margin-top:8px;color:var(--danger)">Delete this run</button></div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  overlay.querySelector('#mr-close').addEventListener('click', close);
  overlay.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.edit);
    const runs = await getMorningRuns();
    editSheet(run.items[i], run.items[i].ms, averageMs(runs.filter(r => r.id !== run.id)), async change => {
      if (change) {
        editItem(run, Date.now(), i, change);
        await setSetting(RUNS_KEY, runs.map(r => (r.id === run.id ? run : r)));
        if (change.done && onTick) await onTick(runAsSession(run));
        if (onChange) await onChange();
      }
      showMorningSummary(run, onChange, onTick);
    });
  }));
  overlay.querySelector('#mr-del').addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Delete this run?', body: 'Its times are removed. PT ticks stay.', confirmLabel: 'Delete', danger: true }))) return;
    await setSetting(RUNS_KEY, (await getMorningRuns()).filter(r => r.id !== run.id));
    close();
    if (onChange) onChange();
  });
}
