// Questions and feature ideas from people using the app, with Marco's replies.
// One private JSON file per person. The phone holds a random key; the file name is its
// hash, so a listing never reveals a key. Marco's inbox needs a code; only its hash is
// in the environment. `store` is injected (see messages.js) so this is unit-tested.
import { createHash, timingSafeEqual } from 'node:crypto';

export const KINDS = ['question', 'idea'];
export const STATUSES = ['new', 'planned', 'done', 'no'];
const MAX_TEXT = 2000, MAX_NAME = 40, MAX_ITEMS = 300, MAX_REPLIES = 60, MAX_PER_DAY = 30, MAX_PEOPLE = 100;
const DAY = 86400000;
const sha = s => createHash('sha256').update(String(s)).digest('hex');
const fail = (status, error) => { const e = new Error(error); e.status = status; throw e; };
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pathOf = person => `people/${person}.json`;

export function isOwner(code, hash) {
  if (typeof code !== 'string' || !code || !/^[a-f0-9]{64}$/.test(hash || '')) return false;
  return timingSafeEqual(Buffer.from(sha(code.trim().toLowerCase()), 'hex'), Buffer.from(hash, 'hex'));
}

// Read, change, write; if someone else wrote in between, start again from their version.
async function update(store, path, fn) {
  for (let i = 0; i < 4; i++) {
    const cur = await store.read(path);
    const next = await fn(cur ? cur.data : null);
    if (await store.write(path, next, cur ? cur.etag : null)) return next;
  }
  return fail(409, 'busy');
}
const sentToday = (t, now) => t.items.flatMap(it => [it, ...it.replies.filter(r => r.from === 'them')]).filter(m => now - m.at < DAY).length;

export async function handle(body, { store, ownerHash, now = Date.now(), newId }) {
  const b = body && typeof body === 'object' ? body : {};
  if (['inbox', 'answer', 'remove'].includes(b.action)) {
    if (!isOwner(b.code, ownerHash)) fail(403, 'wrong_code');
    if (b.action === 'inbox') {
      const people = await Promise.all((await store.list('people/')).map(async p => ({ person: p.slice(7, -5), file: await store.read(p) })));
      return { people: people.filter(p => p.file).map(p => ({ person: p.person, name: p.file.data.name, items: p.file.data.items })) };
    }
    if (!/^[a-f0-9]{64}$/.test(b.person || '')) fail(400, 'bad_request');
    if (b.action === 'remove') {
      const left = await update(store, pathOf(b.person), cur => (cur ? { ...cur, items: cur.items.filter(x => x.id !== b.itemId) } : fail(404, 'not_found')));
      if (!left.items.length) { // free the person's place, unless they wrote again meanwhile
        const cur = await store.read(pathOf(b.person));
        if (cur && !cur.data.items.length) await store.remove(pathOf(b.person), cur.etag);
      }
      return { removed: b.itemId };
    }
    const text = clean(b.text, MAX_TEXT);
    const status = STATUSES.includes(b.status) ? b.status : null;
    if (!text && !status) fail(400, 'empty');
    const t = await update(store, pathOf(b.person), cur => {
      const it = cur && cur.items.find(x => x.id === b.itemId);
      if (!it) fail(404, 'not_found');
      if (text) { if (it.replies.length >= MAX_REPLIES) fail(429, 'full'); it.replies.push({ from: 'marco', text, at: now }); }
      if (status && it.kind === 'idea') it.status = status;
      it.updatedAt = now; it.lastFrom = 'marco';
      return cur;
    });
    return { item: t.items.find(x => x.id === b.itemId) };
  }

  if (!/^[a-f0-9]{32}$/.test(b.key || '')) fail(400, 'bad_request');
  const path = pathOf(sha(b.key));
  if (b.action === 'load') { const f = await store.read(path); return { items: f ? f.data.items : [] }; }
  const text = clean(b.text, MAX_TEXT);
  if (b.action === 'send') {
    const name = clean(b.name, MAX_NAME);
    if (!text || !name || !KINDS.includes(b.kind)) fail(400, 'empty');
    const t = await update(store, path, async cur => {
      if (!cur && (await store.list('people/')).length >= MAX_PEOPLE) fail(429, 'full');
      const next = cur || { name, items: [] };
      if (sentToday(next, now) >= MAX_PER_DAY || next.items.length >= MAX_ITEMS) fail(429, 'full');
      next.name = name;
      next.items.push({ id: newId(), kind: b.kind, text, at: now, updatedAt: now, lastFrom: 'them', ...(b.kind === 'idea' ? { status: 'new' } : {}), replies: [] });
      return next;
    });
    return { items: t.items };
  }
  if (b.action === 'reply') {
    if (!text) fail(400, 'empty');
    const t = await update(store, path, cur => {
      const it = cur && cur.items.find(x => x.id === b.itemId);
      if (!it) fail(404, 'not_found');
      if (sentToday(cur, now) >= MAX_PER_DAY || it.replies.length >= MAX_REPLIES) fail(429, 'full');
      it.replies.push({ from: 'them', text, at: now });
      it.updatedAt = now; it.lastFrom = 'them';
      return cur;
    });
    return { items: t.items };
  }
  return fail(400, 'bad_request');
}
