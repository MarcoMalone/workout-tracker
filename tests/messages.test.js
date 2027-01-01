import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { handle, isOwner } from '../api/_messages.js';
import { countUnread } from '../ui-messages.js';

const CODE = 'red-blue-green-100', ownerHash = createHash('sha256').update(CODE).digest('hex');
const JACK = 'a'.repeat(32), BLAKE = 'b'.repeat(32);
function setup() {
  const files = new Map(), hooks = {}; let v = 0, n = 0;
  const store = {
    read: async p => (files.has(p) ? { data: JSON.parse(files.get(p).s), etag: files.get(p).etag } : null),
    write: async (p, d, etag) => { if ((files.get(p)?.etag ?? null) !== etag) return false; files.set(p, { s: JSON.stringify(d), etag: `e${++v}` }); return true; },
    remove: async (p, etag) => { if (hooks.beforeRemove) await hooks.beforeRemove(); if (files.get(p)?.etag === etag) files.delete(p); },
    list: async () => [...files.keys()],
  };
  return { files, hooks, store, go: (b, now = 1000) => handle(b, { store, ownerHash, now, newId: () => `m${++n}` }) };
}
const send = (key, text, kind = 'idea', name = 'Jack') => ({ action: 'send', key, name, kind, text });

describe('questions and ideas', () => {
  it('goes from a person to Marco and back, and nobody sees anyone else', async () => {
    const { go, files } = setup();
    await go(send(JACK, 'Add a pitching log')); await go(send(BLAKE, 'How do I add a set?', 'question', 'Blake'));
    expect([...files.keys()].join()).not.toContain(JACK);
    const { people } = await go({ action: 'inbox', code: CODE.toUpperCase() });
    expect(people.map(p => p.name).sort()).toEqual(['Blake', 'Jack']);
    const jack = people.find(p => p.name === 'Jack');
    const { item } = await go({ action: 'answer', code: CODE, person: jack.person, itemId: jack.items[0].id, text: 'Good one', status: 'planned' }, 2000);
    expect(item).toMatchObject({ status: 'planned', lastFrom: 'marco' });
    const mine = (await go({ action: 'load', key: JACK })).items;
    expect(mine).toHaveLength(1);
    expect(mine[0].replies[0].text).toBe('Good one');
    expect(countUnread(mine, 1500, 'them')).toBe(1);
    expect(countUnread(mine, 2000, 'them')).toBe(0);
    await go({ action: 'reply', key: JACK, itemId: mine[0].id, text: 'Thanks' }, 3000);
    await expect(go({ action: 'reply', key: BLAKE, itemId: mine[0].id, text: 'x' })).rejects.toMatchObject({ status: 404 });
  });
  it('only Marco can delete one', async () => {
    const { go, files } = setup();
    await go(send(JACK, 'one')); await go(send(JACK, 'two'));
    const p = (await go({ action: 'inbox', code: CODE })).people[0];
    await expect(go({ action: 'remove', code: 'no', person: p.person, itemId: p.items[0].id })).rejects.toMatchObject({ status: 403 });
    await go({ action: 'remove', code: CODE, person: p.person, itemId: p.items[0].id });
    expect((await go({ action: 'load', key: JACK })).items.map(i => i.text)).toEqual(['two']);
    await go({ action: 'remove', code: CODE, person: p.person, itemId: p.items[1].id });
    expect(files.size).toBe(0);
  });
  it('a message sent while the last one is being deleted survives', async () => {
    const { go, hooks } = setup();
    await go(send(JACK, 'old'));
    const p = (await go({ action: 'inbox', code: CODE })).people[0];
    hooks.beforeRemove = () => go(send(JACK, 'new'));
    await go({ action: 'remove', code: CODE, person: p.person, itemId: p.items[0].id });
    expect((await go({ action: 'load', key: JACK })).items.map(i => i.text)).toEqual(['new']);
  });
  it('needs the code, and is shut when no code is set up', async () => {
    const { go, store } = setup();
    for (const code of ['', 'nope', undefined, {}]) await expect(go({ action: 'inbox', code })).rejects.toMatchObject({ status: 403 });
    await expect(handle({ action: 'inbox', code: '' }, { store, ownerHash: undefined })).rejects.toMatchObject({ status: 403 });
    expect(isOwner('x', '')).toBe(false);
  });
  it('rejects bad input and caps size and volume', async () => {
    const { go } = setup();
    for (const b of [null, {}, send('short', 'x'), send(JACK, '  '), send(JACK, 'x', 'spam'), send(JACK, { a: 1 }), { action: 'answer', code: CODE, person: '../x', itemId: 'm', text: 'x' }]) await expect(go(b)).rejects.toMatchObject({ status: 400 });
    expect((await go(send(JACK, 'x'.repeat(9000)))).items[0].text).toHaveLength(2000);
    for (let i = 0; i < 29; i++) await go(send(JACK, 'x'));
    await expect(go(send(JACK, 'x'))).rejects.toMatchObject({ status: 429 });
    await go(send(JACK, 'next day'), 1000 + 86400000);
  });
  it('two messages at once are both kept', async () => {
    const { go } = setup();
    await go(send(JACK, 'one'));
    await Promise.all([go(send(JACK, 'two')), go(send(JACK, 'three'))]);
    expect((await go({ action: 'load', key: JACK })).items).toHaveLength(3);
  });
});
