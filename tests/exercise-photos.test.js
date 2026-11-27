// @vitest-environment jsdom
import { vi } from 'vitest';
vi.mock('../app.js', () => ({ switchTab: () => {} }));

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import fs from 'node:fs';
import path from 'node:path';
import { initDB, _resetForTest, setSetting, getSetting } from '../db.js';
import { EXERCISE_PHOTOS, PHOTO_CACHE, libraryPhotos, userPhotoKey, demoSearchUrl } from '../exercise-photos.js';
import { mountReferencePhoto } from '../ui-exercise-photo.js';

const root = path.resolve(__dirname, '..');

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  _resetForTest();
  await initDB();
  document.body.innerHTML = '';
});

test('every mapped exercise exists in the library and has both photo files on disk', () => {
  const lib = fs.readFileSync(path.join(root, 'migrate-data.js'), 'utf8');
  const ids = Object.keys(EXERCISE_PHOTOS);
  expect(ids.length).toBeGreaterThan(40);
  for (const id of ids) {
    expect(lib.includes(`{ id: '${id}',`), `${id} is not an exercise id`).toBe(true);
    for (const url of libraryPhotos(id).urls) {
      const f = path.join(root, url);
      expect(fs.existsSync(f), `${url} is missing`).toBe(true);
      expect(fs.statSync(f).size).toBeGreaterThan(3000);
      expect(fs.statSync(f).size).toBeLessThan(120000); // stay small: these are fetched on cellular
    }
  }
});

test('no orphan photo folders, and the service worker keeps the same photo cache name', () => {
  const dirs = fs.readdirSync(path.join(root, 'exercise-photos'));
  expect(dirs.sort()).toEqual(Object.keys(EXERCISE_PHOTOS).sort());
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  expect(sw).toContain(`const PHOTO_CACHE = '${PHOTO_CACHE}';`);
  expect(sw).toContain('k !== CACHE && k !== PHOTO_CACHE'); // photos survive an app update
  expect(sw).not.toMatch(/PRECACHE = \[[^\]]*exercise-photos\//); // never precached
});

test('libraryPhotos / demoSearchUrl', () => {
  expect(libraryPhotos('ex-db-bench')).toEqual({ urls: ['exercise-photos/ex-db-bench/0.jpg', 'exercise-photos/ex-db-bench/1.jpg'], similar: false });
  expect(libraryPhotos('ex-hamstring-curls').similar).toBe(true);
  expect(libraryPhotos('ex-thread-the-needle')).toBeNull();
  expect(demoSearchUrl('Pallof Press & "X"')).toBe('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent('Pallof Press & "X" exercise how to'));
});

function mount(exDef) {
  const host = document.createElement('div');
  host.innerHTML = '<p class="below">rest of the panel</p>';
  document.body.appendChild(host);
  return { host, ref: mountReferencePhoto(host, exDef) };
}

test('panel block: nothing is loaded until the panel opens, then the library pair shows', async () => {
  const { host, ref } = mount({ id: 'ex-db-bench', name: 'DB Bench' });
  expect(host.firstElementChild.classList.contains('ex-ref')).toBe(true); // sits at the top
  expect(host.querySelectorAll('img').length).toBe(0);
  await ref.load();
  const imgs = [...host.querySelectorAll('img')].map(i => i.getAttribute('src'));
  expect(imgs).toEqual(['exercise-photos/ex-db-bench/0.jpg', 'exercise-photos/ex-db-bench/1.jpg']);
  expect(host.querySelector('.ex-ref-pick').textContent).toBe('Use my own photo');
  expect(host.querySelector('.ex-ref-link').getAttribute('target')).toBe('_blank');
  // tap to enlarge, tap again to shrink
  const frames = host.querySelector('.ex-ref-frames');
  host.querySelector('img').click();
  expect(frames.classList.contains('ex-ref-stack')).toBe(true);
  host.querySelector('img').click();
  expect(frames.classList.contains('ex-ref-stack')).toBe(false);
});

test('panel block: a closest-match photo says so; an unmapped exercise offers "Add a photo"', async () => {
  const a = mount({ id: 'ex-hamstring-curls', name: 'Hamstring Curls' });
  await a.ref.load();
  expect(a.host.querySelector('.ex-ref-msg').textContent).toMatch(/Closest match/);

  const b = mount({ id: 'ex-thread-the-needle', name: 'Thread the Needle (T-Spine)' });
  await b.ref.load();
  expect(b.host.querySelectorAll('img').length).toBe(0);
  expect(b.host.querySelector('.ex-ref-pick').textContent).toBe('Add a photo');
  expect(b.host.querySelector('.ex-ref-link').getAttribute('href')).toContain(encodeURIComponent('Thread the Needle (T-Spine) exercise how to'));
});

test('panel block: the user’s own photo wins over the library, and removing it falls back', async () => {
  const own = 'data:image/jpeg;base64,AAAA';
  await setSetting(userPhotoKey('ex-db-bench'), own);
  const { host, ref } = mount({ id: 'ex-db-bench', name: 'DB Bench' });
  await ref.load();
  expect([...host.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual([own]);
  host.querySelector('.ex-ref-remove').click();
  await vi.waitFor(() => expect(host.querySelectorAll('img').length).toBe(2));
  expect(await getSetting(userPhotoKey('ex-db-bench'))).toBeNull();
});

test('panel block: a photo that fails to load is replaced by an offline message', async () => {
  const { host, ref } = mount({ id: 'ex-db-bench', name: 'DB Bench' });
  await ref.load();
  host.querySelector('img').dispatchEvent(new Event('error'));
  expect(host.querySelectorAll('img').length).toBe(0);
  expect(host.querySelector('.ex-ref-msg').textContent).toMatch(/not downloaded yet/);
});
