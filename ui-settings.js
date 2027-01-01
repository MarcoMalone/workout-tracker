import { getSetting, setSetting, getExercises, addExercise, deleteExercise, getTemplates, addTemplate, deleteTemplate, getAllSessions, getRunLogs, exportAllData, importAllData, backupSummary, getExerciseUsageCounts, mergeExercises } from './db.js';
import { showHelpCenter } from './ui-help.js';
import { showMessages } from './ui-messages.js';
import { showPasteTemplateModal } from './template-import.js';
import { buildVariationExercises, deriveVariationGroup, VARIATION_PRESETS } from './variations.js';
import { toGroups, fromGroups, unlinkGroup } from './template-reorder.js';
import { enableReorderDrag } from './reorder-drag.js';
import { icon } from './icons.js';
import { beginStravaConnect, isStravaConnected, disconnectStrava, redeemStravaCode } from './strava-client.js';
import { runStravaSync } from './ui-strava.js';
import { toast, showToast, confirmSheet } from './ui-feedback.js';
import { APP_VERSION, CHANGELOG } from './version.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function lastBackupLabel() {
  let ts = 0;
  try { ts = Number(localStorage.getItem('lastBackup')) || 0; } catch (e) { ts = 0; }
  if (!ts) return `${icon('warning', 13)} No backup yet — export one to keep your data safe.`;
  const days = Math.floor((Date.now() - ts) / 86400000);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  return `Last backup: ${when}.`;
}
function refreshLastBackup(el) {
  const n = el.querySelector('#last-backup');
  if (n) n.innerHTML = lastBackupLabel();
}

const COLLAPSE_LIMIT = 3;
let exLibExpanded = false;
let tplLibExpanded = false;

// Hide rows beyond the limit (kept in the DOM so their inputs still save) and
// append a Show all / Show fewer toggle. Used for the editable checklists.
function collapseRows(container, rowSelector, limit = COLLAPSE_LIMIT) {
  const rows = container.querySelectorAll(rowSelector);
  if (rows.length <= limit) return;
  rows.forEach((r, i) => { if (i >= limit) r.style.display = 'none'; });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'collapse-toggle';
  let expanded = false;
  const label = () => { btn.innerHTML = expanded ? `Show fewer ${icon('chevronUp', 13)}` : `Show all ${rows.length} ${icon('chevronDown', 13)}`; };
  btn.addEventListener('click', () => {
    expanded = !expanded;
    rows.forEach((r, i) => { if (i >= limit) r.style.display = expanded ? '' : 'none'; });
    label();
  });
  label();
  container.appendChild(btn);
}

// Wire a localStorage-backed on/off switch. `defaultOn` sets the value used when
// the key was never written (only the opposite string flips it).
function wirePrefToggle(el, id, key, defaultOn) {
  const btn = el.querySelector('#' + id);
  if (!btn) return;
  const isOn = () => defaultOn ? localStorage.getItem(key) !== 'off' : localStorage.getItem(key) === 'on';
  const paint = () => { btn.classList.toggle('on', isOn()); btn.setAttribute('aria-checked', String(isOn())); };
  paint();
  btn.addEventListener('click', () => {
    localStorage.setItem(key, isOn() ? 'off' : 'on');
    paint();
  });
}

// iOS-PWA fallback: paste the connection code shown by the Strava callback page.
function showStravaPaste(onDone) {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <h2 class="modal-title" style="margin-bottom:0">Paste connection code</h2>
        <button class="modal-dismiss-btn" id="sp-x" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>
      <p class="settings-hint" style="margin-bottom:10px">After you approve on Strava, it shows a code. Tap <b>Copy code</b> there, come back here, and paste it below.</p>
      <textarea class="input" id="sp-code" rows="4" placeholder="Paste the code from Strava" style="font-family:ui-monospace,monospace;font-size:13px;word-break:break-all"></textarea>
      <button class="btn btn-primary btn-full" id="sp-go" style="margin-top:12px">Connect</button>
    </div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  overlay.querySelector('#sp-x').addEventListener('click', close);
  overlay.querySelector('#sp-go').addEventListener('click', async () => {
    try {
      const r = await redeemStravaCode(overlay.querySelector('#sp-code').value);
      close();
      showToast(r.athlete ? `Connected as ${r.athlete}` : 'Strava connected');
      if (typeof onDone === 'function') await onDone();
    } catch (e) {
      toast(e.code === 'state_mismatch'
        ? 'That code was from a different connect attempt. Tap Connect Strava again, then paste the new code.'
        : 'That code isn\'t valid. Copy the whole code from the Strava page and try again.', { type: 'error', duration: 5500 });
    }
  });
}

export async function renderSettingsTab(el) {
  const [apiKey, healthCtx, preCL, postCL, stravaConnected, stravaAthlete] = await Promise.all([
    getSetting('anthropicApiKey'), getSetting('healthContext'),
    getSetting('preChecklist'), getSetting('postChecklist'),
    isStravaConnected(), getSetting('stravaAthlete')
  ]);
  el.innerHTML = `
    <div class="screen">
      <h1 class="tab-title">Settings</h1>

      <button class="btn btn-ghost btn-full" id="open-help-center" style="margin-bottom:8px">${icon('helpQuestion', 16)} Help Center &amp; FAQ</button>
      <button class="btn btn-ghost btn-full" id="send-feedback" style="margin-bottom:18px">${icon('mail', 16)} Ask Marco or suggest a feature</button>

      <p class="section-title">Coach</p>
      <div class="settings-group card">
        <label class="settings-label">Anthropic API Key</label>
        <input type="password" class="input" id="api-key-input" value="${esc(apiKey)}" placeholder="sk-ant-...">
        <p class="settings-hint" style="margin-top:8px">Only for the optional AI coach. When you ask it something, your workout details and question go to Anthropic using this key. Stored only on this device; never included in a backup. To get one: sign in at platform.claude.com, buy a small amount of credit, open API keys, tap Create key, and paste it here. Each person uses their own key.</p>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn btn-secondary settings-save-btn" id="save-api-key" style="flex:1;margin:0">Save Key</button>
          <button class="btn btn-ghost" id="clear-api-key" style="flex:1">Clear</button>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn btn-ghost" id="show-api-key" style="flex:1">Show</button>
          <button class="btn btn-ghost" id="copy-api-key" style="flex:1">Copy key</button>
        </div>
      </div>

      <p class="section-title">Strava</p>
      <div class="settings-group card" id="strava-card">
        ${stravaConnected
          ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
               <span class="settings-label" style="margin:0">${icon('run', 16)} Connected${stravaAthlete ? ` as ${esc(stravaAthlete)}` : ''}</span>
               <button class="btn btn-ghost" id="strava-disconnect" style="min-height:36px">Disconnect</button>
             </div>
             <div style="display:flex;gap:8px;margin-top:10px">
               <button class="btn btn-secondary" id="strava-sync" style="flex:1;margin:0">${icon('reset', 15)} Sync now</button>
               <button class="btn btn-ghost" id="strava-backfill" style="flex:1">Import history</button>
             </div>
             <p class="settings-hint" style="margin-top:8px">Your Garmin runs and walks flow in through Strava. "Sync now" pulls anything new; "Import history" backfills your past activities (first time).</p>`
          : `<button class="btn btn-primary btn-full" id="strava-connect">${icon('run', 16)} Connect Strava</button>
             <button class="btn btn-ghost btn-full" id="strava-paste" style="margin-top:8px">Paste connection code</button>
             <p class="settings-hint" style="margin-top:8px">Pull your runs and walks (with pace, HR, cadence, splits) straight from Strava — no manual entry. Read-only access to your activities. On iPhone, after you approve on Strava, copy the code it shows and paste it here.</p>`}
      </div>

      <details class="settings-collapsible">
        <summary class="section-title" style="margin-top:20px">Coach Profile <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <div class="settings-group card">
          <label class="settings-label">Your system prompt — shapes every coaching response</label>
          <p class="settings-hint">Include your sport, injury history, current PT stage, and goals. This is injected into every Coach request so the AI knows who it's talking to.</p>
          <textarea class="input" id="health-ctx" rows="7" placeholder="e.g. Recreational baseball player (pitcher). Managing right hip and groin issues — in PT for hip IR and VMO strengthening. Priority: stay active without aggravating hip. Flag any exercise that risks hip impingement or groin strain.">${esc(healthCtx)}</textarea>
          <button class="btn btn-secondary settings-save-btn" id="save-health-ctx">Save</button>
        </div>
      </details>

      <details class="settings-collapsible">
        <summary class="section-title" style="margin-top:20px">Checklists <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <div class="settings-group card">
          <label class="settings-label">Pre-Workout Items</label>
          <div id="pre-cl-list"></div>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn btn-ghost" id="add-pre-item" style="flex:1;min-width:100px">+ Add item</button>
            <button class="btn btn-ghost" id="reset-pre-cl" style="flex:1;min-width:100px;color:var(--text-3)">${icon('reset', 14)} Reset defaults</button>
          </div>
          <button class="btn btn-secondary settings-save-btn" id="save-pre-cl" style="margin-top:8px">Save</button>
        </div>
        <div class="settings-group card">
          <label class="settings-label">Post-Workout Items</label>
          <div id="post-cl-list"></div>
          <button class="btn btn-ghost" id="add-post-item">+ Add item</button>
          <button class="btn btn-secondary settings-save-btn" id="save-post-cl" style="margin-top:8px">Save</button>
        </div>
      </details>

      <details class="settings-collapsible">
        <summary class="section-title" style="margin-top:20px">Exercise Library <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <div class="settings-group card" id="exercise-library"></div>
        <button class="btn btn-ghost btn-full" id="add-exercise-btn" style="margin-top:8px">+ Add Exercise</button>
        <button class="btn btn-ghost btn-full" id="merge-exercises-btn" style="margin-top:8px">${icon('swap', 15)} Merge duplicate exercises</button>
        <p class="settings-hint" style="margin-top:6px">Combine two exercises that are really the same (e.g. a coach-built "Cable Row" and your "Seated Cable Rows") so their history and charts merge.</p>
        <button class="btn btn-ghost btn-full" id="group-var-btn" style="margin-top:8px">${icon('rotate', 15)} Group exercise variations</button>
        <p class="settings-hint" style="margin-top:6px">Link existing exercises that are variations of one movement (e.g. close / neutral / wide grip) so you can drop them into a workout as a rotation.</p>
      </details>

      <details class="settings-collapsible">
        <summary class="section-title" style="margin-top:20px">Workout Templates <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <div class="settings-group card" id="template-library"></div>
        <button class="btn btn-ghost btn-full" id="add-template-btn" style="margin-top:8px">+ New Template</button>
        <button class="btn btn-ghost btn-full" id="paste-template-btn" style="margin-top:8px">Add from my notes</button>
      </details>

      <p class="section-title" style="margin-top:20px">Appearance</p>
      <div class="settings-group card">
        <label class="settings-label">Theme</label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn btn-secondary" id="theme-dark-btn" style="flex:1">Dark</button>
          <button class="btn btn-secondary" id="theme-light-btn" style="flex:1">Light</button>
        </div>
      </div>

      <p class="section-title" style="margin-top:20px">Workout feel</p>
      <div class="settings-group card">
        <div class="pref-row">
          <div class="pref-text"><span class="settings-label" style="margin:0">Keep screen on</span><p class="settings-hint" style="margin:2px 0 0">Stops your phone sleeping during a workout.</p></div>
          <button class="pref-toggle" id="pref-keepScreenOn" role="switch" aria-label="Keep screen on"></button>
        </div>
        <div class="pref-row">
          <div class="pref-text"><span class="settings-label" style="margin:0">Haptic feedback</span><p class="settings-hint" style="margin:2px 0 0">Buzz when you log a set and when rest ends (Android; iOS is silent).</p></div>
          <button class="pref-toggle" id="pref-haptics" role="switch" aria-label="Haptic feedback"></button>
        </div>
        <div class="pref-row">
          <div class="pref-text"><span class="settings-label" style="margin:0">Auto rest timer</span><p class="settings-hint" style="margin:2px 0 0">Start a rest countdown automatically when you check off a set.</p></div>
          <button class="pref-toggle" id="pref-restTimer" role="switch" aria-label="Auto rest timer"></button>
        </div>
        <div class="pref-row">
          <div class="pref-text"><span class="settings-label" style="margin:0">Rest-timer beep</span><p class="settings-hint" style="margin:2px 0 0">Play a short beep when the rest timer hits zero.</p></div>
          <button class="pref-toggle" id="pref-restBeep" role="switch" aria-label="Rest-timer beep"></button>
        </div>
      </div>

      <p class="section-title" style="margin-top:20px">Data & Privacy</p>
      <div class="settings-group card">
        <p class="settings-hint"><b style="color:var(--text)">Your workouts stay on this phone.</b> There is no account, and nobody else can see them. Two things are sent only when you use them: the optional AI coach sends what you ask to Anthropic with your own key, and “Ask Marco” sends your name and message to Marco’s private inbox. If you clear your browser or lose the phone, your data is gone unless you've exported a backup.</p>
        <p class="settings-hint" id="last-backup" style="margin-top:6px"></p>
        <button class="btn btn-secondary btn-full" id="export-json-btn">${icon('download', 16)} Export Backup (JSON)</button>
        <button class="btn btn-ghost btn-full" id="restore-json-btn" style="margin-top:8px">${icon('upload', 16)} Restore from Backup</button>
        <input type="file" id="json-file-input" accept="application/json,.json" class="hidden">
        <div style="height:1px;background:var(--border);margin:12px 0"></div>
        <button class="btn btn-ghost btn-full" id="import-csv-btn">Import from Google Sheets (CSV)</button>
        <input type="file" id="csv-file-input" accept=".csv,text/csv" class="hidden">
      </div>

      <details class="settings-collapsible" open>
        <summary class="section-title" style="margin-top:20px">About <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <div class="settings-group card">
          <p class="settings-label" style="margin:0">Workout Tracker <span style="color:var(--text-3);font-weight:700">v${esc(APP_VERSION)}</span></p>
          <p class="settings-hint" style="margin:4px 0 12px">A private training log that keeps your workouts on your phone. No accounts.</p>
          <p class="section-title" style="margin-bottom:6px">What's new</p>
          ${CHANGELOG.slice(0, 3).map(c => `<div class="changelog-entry"><span class="changelog-v">v${esc(c.v)} · ${esc(c.date)}</span><ul class="whatsnew-list">${c.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}
        </div>
      </details>
    </div>
  `;

  el.querySelector('#open-help-center').addEventListener('click', () => showHelpCenter());
  el.querySelector('#send-feedback').addEventListener('click', () => showMessages());

  wirePrefToggle(el, 'pref-keepScreenOn', 'keepScreenOn', true);
  wirePrefToggle(el, 'pref-haptics', 'haptics', true);
  wirePrefToggle(el, 'pref-restTimer', 'restTimer', true);
  wirePrefToggle(el, 'pref-restBeep', 'restBeep', false);
  el.querySelector('#paste-template-btn').addEventListener('click', () => showPasteTemplateModal(async r => {
    await renderTemplateLibrary(el.querySelector('#template-library'), el);
    await renderExerciseLibrary(el.querySelector('#exercise-library'), el);
    showToast(r.count > 1 ? `${r.count} workouts added` : 'Workout added');
  }));
  el.querySelector('#save-api-key').addEventListener('click', async () => {
    await setSetting('anthropicApiKey', el.querySelector('#api-key-input').value.trim());
    showToast('API key saved');
  });
  el.querySelector('#show-api-key').addEventListener('click', () => {
    const inp = el.querySelector('#api-key-input');
    const btn = el.querySelector('#show-api-key');
    const reveal = inp.type === 'password';
    inp.type = reveal ? 'text' : 'password';
    btn.textContent = reveal ? 'Hide' : 'Show';
  });
  el.querySelector('#copy-api-key').addEventListener('click', async () => {
    const v = el.querySelector('#api-key-input').value.trim();
    if (!v) { toast('No key is saved on this device — you\'ll need to paste a new one.'); return; }
    try { await navigator.clipboard.writeText(v); showToast('Key copied to clipboard'); }
    catch { toast('Copy blocked — tap Show and copy it by hand.', { type: 'error' }); }
  });
  el.querySelector('#clear-api-key').addEventListener('click', async () => {
    await setSetting('anthropicApiKey', '');
    el.querySelector('#api-key-input').value = '';
    toast('API key cleared');
  });
  el.querySelector('#strava-connect')?.addEventListener('click', () => beginStravaConnect());
  el.querySelector('#strava-paste')?.addEventListener('click', () => showStravaPaste(() => renderSettingsTab(el)));
  el.querySelector('#strava-sync')?.addEventListener('click', () => runStravaSync(() => renderSettingsTab(el), { backfill: false }));
  el.querySelector('#strava-backfill')?.addEventListener('click', () => runStravaSync(() => renderSettingsTab(el), { backfill: true }));
  el.querySelector('#strava-disconnect')?.addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Disconnect Strava?', body: 'The app will stop pulling your Strava activities until you reconnect. Your already-imported runs and walks stay.', confirmLabel: 'Disconnect', danger: true }))) return;
    await disconnectStrava();
    await renderSettingsTab(el);
  });
  refreshLastBackup(el);
  el.querySelector('#save-health-ctx').addEventListener('click', async () => {
    await setSetting('healthContext', el.querySelector('#health-ctx').value);
    showToast('Health notes saved');
  });

  // Checklist editor
  const PRE_DEFAULTS = [
    'Dynamic warm-up done? (arm circles, leg swings — 5 min)',
    'Joints feel okay? (no unusual pain)',
    'Hydrated?',
    'Any new soreness since last session?'
  ];
  const preItems = preCL ?? [...PRE_DEFAULTS];
  renderChecklistEditor(el.querySelector('#pre-cl-list'), preItems, 'pre');
  el.querySelector('#add-pre-item').addEventListener('click', () => {
    preItems.push('New item');
    renderChecklistEditor(el.querySelector('#pre-cl-list'), preItems, 'pre');
  });
  el.querySelector('#save-pre-cl').addEventListener('click', async () => {
    const inputs = el.querySelector('#pre-cl-list').querySelectorAll('.cl-item-input');
    const items = Array.from(inputs).map(i => i.value).filter(Boolean);
    await setSetting('preChecklist', items);
    showToast('Checklist saved');
  });
  el.querySelector('#reset-pre-cl').addEventListener('click', () => {
    preItems.length = 0;
    PRE_DEFAULTS.forEach(d => preItems.push(d));
    renderChecklistEditor(el.querySelector('#pre-cl-list'), preItems, 'pre');
    showToast('Reset to defaults — tap Save to keep');
  });

  const postItems = postCL ?? ['Rate your session (1–5)?','Cool-down done?','Any new soreness?'];
  renderChecklistEditor(el.querySelector('#post-cl-list'), postItems, 'post');
  el.querySelector('#add-post-item').addEventListener('click', () => {
    postItems.push('New item');
    renderChecklistEditor(el.querySelector('#post-cl-list'), postItems, 'post');
  });
  el.querySelector('#save-post-cl').addEventListener('click', async () => {
    const inputs = el.querySelectorAll('#post-cl-list .cl-item-input');
    const items = Array.from(inputs).map(i => i.value).filter(Boolean);
    await setSetting('postChecklist', items);
    showToast('Post-checklist saved');
  });

  // Exercise library
  await renderExerciseLibrary(el.querySelector('#exercise-library'), el);
  el.querySelector('#add-exercise-btn').addEventListener('click', () => showExerciseForm(el, null));
  el.querySelector('#merge-exercises-btn').addEventListener('click', () => showMergeExercises(el));
  el.querySelector('#group-var-btn').addEventListener('click', () => showGroupVariations(el));

  // Template library
  await renderTemplateLibrary(el.querySelector('#template-library'), el);
  el.querySelector('#add-template-btn').addEventListener('click', () => showTemplateEditor(el, null));

  // Export — full snapshot of every store (API key excluded by exportAllData)
  el.querySelector('#export-json-btn').addEventListener('click', async () => {
    const data = await exportAllData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `workout-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    try { localStorage.setItem('lastBackup', String(Date.now())); } catch (e) {}
    refreshLastBackup(el);
    showToast('Backup exported');
  });

  // Restore from a JSON backup
  el.querySelector('#restore-json-btn').addEventListener('click', () => el.querySelector('#json-file-input').click());
  el.querySelector('#json-file-input').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); }
    catch { toast('That file is not valid JSON.', { type: 'error' }); e.target.value = ''; return; }
    const sum = backupSummary(data);
    if (!(await confirmSheet({ title: 'Restore from backup?', body: `This file has ${sum.workouts} workouts, ${sum.templates} templates, ${sum.exercises} exercises, ${sum.runs} runs and ${sum.walks} walks. Entries with matching IDs are overwritten; nothing already on this device is deleted.`, confirmLabel: 'Restore', danger: true }))) { e.target.value = ''; return; }
    try {
      const counts = await importAllData(data);
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      showToast(`Restored ${total} records`);
      await renderSettingsTab(el);
    } catch (err) {
      toast(err.message || 'Restore failed.', { type: 'error' });
    }
    e.target.value = '';
  });

  el.querySelector('#import-csv-btn').addEventListener('click', () => el.querySelector('#csv-file-input').click());
  el.querySelector('#csv-file-input').addEventListener('change', async e => {
    const { importCSV } = await import('./onboarding.js');
    await importCSV(e.target.files[0], el);
  });

  const applyTheme = (theme) => {
    localStorage.setItem('theme', theme);
    document.body.classList.toggle('light', theme === 'light');
    el.querySelector('#theme-dark-btn').style.borderColor = theme === 'dark' ? 'var(--blue)' : '';
    el.querySelector('#theme-light-btn').style.borderColor = theme === 'light' ? 'var(--blue)' : '';
  };
  const currentTheme = localStorage.getItem('theme') || 'dark';
  el.querySelector('#theme-dark-btn').style.borderColor = currentTheme === 'dark' ? 'var(--blue)' : '';
  el.querySelector('#theme-light-btn').style.borderColor = currentTheme === 'light' ? 'var(--blue)' : '';
  el.querySelector('#theme-dark-btn').addEventListener('click', () => applyTheme('dark'));
  el.querySelector('#theme-light-btn').addEventListener('click', () => applyTheme('light'));
}

function renderChecklistEditor(container, items, prefix) {
  container.innerHTML = items.map((item, i) =>
    `<div class="cl-row"><input class="input cl-item-input" value="${esc(item)}" data-idx="${i}"><button class="cl-remove-btn" data-idx="${i}" title="Remove">&times;</button></div>`
  ).join('');
  container.querySelectorAll('.cl-remove-btn').forEach(btn => {
    btn.addEventListener('click', () => { items.splice(Number(btn.dataset.idx), 1); renderChecklistEditor(container, items, prefix); });
  });
  collapseRows(container, '.cl-row');
}

async function renderExerciseLibrary(container, el) {
  const exercises = await getExercises();
  if (exercises.length === 0) { container.innerHTML = '<p style="color:var(--text-3);padding:12px">No exercises yet</p>'; return; }
  const shown = exLibExpanded ? exercises : exercises.slice(0, COLLAPSE_LIMIT);
  const rowHtml = ex => `<div class="lib-row"><span>${esc(ex.name)}${(ex.custom === true || !String(ex.id || '').startsWith('ex-')) ? ' <span class="custom-tag">custom</span>' : ''}${ex.isUnilateral ? ' <span class="uni-tag">per side</span>' : ''}${ex.variationGroupId ? ` <span class="var-tag">variation${ex.variationBase ? ' · ' + esc(ex.variationBase) : ''}</span>` : ''} <span class="template-tag tag-${esc(ex.bodyPartGroup)}">${esc(ex.bodyPartGroup)}</span></span><div style="display:flex;gap:4px"><button class="btn btn-ghost lib-edit-btn" style="min-height:36px;font-size:13px" data-id="${esc(ex.id)}">Edit</button><button class="btn btn-ghost lib-del-btn" style="min-height:36px;font-size:13px;color:var(--danger)" data-id="${esc(ex.id)}">Del</button></div></div>`;
  container.innerHTML = shown.map(rowHtml).join('')
    + (exercises.length > COLLAPSE_LIMIT ? `<button type="button" class="collapse-toggle" id="ex-lib-toggle">${exLibExpanded ? `Show fewer ${icon('chevronUp', 13)}` : `Show all ${exercises.length} ${icon('chevronDown', 13)}`}</button>` : '');
  container.querySelectorAll('.lib-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => { const ex = exercises.find(e => e.id === btn.dataset.id); if (ex) showExerciseForm(el, ex); });
  });
  container.querySelectorAll('.lib-del-btn').forEach(btn => {
    btn.addEventListener('click', async () => { if (await confirmSheet({ title: 'Delete exercise?', body: 'Workouts you already logged keep it. It disappears from your exercise list and search.', confirmLabel: 'Delete', danger: true })) { await deleteExercise(btn.dataset.id); await renderExerciseLibrary(container, el); } });
  });
  container.querySelector('#ex-lib-toggle')?.addEventListener('click', () => { exLibExpanded = !exLibExpanded; renderExerciseLibrary(container, el); });
}

async function renderTemplateLibrary(container, el) {
  const templates = await getTemplates();
  if (templates.length === 0) { container.innerHTML = '<p style="color:var(--text-3);padding:12px">No templates yet</p>'; return; }
  const shown = tplLibExpanded ? templates : templates.slice(0, COLLAPSE_LIMIT);
  const rowHtml = t => `<div class="lib-row"><span>${esc(t.name)} ${t.example ? '<span class="uni-tag">example</span> ' : ''}<span class="template-tag tag-${esc(t.bodyPartGroup)}">${esc(t.bodyPartGroup)}</span></span><div style="display:flex;gap:4px"><button class="btn btn-ghost lib-edit-btn" style="min-height:36px;font-size:13px" data-id="${esc(t.id)}">Edit</button><button class="btn btn-ghost lib-del-btn" style="min-height:36px;font-size:13px;color:var(--danger)" data-id="${esc(t.id)}">Del</button></div></div>`;
  container.innerHTML = shown.map(rowHtml).join('')
    + (templates.length > COLLAPSE_LIMIT ? `<button type="button" class="collapse-toggle" id="tpl-lib-toggle">${tplLibExpanded ? `Show fewer ${icon('chevronUp', 13)}` : `Show all ${templates.length} ${icon('chevronDown', 13)}`}</button>` : '');
  container.querySelectorAll('.lib-del-btn').forEach(btn => {
    btn.addEventListener('click', async () => { if (await confirmSheet({ title: 'Delete template?', confirmLabel: 'Delete', danger: true })) { await deleteTemplate(btn.dataset.id); await renderTemplateLibrary(container, el); } });
  });
  container.querySelectorAll('.lib-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => { const tpl = templates.find(t => t.id === btn.dataset.id); if (tpl) showTemplateEditor(el, tpl); });
  });
  container.querySelector('#tpl-lib-toggle')?.addEventListener('click', () => { tplLibExpanded = !tplLibExpanded; renderTemplateLibrary(container, el); });
}

// Merge duplicate exercises. Lists the library with per-exercise logged-session
// counts; the athlete checks the ones that are really the same movement, picks
// which to keep (defaults to the one with the most history), and merges — all
// logged sets and template entries repoint onto the keeper. See mergeExercises().
async function showMergeExercises(el) {
  const [exercises, usage] = await Promise.all([getExercises(), getExerciseUsageCounts()]);
  const sorted = exercises.slice().sort((a, b) =>
    a.bodyPartGroup.localeCompare(b.bodyPartGroup) || a.name.localeCompare(b.name));
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  const rows = sorted.map(ex => {
    const n = usage[ex.id] || 0;
    return `<label class="merge-row">
      <input type="checkbox" class="merge-cb" data-id="${esc(ex.id)}" data-name="${esc(ex.name)}">
      <span class="merge-name">${esc(ex.name)} <span class="template-tag tag-${esc(ex.bodyPartGroup)}">${esc(ex.bodyPartGroup)}</span></span>
      <span class="merge-count">${n} logged</span>
    </label>`;
  }).join('');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <h2 class="modal-title" style="margin-bottom:0">Merge Duplicates</h2>
        <button class="modal-dismiss-btn" id="merge-dismiss">&times;</button>
      </div>
      <p class="settings-hint" style="margin-bottom:12px">Check the exercises that are the same movement, choose which one to keep, then merge. All logged history moves onto the kept exercise. This can't be undone — back up first if unsure.</p>
      <div class="merge-list">${rows}</div>
      <label class="form-label" style="margin-top:14px">Keep</label>
      <select class="input" id="merge-keep"><option value="">— select 2+ above —</option></select>
      <button class="btn btn-primary btn-full" id="merge-go" style="margin-top:14px" disabled>Merge</button>
    </div>
  `;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  const keepSel = overlay.querySelector('#merge-keep');
  const goBtn = overlay.querySelector('#merge-go');
  const refresh = () => {
    const checked = [...overlay.querySelectorAll('.merge-cb:checked')];
    keepSel.innerHTML = checked.length
      ? checked.map(c => `<option value="${esc(c.dataset.id)}">${esc(c.dataset.name)}</option>`).join('')
      : '<option value="">— select 2+ above —</option>';
    // Default the keeper to the checked exercise with the most logged history.
    if (checked.length) {
      let best = checked[0];
      for (const c of checked) if ((usage[c.dataset.id] || 0) > (usage[best.dataset.id] || 0)) best = c;
      keepSel.value = best.dataset.id;
    }
    goBtn.disabled = checked.length < 2;
  };
  overlay.querySelectorAll('.merge-cb').forEach(cb => cb.addEventListener('change', refresh));
  overlay.querySelector('#merge-dismiss').addEventListener('click', close);
  goBtn.addEventListener('click', async () => {
    const checked = [...overlay.querySelectorAll('.merge-cb:checked')];
    const keepId = keepSel.value;
    const fromIds = checked.map(c => c.dataset.id).filter(id => id !== keepId);
    if (!keepId || !fromIds.length) return;
    const keepName = checked.find(c => c.dataset.id === keepId)?.dataset.name || 'it';
    if (!(await confirmSheet({ title: `Merge ${fromIds.length + 1} into "${keepName}"?`, body: 'Logged history and templates will repoint onto the kept exercise; the others are deleted.', confirmLabel: 'Merge', danger: true }))) return;
    try {
      const res = await mergeExercises(keepId, fromIds);
      close();
      showToast(`Merged — ${res.removed} removed, ${res.sessions} session${res.sessions === 1 ? '' : 's'} updated`);
      await renderExerciseLibrary(el.querySelector('#exercise-library'), el);
    } catch (err) {
      toast(err.message || 'Merge failed', { type: 'error' });
    }
  });
}

// Retrofit tool: link existing exercises into a variation group. Derives a base +
// per-member labels from the names, stamps a shared variationGroupId, and upserts.
async function showGroupVariations(el) {
  const exercises = await getExercises();
  const byId = Object.fromEntries(exercises.map(e => [e.id, e]));
  const sorted = exercises.slice().sort((a, b) => a.bodyPartGroup.localeCompare(b.bodyPartGroup) || a.name.localeCompare(b.name));
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  const rows = sorted.map(ex => `<label class="merge-row">
    <input type="checkbox" class="grp-cb" data-id="${esc(ex.id)}" data-name="${esc(ex.name)}">
    <span class="merge-name">${esc(ex.name)}${ex.variationGroupId ? ' <span class="var-tag">grouped</span>' : ''} <span class="template-tag tag-${esc(ex.bodyPartGroup)}">${esc(ex.bodyPartGroup)}</span></span>
  </label>`).join('');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <h2 class="modal-title" style="margin-bottom:0">Group Variations</h2>
        <button class="modal-dismiss-btn" id="grp-dismiss">&times;</button>
      </div>
      <p class="settings-hint" style="margin-bottom:12px">Check 2+ exercises that are variations of one movement. They stay separate (own history) but get linked so you can rotate between them in a workout.</p>
      <div class="merge-list">${rows}</div>
      <div id="grp-preview" class="settings-hint" style="margin-top:12px">Select 2+ above.</div>
      <button class="btn btn-primary btn-full" id="grp-go" style="margin-top:12px" disabled>Group</button>
    </div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  const goBtn = overlay.querySelector('#grp-go');
  const preview = overlay.querySelector('#grp-preview');
  const refresh = () => {
    const checked = [...overlay.querySelectorAll('.grp-cb:checked')];
    if (checked.length >= 2) {
      const d = deriveVariationGroup(checked.map(c => c.dataset.name));
      preview.innerHTML = `Base: <b>${esc(d.base || '(none)')}</b> &nbsp;·&nbsp; Labels: ${d.labels.map(esc).join(', ')}`;
    } else preview.textContent = 'Select 2+ above.';
    goBtn.disabled = checked.length < 2;
  };
  overlay.querySelectorAll('.grp-cb').forEach(cb => cb.addEventListener('change', refresh));
  overlay.querySelector('#grp-dismiss').addEventListener('click', close);
  goBtn.addEventListener('click', async () => {
    const checked = [...overlay.querySelectorAll('.grp-cb:checked')];
    const derived = deriveVariationGroup(checked.map(c => c.dataset.name));
    if (!derived) return;
    const gid = crypto.randomUUID();
    for (let i = 0; i < checked.length; i++) {
      const ex = byId[checked[i].dataset.id];
      if (ex) await addExercise({ ...ex, variationGroupId: gid, variationBase: derived.base, variationLabel: derived.labels[i] });
    }
    close();
    showToast(`Grouped ${checked.length} variations`);
    await renderSettingsTab(el);
  });
}

function showExerciseForm(el, existing) {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
        <h2 class="modal-title" style="margin-bottom:0">${existing ? 'Edit' : 'Add'} Exercise</h2>
        <button class="modal-dismiss-btn" id="ex-dismiss-btn">&times;</button>
      </div>
      <label class="form-label">Name</label>
      <input class="input" id="ex-name" value="${esc(existing?.name || '')}">
      <label class="form-label">Body Part</label>
      <select class="input" id="ex-part">
        ${['arms','legs','core'].map(p => `<option value="${p}" ${existing?.bodyPartGroup === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}
      </select>
      <label class="form-label">Equipment</label>
      <input class="input" id="ex-equip" value="${esc(existing?.equipment || '')}">
      <label class="form-label">Machine ID (optional)</label>
      <input class="input" id="ex-machine" value="${esc(existing?.machineId || '')}">
      <label class="form-label">Unit</label>
      <select class="input" id="ex-unit">
        ${['lbs','reps','seconds','miles'].map(u => `<option value="${u}" ${existing?.unit === u ? 'selected' : ''}>${u === 'reps' ? 'reps (bodyweight)' : u}</option>`).join('')}
      </select>
      <div style="display:flex;gap:16px;margin-top:12px;flex-wrap:wrap">
        <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ex-timed" ${existing?.isTimed ? 'checked' : ''}> Timed</label>
        <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ex-uni" ${existing?.isUnilateral ? 'checked' : ''}> Unilateral</label>
        <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ex-bw" ${existing?.isBodyweight ? 'checked' : ''}> Bodyweight (no weight field)</label>
      </div>
      ${existing ? '' : `
      <label style="display:flex;align-items:center;gap:6px;margin-top:12px"><input type="checkbox" id="ex-hasvar"> Has variations (grips / angles)</label>
      <div id="ex-var-wrap" class="hidden" style="margin-top:8px">
        <p class="settings-hint" style="margin-bottom:6px">The name above is the base (e.g. "Lat Pulldown"). Pick or type each variation — one exercise is created per variation, named "{variation} {base}".</p>
        <div class="var-presets">${VARIATION_PRESETS.map(p => `<button type="button" class="var-preset" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <div style="display:flex;gap:6px;margin-top:8px"><input class="input" id="ex-var-custom" placeholder="Type a variation…" style="flex:1"><button type="button" class="btn btn-ghost" id="ex-var-add" style="min-height:38px">Add</button></div>
        <div id="ex-var-list" style="margin-top:8px"></div>
      </div>`}
      <button class="btn btn-primary btn-full" id="save-ex-btn" style="margin-top:16px">Save</button>
    </div>
  `;
  overlay.querySelector('#ex-dismiss-btn').addEventListener('click', () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; });
  const unitSel = overlay.querySelector('#ex-unit');
  const bwChk = overlay.querySelector('#ex-bw');
  bwChk.addEventListener('change', () => { if (bwChk.checked) unitSel.value = 'reps'; });
  unitSel.addEventListener('change', () => { if (unitSel.value === 'reps') bwChk.checked = true; });

  // Variations editor (add-mode only).
  const varLabels = [];
  const hasVarChk = overlay.querySelector('#ex-hasvar');
  const varWrap = overlay.querySelector('#ex-var-wrap');
  const varListEl = overlay.querySelector('#ex-var-list');
  const renderVarList = () => {
    if (!varListEl) return;
    varListEl.innerHTML = varLabels.length
      ? varLabels.map((l, i) => `<span class="var-chip">${esc(l)}<button type="button" class="var-chip-x" data-i="${i}" aria-label="Remove">${icon('removeX', 12)}</button></span>`).join('')
      : '<span class="settings-hint">No variations added yet.</span>';
    varListEl.querySelectorAll('.var-chip-x').forEach(b => b.addEventListener('click', () => { varLabels.splice(+b.dataset.i, 1); renderVarList(); }));
  };
  const addLabel = l => { const t = (l || '').trim(); if (t && !varLabels.includes(t)) { varLabels.push(t); renderVarList(); } };
  if (hasVarChk) {
    hasVarChk.addEventListener('change', () => { varWrap.classList.toggle('hidden', !hasVarChk.checked); });
    overlay.querySelectorAll('.var-preset').forEach(b => b.addEventListener('click', () => addLabel(b.dataset.p)));
    overlay.querySelector('#ex-var-add').addEventListener('click', () => { const inp = overlay.querySelector('#ex-var-custom'); addLabel(inp.value); inp.value = ''; });
    renderVarList();
  }

  overlay.querySelector('#save-ex-btn').addEventListener('click', async () => {
    const attrs = {
      bodyPartGroup: overlay.querySelector('#ex-part').value,
      equipment: overlay.querySelector('#ex-equip').value.trim(),
      machineId: overlay.querySelector('#ex-machine').value.trim() || null,
      unit: unitSel.value,
      isTimed: overlay.querySelector('#ex-timed').checked,
      isUnilateral: overlay.querySelector('#ex-uni').checked,
      isBodyweight: bwChk.checked,
    };
    const name = overlay.querySelector('#ex-name').value.trim();
    if (!name) { toast('Name required', { type: 'error' }); return; }
    // Variations mode: create one grouped exercise per label from the base name.
    if (hasVarChk && hasVarChk.checked) {
      const group = buildVariationExercises(name, varLabels, attrs);
      if (!group) { toast('Add at least 2 variations (or uncheck "Has variations").', { type: 'error' }); return; }
      for (const ex of group) await addExercise(ex);
      overlay.classList.add('hidden'); overlay.innerHTML = '';
      showToast(`Created ${group.length} variations of ${name}`);
      await renderSettingsTab(el);
      return;
    }
    // Merge over the existing record — the form only carries a handful of fields, so a
    // bare { id, name, ...attrs } write would silently drop machine setup, start side and
    // variation grouping every time an exercise is edited.
    await addExercise({ notes: '', ...(existing || {}), ...attrs, id: existing?.id || crypto.randomUUID(), name });
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
    await renderSettingsTab(el);
  });
}

// Assign superset group ids from per-row "linked with the one above" flags.
// Consecutive linked rows share an id; standalone rows get null. Pure.
export function assignSupersetIds(linkedAbove) {
  const ids = new Array(linkedAbove.length).fill(null);
  for (let i = 1; i < linkedAbove.length; i++) {
    if (linkedAbove[i]) {
      if (!ids[i - 1]) ids[i - 1] = crypto.randomUUID();
      ids[i] = ids[i - 1];
    }
  }
  return ids;
}

export async function showTemplateEditor(el, existing, onSave) {
  const exercises = await getExercises();
  const exById = Object.fromEntries(exercises.map(e => [e.id, e]));
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  const dismiss = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };

  // Working copy: an ordered, per-exercise list with editable sets/reps and a
  // "linked with above" (superset) flag derived from the saved supersetId.
  const sorted = existing ? existing.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];
  const chosen = sorted.map((e, i) => ({
    exerciseId: e.exerciseId,
    defaultSets: e.defaultSets ?? 3,
    targetReps: e.targetReps ?? null,
    defaultSeconds: e.defaultSeconds ?? null,
    variantIds: Array.isArray(e.variantIds) && e.variantIds.length > 1 ? e.variantIds.slice() : null,
    variantMode: e.variantMode === 'choice' ? 'choice' : (Array.isArray(e.variantIds) && e.variantIds.length > 1 ? 'auto' : null),
    linkedAbove: i > 0 && !!e.supersetId && e.supersetId === sorted[i - 1].supersetId,
    optional: !!e.optional,
  }));

  overlay.innerHTML = `
    <div class="modal-sheet">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
        <h2 class="modal-title" style="margin-bottom:0">${existing ? 'Edit' : 'New'} Template</h2>
        <button class="modal-dismiss-btn" id="tpl-dismiss-btn">&times;</button>
      </div>
      <label class="form-label">Name</label>
      <input class="input" id="tpl-name" value="${esc(existing?.name || '')}">
      <label class="form-label">Body Part</label>
      <select class="input" id="tpl-part">
        ${['arms', 'legs', 'core'].map(p => `<option value="${p}" ${existing?.bodyPartGroup === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}
      </select>
      <label class="form-label" style="margin-top:12px">Exercises <span class="form-hint">— set sets × reps, ${icon('chainLink', 12)} to superset with the one above, or Reorder to drag</span></label>
      <div id="tpl-ex-list" style="max-height:300px;overflow-y:auto;margin-bottom:8px"></div>
      <button type="button" class="btn btn-ghost btn-full" id="tpl-reorder-btn" style="margin-bottom:8px">${icon('reorder', 15)} Reorder exercises</button>
      <select class="input" id="tpl-add-ex"><option value="">+ Add exercise…</option>${exercises.map(ex => `<option value="${esc(ex.id)}">${esc(ex.name)}</option>`).join('')}</select>
      <button class="btn btn-primary btn-full" id="save-tpl-btn" style="margin-top:12px">Save Template</button>
      ${existing ? `<button class="btn btn-ghost btn-full" id="del-tpl-btn" style="margin-top:8px;color:var(--danger)">${icon('trash', 15)} Delete Template</button>` : ''}
    </div>
  `;

  const listEl = overlay.querySelector('#tpl-ex-list');
  function renderList() {
    if (!chosen.length) { listEl.innerHTML = '<p class="settings-hint" style="padding:8px 0">No exercises yet — add one below.</p>'; return; }
    listEl.innerHTML = chosen.map((r, i) => {
      const d = exById[r.exerciseId];
      const name = d ? d.name.replace(/_/g, ' ') : r.exerciseId;
      const timed = !!(d && d.isTimed);
      const uni = !!(d && d.isUnilateral);
      const repLabel = uni ? (timed ? 's/side' : 'reps/side') : (timed ? 's' : 'reps');
      const repField = timed ? 'defaultSeconds' : 'targetReps';
      const repVal = timed ? (r.defaultSeconds ?? '') : (r.targetReps ?? '');
      const cfg = `<input class="tpl-mini" type="number" inputmode="numeric" min="1" value="${r.defaultSets}" data-i="${i}" data-f="defaultSets" aria-label="Sets"><span class="tpl-x">×</span><input class="tpl-mini" type="number" inputmode="numeric" value="${repVal}" data-i="${i}" data-f="${repField}" aria-label="${uni ? 'Per side' : 'Reps'}"><span class="tpl-x">${repLabel}</span>`;
      const rotating = Array.isArray(r.variantIds) && r.variantIds.length > 1;
      const rotTag = rotating
        ? `<span class="tpl-rot-tag">${icon('rotate', 12)} ${r.variantIds.length} variants · ${r.variantMode === 'choice' ? 'choice' : 'auto'}</span>`
        : '';
      const displayName = rotating ? `${(exById[r.variantIds[0]]?.name || name).replace(/_/g, ' ')} +${r.variantIds.length - 1}` : name;
      return `<div class="tpl-ex-row${r.linkedAbove ? ' tpl-linked' : ''}">
        ${i > 0 ? `<button class="tpl-link${r.linkedAbove ? ' on' : ''}" data-i="${i}" title="${r.linkedAbove ? 'Linked as a superset — tap to unlink' : 'Superset with the exercise above'}" aria-label="Superset with above">${icon('chainLink', 15)}</button>` : '<span class="tpl-link-spacer"></span>'}
        <div class="tpl-ex-main">${r.linkedAbove ? '<span class="tpl-linked-tag">superset with above</span>' : ''}<span class="tpl-ex-name">${esc(displayName)}${uni ? ' <span class="uni-tag">per side</span>' : ''}</span>${rotTag}<div class="tpl-ex-cfg">${cfg}<button type="button" class="tpl-opt${r.optional ? ' on' : ''}" data-i="${i}" aria-pressed="${r.optional ? 'true' : 'false'}" title="Optional: skippable, shown with an Optional badge">Optional</button></div></div>
        <div class="tpl-ex-ctrls">
          <button class="tpl-rotate${rotating ? ' on' : ''}" data-i="${i}" title="Rotate through variants" aria-label="Rotate variants">${icon('rotate', 15)}</button>
          <button class="tpl-move" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('arrowUp', 15)}</button>
          <button class="tpl-move" data-i="${i}" data-d="1" ${i === chosen.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('arrowDown', 15)}</button>
          <button class="tpl-remove" data-i="${i}" aria-label="Remove">${icon('removeX', 14)}</button>
        </div>
      </div>`;
    }).join('');
    listEl.querySelectorAll('.tpl-rotate').forEach(b => b.addEventListener('click', () =>
      showRotationEditor(chosen[+b.dataset.i], exercises, exById, () => renderList())));
    listEl.querySelectorAll('.tpl-mini').forEach(inp => inp.addEventListener('input', () => {
      chosen[+inp.dataset.i][inp.dataset.f] = inp.value === '' ? null : Number(inp.value);
    }));
    listEl.querySelectorAll('.tpl-opt').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.i; chosen[i].optional = !chosen[i].optional; renderList(); }));
    listEl.querySelectorAll('.tpl-link').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.i; chosen[i].linkedAbove = !chosen[i].linkedAbove; renderList(); }));
    listEl.querySelectorAll('.tpl-move').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.i, j = i + (+b.dataset.d);
      if (j < 0 || j >= chosen.length) return;
      [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
      renderList();
    }));
    listEl.querySelectorAll('.tpl-remove').forEach(b => b.addEventListener('click', () => { chosen.splice(+b.dataset.i, 1); renderList(); }));
  }
  renderList();

  overlay.querySelector('#tpl-add-ex').addEventListener('change', e => {
    const id = e.target.value;
    if (!id) return;
    const d = exById[id];
    chosen.push({ exerciseId: id, defaultSets: 3, targetReps: d?.isTimed ? null : 12, defaultSeconds: d?.isTimed ? 30 : null, linkedAbove: false });
    e.target.value = '';
    renderList();
  });

  overlay.querySelector('#tpl-reorder-btn').addEventListener('click', () => {
    if (chosen.length < 2) { toast('Add at least two exercises to reorder.', { type: 'error' }); return; }
    showReorderEditor(chosen, exById, renderList);
  });

  overlay.querySelector('#tpl-dismiss-btn').addEventListener('click', dismiss);
  if (existing) {
    overlay.querySelector('#del-tpl-btn').addEventListener('click', async () => {
      if (!(await confirmSheet({ title: 'Delete template?', body: `Delete "${existing.name}"?`, confirmLabel: 'Delete', danger: true }))) return;
      await deleteTemplate(existing.id);
      dismiss();
      if (onSave) await onSave();
      else await renderSettingsTab(el);
    });
  }
  overlay.querySelector('#save-tpl-btn').addEventListener('click', async () => {
    const name = overlay.querySelector('#tpl-name').value.trim();
    if (!name) { toast('Name required', { type: 'error' }); return; }
    if (!chosen.length) { toast('Add at least one exercise', { type: 'error' }); return; }
    const ids = assignSupersetIds(chosen.map(r => r.linkedAbove));
    const exList = chosen.map((r, i) => {
      const rotating = Array.isArray(r.variantIds) && r.variantIds.length > 1;
      const primaryId = rotating ? r.variantIds[0] : r.exerciseId;
      const d = exById[primaryId];
      const entry = {
        exerciseId: primaryId,
        defaultSets: Math.max(1, Number(r.defaultSets) || 1),
        targetReps: d?.isTimed ? null : (Number(r.targetReps) || null),
        defaultSeconds: d?.isTimed ? (Number(r.defaultSeconds) || null) : null,
        order: i,
        supersetId: ids[i],
      };
      if (rotating) { entry.variantIds = r.variantIds.slice(); entry.variantMode = r.variantMode === 'choice' ? 'choice' : 'auto'; }
      if (r.optional) entry.optional = true;
      return entry;
    });
    await addTemplate({ id: existing?.id || crypto.randomUUID(), name, bodyPartGroup: overlay.querySelector('#tpl-part').value, exercises: exList, createdAt: existing?.createdAt || Date.now() });
    dismiss();
    if (onSave) await onSave();
    else await renderSettingsTab(el);
  });
}

// Rotation sub-editor for one template slot. Edits the slot's variant list (ordered)
// and mode in place on `row`, then calls onDone() to re-render the template editor.
// Writes row.variantIds (2+ = rotating; <2 clears it) + row.variantMode.
function showRotationEditor(row, exercises, exById, onDone) {
  const exByGroup = exercises.slice().sort((a, b) =>
    a.bodyPartGroup.localeCompare(b.bodyPartGroup) || a.name.localeCompare(b.name));
  // Seed the working list from the slot: existing variants, or just its current exercise.
  let ids = (Array.isArray(row.variantIds) && row.variantIds.length ? row.variantIds.slice() : [row.exerciseId]).filter(Boolean);
  let mode = row.variantMode === 'choice' ? 'choice' : 'auto';
  const overlay = document.getElementById('modal-overlay');
  // Nest this sheet above the template editor by stacking a second overlay node.
  const host = document.createElement('div');
  host.className = 'modal-overlay';
  host.style.zIndex = '60';
  document.body.appendChild(host);
  const close = () => host.remove();

  function render() {
    const addOpts = exByGroup.filter(e => !ids.includes(e.id))
      .map(e => `<option value="${esc(e.id)}">${esc(e.name)} (${esc(e.bodyPartGroup)})</option>`).join('');
    // If the primary variant belongs to a variation group, offer to add the whole group at once.
    const primary = exById[ids[0]];
    const gid = primary && primary.variationGroupId;
    const groupMembers = gid ? exByGroup.filter(e => e.variationGroupId === gid) : [];
    const groupBtn = (groupMembers.length > 1 && !groupMembers.every(m => ids.includes(m.id)))
      ? `<button type="button" class="btn btn-ghost btn-full" id="rot-add-group" style="margin-top:8px">+ Add all from "${esc(primary.variationBase || 'group')}" (${groupMembers.length})</button>`
      : '';
    host.innerHTML = `
      <div class="modal-sheet">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <h2 class="modal-title" style="margin-bottom:0">Rotate Variants</h2>
          <button class="modal-dismiss-btn" id="rot-dismiss">&times;</button>
        </div>
        <p class="settings-hint" style="margin-bottom:12px">Add the exercises that share this slot (e.g. close / machine-neutral / wide grip). Order sets the auto cycle. Need 2+ to rotate.</p>
        <div class="rot-mode">
          <button class="rot-mode-btn${mode === 'auto' ? ' on' : ''}" data-m="auto">Auto-rotate</button>
          <button class="rot-mode-btn${mode === 'choice' ? ' on' : ''}" data-m="choice">Choice</button>
        </div>
        <p class="settings-hint" style="margin:6px 0 12px">${mode === 'auto' ? 'Advances to the next variant every session.' : 'Stays on your main one; swap in the alternates when you want.'}</p>
        <div class="rot-list">${ids.map((id, i) => `
          <div class="rot-row">
            <span class="rot-order">${i + 1}</span>
            <span class="rot-name">${esc((exById[id]?.name || id).replace(/_/g, ' '))}</span>
            <button class="rot-move" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Up">${icon('arrowUp', 15)}</button>
            <button class="rot-move" data-i="${i}" data-d="1" ${i === ids.length - 1 ? 'disabled' : ''} aria-label="Down">${icon('arrowDown', 15)}</button>
            <button class="rot-del" data-i="${i}" aria-label="Remove">${icon('removeX', 14)}</button>
          </div>`).join('')}</div>
        <select class="input" id="rot-add" style="margin-top:10px"><option value="">+ Add a variant…</option>${addOpts}</select>
        ${groupBtn}
        <button class="btn btn-primary btn-full" id="rot-done" style="margin-top:14px">Done</button>
      </div>`;
    host.querySelector('#rot-dismiss').addEventListener('click', close);
    host.querySelector('#rot-add-group')?.addEventListener('click', () => {
      for (const m of groupMembers) if (!ids.includes(m.id)) ids.push(m.id);
      render();
    });
    host.querySelectorAll('.rot-mode-btn').forEach(b => b.addEventListener('click', () => { mode = b.dataset.m; render(); }));
    host.querySelectorAll('.rot-move').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.i, j = i + (+b.dataset.d);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      render();
    }));
    host.querySelectorAll('.rot-del').forEach(b => b.addEventListener('click', () => { ids.splice(+b.dataset.i, 1); render(); }));
    host.querySelector('#rot-add').addEventListener('change', e => { if (e.target.value) { ids.push(e.target.value); render(); } });
    host.querySelector('#rot-done').addEventListener('click', () => {
      if (ids.length > 1) { row.variantIds = ids.slice(); row.variantMode = mode; row.exerciseId = ids[0]; }
      else { row.variantIds = null; row.variantMode = null; if (ids.length === 1) row.exerciseId = ids[0]; }
      close();
      onDone();
    });
  }
  render();
}

// Reorder mode: a simplified drag view of the template's exercises as name chips.
// Supersets render as one locked block that moves together (with an Unlink control);
// dragging the handle reorders. Mutates `chosen` in place on Done, then calls onDone()
// to re-render the detailed editor. Uses Pointer Events so it works on touch.
function showReorderEditor(chosen, exById, onDone) {
  let groups = toGroups(chosen);
  const host = document.createElement('div');
  host.className = 'modal-overlay';
  host.style.zIndex = '60';
  document.body.appendChild(host);
  const close = () => host.remove();

  const nameOf = row => {
    const rotating = Array.isArray(row.variantIds) && row.variantIds.length > 1;
    const id = rotating ? row.variantIds[0] : row.exerciseId;
    const base = (exById[id]?.name || id || '').replace(/_/g, ' ');
    return rotating ? `${base} +${row.variantIds.length - 1}` : base;
  };

  function render() {
    const blocks = groups.map((g, gi) => {
      const linked = g.length > 1;
      const names = g.map(r => `<span class="reorder-name">${esc(nameOf(r))}</span>`).join('');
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
            <h2 class="modal-title" style="margin-bottom:0">Reorder</h2>
            <button class="modal-dismiss-btn" id="reorder-dismiss">&times;</button>
          </div>
          <p class="settings-hint" style="margin-bottom:0">Drag the handle to move an exercise — hold it near the top or bottom edge to keep scrolling. Supersets move as one block — tap "unlink" to split one.</p>
        </div>
        <div class="reorder-scroll"><div class="reorder-list">${blocks}</div></div>
        <div class="reorder-sheet-foot"><button class="btn btn-primary btn-full" id="reorder-done">Done</button></div>
      </div>`;
    host.querySelector('.reorder-scroll').scrollTop = keepScroll;
    host.querySelector('#reorder-dismiss').addEventListener('click', close);
    host.querySelector('#reorder-done').addEventListener('click', () => {
      chosen.splice(0, chosen.length, ...fromGroups(groups));
      close();
      onDone();
    });
    host.querySelectorAll('.reorder-unlink').forEach(b => b.addEventListener('click', () => {
      groups = unlinkGroup(groups, +b.dataset.gi);
      render();
    }));
    enableReorderDrag(host.querySelector('.reorder-list'), order => { groups = order.map(i => groups[i]); render(); });
  }

  render();
}

// showToast/toast/confirmSheet now come from ui-feedback.js.

