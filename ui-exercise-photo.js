// The "Reference photo" block inside an exercise's ⚙ settings panel (Log tab). Kept out
// of the main card on purpose: it is a look-it-up aid, not something to see every set.
// Shows, in order of preference: the user's own photo, the library start/finish pair,
// or nothing. Either way the user can attach their own photo or open an image search.
import { getSetting, setSetting } from './db.js';
import { toast } from './ui-feedback.js';
import { libraryPhotos, userPhotoKey, demoSearchUrl, downscalePhoto } from './exercise-photos.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Mounts the block into `host` and returns { load } — call load() the first time the
// panel opens so no photo is fetched or read from the database for a closed panel.
export function mountReferencePhoto(host, exDef) {
  const name = (exDef.name || '').replace(/_/g, ' ');
  const wrap = document.createElement('div');
  wrap.className = 'ex-ref';
  wrap.innerHTML = `
    <label class="form-label" style="margin-top:2px">Reference photo</label>
    <div class="ex-ref-body"><p class="form-hint ex-ref-msg">Loading…</p></div>
    <input type="file" accept="image/*" class="ex-ref-file" hidden>`;
  host.prepend(wrap);
  const body = wrap.querySelector('.ex-ref-body');
  const fileInput = wrap.querySelector('.ex-ref-file');
  let loaded = false;

  const render = async () => {
    let own = null;
    try { own = await getSetting(userPhotoKey(exDef.id)); } catch (e) { /* treat as none */ }
    const lib = libraryPhotos(exDef.id);
    const search = `<a class="ex-ref-link" href="${esc(demoSearchUrl(name))}" target="_blank" rel="noopener noreferrer">Search for a demo</a>`;
    if (own) {
      body.innerHTML = `
        <div class="ex-ref-frames ex-ref-stack"><figure><img class="ex-ref-img" alt="Your photo of ${esc(name)}" src="${esc(own)}"><figcaption>Your photo</figcaption></figure></div>
        <div class="ex-ref-actions">
          <button type="button" class="btn btn-ghost ex-ref-pick">Replace photo</button>
          <button type="button" class="btn btn-ghost ex-ref-remove">Remove my photo</button>
          ${search}
        </div>`;
    } else if (lib) {
      body.innerHTML = `
        <div class="ex-ref-frames">
          <figure><img class="ex-ref-img" alt="${esc(name)}: start position" src="${lib.urls[0]}"><figcaption>Start</figcaption></figure>
          <figure><img class="ex-ref-img" alt="${esc(name)}: finish position" src="${lib.urls[1]}"><figcaption>Finish</figcaption></figure>
        </div>
        ${lib.similar ? '<p class="form-hint ex-ref-msg">Closest match in the photo library. Your version is a little different, so add your own photo if this one is confusing.</p>' : '<p class="form-hint ex-ref-msg">Tap a photo to enlarge it.</p>'}
        <div class="ex-ref-actions">
          <button type="button" class="btn btn-ghost ex-ref-pick">Use my own photo</button>
          ${search}
        </div>`;
    } else {
      body.innerHTML = `
        <p class="form-hint ex-ref-msg">No photo in the library for this one yet.</p>
        <div class="ex-ref-actions">
          <button type="button" class="btn btn-ghost ex-ref-pick">Add a photo</button>
          ${search}
        </div>`;
    }
    const frames = body.querySelector('.ex-ref-frames');
    body.querySelectorAll('.ex-ref-img').forEach(img => {
      // Tap to enlarge (stack the frames full width); tap again to shrink.
      if (!own) img.addEventListener('click', () => frames.classList.toggle('ex-ref-stack'));
      // Not downloaded yet and offline: say so instead of showing a broken image.
      img.addEventListener('error', () => {
        if (!frames.isConnected) return;
        frames.remove();
        const msg = body.querySelector('.ex-ref-msg');
        if (msg) msg.textContent = 'This photo has not downloaded yet. Open the app once with a connection and it will be saved for offline use.';
      }, { once: true });
    });
    body.querySelector('.ex-ref-pick')?.addEventListener('click', () => fileInput.click());
    body.querySelector('.ex-ref-remove')?.addEventListener('click', async () => {
      try { await setSetting(userPhotoKey(exDef.id), null); } catch (e) { toast('Could not remove the photo', { type: 'error' }); return; }
      await render();
      toast('Photo removed', { duration: 1400 });
    });
  };

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const dataUrl = await downscalePhoto(file);
      await setSetting(userPhotoKey(exDef.id), dataUrl);
    } catch (e) {
      toast('Could not save that photo', { type: 'error' });
      return;
    }
    await render();
    toast('Photo saved', { duration: 1400 });
  });

  return {
    load: () => { if (loaded) return Promise.resolve(); loaded = true; return render(); },
  };
}
