const CACHE = 'workout-v130';
// Exercise reference photos: cached one by one as they are fetched, and kept across app
// updates (not in PRECACHE, not wiped on activate). Must match PHOTO_CACHE in exercise-photos.js.
const PHOTO_CACHE = 'workout-photos-v1';
// Relative precache paths resolve against the service worker's own URL, so the
// app works both at a GitHub Pages subpath (/workout-tracker/) and at a Vercel
// domain root (/). Do not hardcode a base path here.
const PRECACHE = [
  './', 'index.html', 'styles.css', 'app.js', 'db.js',
  'ui-log.js', 'ui-history.js', 'ui-progress.js',
  'ui-coach.js', 'ui-settings.js', 'ui-help.js', 'claude-api.js',
  'template-import.js',
  'workout-text.js',
  'haptics.js', 'wakelock.js', 'help.js', 'ui-feedback.js', 'version.js', 'whatsnew.js', 'supersets.js',
  'onboarding.js', 'appday.js', 'cardio.js', 'metrics.js', 'seed-data.js', 'migrate-data.js', 'rotation.js', 'variations.js', 'template-reorder.js', 'reorder-drag.js', 'icons.js', 'exercise-photos.js', 'ui-exercise-photo.js', 'strava-client.js', 'strava.js', 'ui-strava.js', 'ui-run-detail.js', 'manifest.json',
  'vendor/idb.js', 'vendor/anthropic-sdk.js', 'vendor/jspdf.umd.min.js', 'share.js', 'morning.js', 'plan.js', 'ui-morning.js', 'ui-messages.js', 'share-pdf.js',
  'icons/icon-192.png', 'icons/icon-512.png',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== PHOTO_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.hostname.includes('anthropic.com')) return;
  if (url.pathname.startsWith('/api/')) return; // never cache the Strava broker (Vercel functions)
  if (url.origin === self.location.origin && url.pathname.includes('/exercise-photos/')) {
    e.respondWith(
      caches.open(PHOTO_CACHE).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(res => {
        if (res.ok) c.put(e.request, res.clone());
        return res;
      })))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});
