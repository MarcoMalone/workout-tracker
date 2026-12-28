// Morning routine: the home card, the one-exercise-at-a-time timer, and the summary.
import { getSetting, setSetting } from './db.js';
import { MORNING_SECTIONS, newRun, itemMs, totalMs, pauseRun, resumeRun, markRun, jumpRun, finishRun, doneItems, runAsSession, averageMs, sectionTimes, clock } from './morning.js';
import { appDayKey } from './appday.js';
import { haptic } from './haptics.js';
import { acquire, release } from './wakelock.js';
import { toast, confirmSheet } from './ui-feedback.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LIVE_KEY = 'morningRun';
const RUNS_KEY = 'routineRuns';

// Runs can come in through a restored backup, so only well-formed ones are used.
const validRun = r => r && typeof r.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(r.startedAt) && Number.isFinite(r.finishedAt) && Array.isArray(r.items);
export const getMorningRuns = async () => { const runs = await getSetting(RUNS_KEY); return Array.isArray(runs) ? runs.filter(validRun) : []; };
function loadLive() {
  try { const r = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null'); return r && Array.isArray(r.items) ? r : null; } catch (e) { return null; }
}
function saveLive(run) {
  try { run ? localStorage.setItem(LIVE_KEY, JSON.stringify(run)) : localStorage.removeItem(LIVE_KEY); } catch (e) {}
}

// onDone(session): tick the PT checklists. onExit(): go back to the Log home.
export async function renderMorningCard(box, el, { onDone, onExit }) {
  if (!box) return;
  const live = loadLive();
  const last = (await getMorningRuns()).slice().sort((a, b) => b.startedAt - a.startedAt)[0];
  const sub = live ? `In progress · ${doneItems(live).length} done`
    : last ? `Last time: ${clock(totalMs(last, last.finishedAt))} · ${doneItems(last).length} exercises` : 'Times each exercise as you go';
  box.innerHTML = `<div class="card mr-card"><div><span class="rd-label">Morning routine</span><span class="rd-sub">${esc(sub)}</span></div>
    <div class="mr-card-btns">${last && !live ? '<button class="btn btn-ghost rd-btn" id="mr-last">Times</button>' : ''}<button class="btn btn-primary rd-btn" id="mr-start">${live ? 'Resume' : 'Start'}</button></div></div>`;
  box.querySelector('#mr-last')?.addEventListener('click', () => showMorningSummary(last, onExit));
  box.querySelector('#mr-start').addEventListener('click', async () => {
    const now = Date.now();
    const run = loadLive() || newRun(now, appDayKey(), crypto.randomUUID());
    saveLive(run);
    runScreen(el, run, averageMs(await getMorningRuns()), { onDone, onExit });
  });
}

function runScreen(el, run, avg, cb) {
  acquire();
  el.scrollTop = 0;
  const now = Date.now();
  const cur = run.cur != null ? run.items[run.cur] : null;
  const section = cur && MORNING_SECTIONS.find(s => s.id === cur.section);
  const paused = run.pausedAt != null;
  el.innerHTML = `
    <div class="screen mr-screen">
      <div class="mr-head"><button class="btn btn-ghost mr-small" id="mr-home">Home</button>
        <div class="mr-total"><span id="mr-total">${clock(totalMs(run, now))}</span><small>total</small></div>
        <button class="btn btn-ghost mr-small" id="mr-finish">Finish</button></div>
      ${cur ? `<div class="card mr-now">
        <div class="mr-sec">${esc(section.title)}</div>
        <h2 class="mr-name">${esc(cur.name)}</h2>
        ${cur.dose ? `<p class="mr-dose">${esc(cur.dose)}</p>` : ''}
        <div class="mr-clock${paused ? ' paused' : ''}" id="mr-clock">${clock(itemMs(run, run.cur, now))}</div>
        <p class="mr-avg">${paused ? 'Paused' : avg[cur.key] ? `Usually ${clock(avg[cur.key])}` : 'First time'}</p>
        <button class="btn btn-primary btn-full mr-done" id="mr-done">Done, next</button>
        <div class="mr-row"><button class="btn btn-ghost" id="mr-pause">${paused ? 'Resume' : 'Pause'}</button><button class="btn btn-ghost" id="mr-skip">Skip</button></div>
      </div>` : `<div class="card mr-now"><h2 class="mr-name">That's everything</h2><p class="mr-dose">Tap Finish to save your times.</p></div>`}
      ${MORNING_SECTIONS.map(s => `<p class="section-title mr-st">${esc(s.title)}</p>${run.items.map((it, i) => it.section !== s.id ? '' :
        `<button class="mr-item ${i === run.cur ? 'cur' : it.status || ''}" data-i="${i}"><span>${esc(it.name)}</span><span>${it.status === 'skip' ? 'skipped' : it.status === 'done' ? clock(it.ms) : i === run.cur ? 'now' : ''}</span></button>`).join('')}`).join('')}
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
    showMorningSummary(run, cb.onExit);
  });
}

export function showMorningSummary(run, onChange) {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `<div class="modal-sheet">
    <h2 class="modal-title" style="margin-bottom:2px">Morning routine</h2>
    <p class="settings-hint">${esc(run.date)} · ${clock(totalMs(run, run.finishedAt))} total · ${doneItems(run).length} exercises</p>
    ${sectionTimes(run).filter(s => s.ms > 0 || s.done).map(s => `<div class="mr-sumsec"><b>${esc(s.title)}</b><b>${clock(s.ms)}</b></div>
      ${run.items.filter(it => it.section === s.id && it.status === 'done').map(it => `<div class="mr-sumrow"><span>${esc(it.name)}</span><span>${clock(it.ms)}</span></div>`).join('')}`).join('')}
    <button class="btn btn-primary btn-full" id="mr-close" style="margin-top:16px">Close</button>
    <button class="btn btn-ghost btn-full" id="mr-del" style="margin-top:8px;color:var(--danger)">Delete this run</button></div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  overlay.querySelector('#mr-close').addEventListener('click', close);
  overlay.querySelector('#mr-del').addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Delete this run?', body: 'Its times are removed. PT ticks stay.', confirmLabel: 'Delete', danger: true }))) return;
    await setSetting(RUNS_KEY, (await getMorningRuns()).filter(r => r.id !== run.id));
    close();
    if (onChange) onChange();
  });
}
