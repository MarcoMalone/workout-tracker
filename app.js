import { initDB, seedIfEmpty } from './db.js';
import { renderLogTab, isPeekingHome, resumeWorkout } from './ui-log.js';
import { renderHistoryTab } from './ui-history.js';
import { renderProgressTab } from './ui-progress.js';
import { renderCoachTab } from './ui-coach.js';
import { renderSettingsTab } from './ui-settings.js';
import { checkOnboarding } from './onboarding.js';
import { migrateNewTemplates } from './migrate-data.js';
import { captureStravaFragment } from './strava-client.js';
import { toast } from './ui-feedback.js';
import { warmPhotoCache } from './exercise-photos.js';

const TABS = {
  log: renderLogTab,
  history: renderHistoryTab,
  progress: renderProgressTab,
  coach: renderCoachTab,
  settings: renderSettingsTab,
};

export async function switchTab(tabName) {
  if (!TABS[tabName]) return;
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
  const el = document.getElementById('tab-content');
  el.innerHTML = '';
  await TABS[tabName](el);
  try { localStorage.setItem('lastTab', tabName); } catch (e) {}
  updateResumeBar(tabName);
}

// Show a "resume workout" bar above the tab bar whenever a session is in progress
// and we're not on the Log tab (where the active session itself is shown).
function updateResumeBar(tabName) {
  const bar = document.getElementById('resume-bar');
  if (!bar) return;
  let s = null;
  try { const raw = localStorage.getItem('activeSession'); s = raw ? JSON.parse(raw) : null; } catch (e) {}
  clearInterval(resumeTick);
  if (s && (tabName !== 'log' || isPeekingHome())) {
    const paint = () => {
      const mins = s.startedAt ? Math.max(0, Math.floor((Date.now() - s.startedAt) / 60000)) : null;
      const el = mins == null ? '' : ` · ${mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`}`;
      bar.textContent = `▸ Resume workout: ${s.templateName || 'in progress'}${el}`;
    };
    paint();
    resumeTick = setInterval(paint, 30000);
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}
let resumeTick = null;

async function init() {
  const theme = localStorage.getItem('theme') || 'dark';
  if (theme === 'light') document.body.classList.add('light');
  await initDB();
  // Catch a return from the Strava OAuth redirect (token arrives in the URL fragment).
  try {
    const strava = await captureStravaFragment();
    if (strava.status === 'connected') toast(`Strava connected${strava.athlete ? ' as ' + strava.athlete : ''}`, { type: 'success' });
    else if (strava.status === 'error') toast(`Strava connect failed (${strava.error})`, { type: 'error', duration: 6000 });
  } catch (e) { /* non-fatal */ }
  await seedIfEmpty();
  await migrateNewTemplates();
  // Pull the exercise reference photos into the offline cache in the background (once).
  setTimeout(() => { warmPhotoCache(); }, 5000);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      // Force an update check on load and whenever the app regains focus. Installed iOS
      // PWAs resume from background without a fresh navigation, so without this they can
      // sit on a stale version indefinitely. update() re-fetches sw.js; a byte change
      // installs the new SW, which skipWaiting()s and claims clients → controllerchange.
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch(() => {});
    // When the freshly-activated SW takes control, reload once so its new assets load.
    // Not on a first install (nothing old is loaded, and it would wipe the welcome screens),
    // and never under an open sheet: someone may be pasting notes into it.
    let firstInstall = !navigator.serviceWorker.controller;
    let swReloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (firstInstall) { firstInstall = false; return; }
      if (swReloaded) return;
      swReloaded = true;
      const sheet = document.getElementById('modal-overlay');
      const go = () => { if (!sheet || sheet.classList.contains('hidden')) window.location.reload(); else setTimeout(go, 1000); };
      go();
    });
  }
  document.querySelectorAll('.nav-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.getElementById('resume-bar')?.addEventListener('click', () => { resumeWorkout(); switchTab('log'); });
  // Universal "tap the backdrop to close" for every sheet rendered into the shared
  // overlay (same as its ✕). confirmSheet manages its own backdrop + resolves the
  // promise, so we skip it here to avoid a dangling await.
  const overlay = document.getElementById('modal-overlay');
  overlay?.addEventListener('click', e => {
    if (e.target === overlay && !overlay.querySelector('.confirm-sheet')) {
      overlay.classList.add('hidden');
      overlay.innerHTML = '';
    }
  });
  const needsOnboarding = await checkOnboarding();
  if (needsOnboarding) return;
  let startTab = null;
  try { startTab = localStorage.getItem('lastTab'); } catch (e) {}
  if (!startTab || !TABS[startTab]) startTab = 'log';
  await switchTab(startTab); // return to the tab you were last on (switchTab sets the active state)
  import('./whatsnew.js').then(m => m.maybeShowWhatsNew()).catch(() => {});
}

init().catch(console.error);
