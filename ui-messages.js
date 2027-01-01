// Ask a question or suggest a feature, and read Marco's replies. On Marco's phone, with
// his inbox code, the same sheet is the inbox where he answers and reviews ideas.
// Nothing leaves the phone here except what the person types and their name.
import { getSetting, setSetting } from './db.js';
import { icon } from './icons.js';
import { toast, confirmSheet } from './ui-feedback.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = { code: 'inboxCode', seen: 'messagesSeen', checked: 'messagesChecked', unread: 'messagesUnread' };
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); v === null ? localStorage.removeItem(k) : localStorage.setItem(k, String(v)); } catch (e) {} return null; };
export const STATUS_LABEL = { new: 'New', planned: 'Planned', done: 'In the app', no: 'Not now' };
const ERRORS = { wrong_code: 'That code is not right.', full: 'That is a lot of messages for one day. Try again tomorrow.', busy: 'Could not save just now. Try again.' };

async function call(body) {
  let res;
  try { res = await fetch('/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error('No connection. Your text is still here; try again when you are online.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(ERRORS[data.error] || 'Could not reach the inbox. Try again in a minute.'); e.code = data.error; throw e; }
  return data;
}
async function myKey(create) {
  let k = await getSetting('messageKey');
  if (!k && create) {
    k = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    await setSetting('messageKey', k);
  }
  return k || null;
}

// How many threads have something new for this reader since they last looked.
export const countUnread = (items, seen, me) => (items || []).filter(it => it.lastFrom !== me && it.updatedAt > seen).length;
const flat = people => people.flatMap(p => (p.items || []).map(it => ({ ...it, person: p.person, name: p.name })));

// For the Log home: at most one check every 30 minutes, and only on a phone that has
// sent something or holds the inbox code.
export async function unreadMessages(now = Date.now()) {
  const code = ls(LS.code), key = await myKey(false);
  if (!code && !key) return 0;
  if (now - Number(ls(LS.checked) || 0) < 30 * 60000) return Number(ls(LS.unread) || 0);
  ls(LS.checked, now);
  try {
    const items = code ? flat((await call({ action: 'inbox', code })).people) : (await call({ action: 'load', key })).items;
    const n = countUnread(items, Number(ls(LS.seen) || 0), code ? 'marco' : 'them');
    ls(LS.unread, n);
    return n;
  } catch (e) { return Number(ls(LS.unread) || 0); }
}
export async function renderMessagesCard(box) {
  const n = await unreadMessages();
  if (!box || !box.isConnected) return;
  box.innerHTML = n ? `<button class="card msg-card" id="msg-open"><span>${ls(LS.code) ? `${n} new in your app inbox` : 'Marco replied to you'}</span><b>Read</b></button>` : '';
  box.querySelector('#msg-open')?.addEventListener('click', () => { box.innerHTML = ''; showMessages(); });
}

const when = ts => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const sheet = (title, inner) => {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `<div class="modal-sheet">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
      <h2 class="modal-title" style="margin-bottom:0">${title}</h2>
      <button class="modal-dismiss-btn" id="msg-x" aria-label="Dismiss">${icon('closeX', 18)}</button></div>${inner}</div>`;
  overlay.querySelector('#msg-x').addEventListener('click', () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; });
  return overlay.querySelector('.modal-sheet');
};
const status = it => (Object.hasOwn(STATUS_LABEL, it.status) ? it.status : 'new');
function itemHTML(it, owner) {
  const tag = it.kind === 'idea' ? `Idea · ${STATUS_LABEL[status(it)]}` : `Question${it.replies.some(r => r.from === 'marco') ? ' · answered' : ''}`;
  return `<div class="msg-item" data-id="${esc(it.id)}"${owner ? ` data-person="${esc(it.person)}"` : ''}>
    <p class="msg-tag">${owner ? `${esc(it.name)} · ` : ''}${tag} · ${when(it.at)}</p>
    <p class="msg-text">${esc(it.text)}</p>
    ${it.replies.map(r => `<p class="msg-reply${r.from === 'marco' ? ' marco' : ''}"><b>${r.from === 'marco' ? (owner ? 'You' : 'Marco') : (owner ? esc(it.name) : 'You')}</b> ${esc(r.text)}</p>`).join('')}
    ${owner && it.kind === 'idea' ? `<div class="mr-chips">${Object.entries(STATUS_LABEL).map(([k, l]) => `<button class="mr-chip${status(it) === k ? ' on' : ''}" data-status="${k}">${l}</button>`).join('')}</div>` : ''}
    ${owner || it.replies.length ? `<div class="msg-row"><textarea class="input" rows="1" maxlength="2000" placeholder="Reply" aria-label="Reply"></textarea><button class="btn btn-secondary" data-reply>Send</button></div>` : ''}
    ${owner ? '<button class="msg-del" data-del>Delete</button>' : ''}
  </div>`;
}
const newest = items => items.slice().sort((a, b) => b.updatedAt - a.updatedAt);
function seenNow(items) { ls(LS.seen, Math.max(0, ...items.map(i => i.updatedAt))); ls(LS.unread, 0); }
// Run one button's request: no double sends, and the typed text stays if it fails.
async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, { type: 'error', duration: 5000 }); } finally { btn.disabled = false; }
}

export async function showMessages() {
  if (ls(LS.code)) return showInbox();
  const [name, key] = [(await getSetting('messageName')) || '', await myKey(false)];
  let kind = 'question';
  const root = sheet('Ask Marco', `
    <p class="settings-hint" style="margin-bottom:10px">Ask anything about the app, or say what you want in a future version. Marco reads each one and replies here. Only your name and what you type are sent.</p>
    <div class="mr-chips"><button class="mr-chip on" data-kind="question">Question</button><button class="mr-chip" data-kind="idea">Feature idea</button></div>
    <input class="input" id="msg-name" maxlength="40" placeholder="Your name" aria-label="Your name" value="${esc(name)}" autocomplete="given-name">
    <textarea class="input" id="msg-text" rows="4" maxlength="2000" style="margin-top:8px" placeholder="What do you want to ask?" aria-label="Message"></textarea>
    <button class="btn btn-primary btn-full" id="msg-send" style="margin-top:8px">Send</button>
    <div id="msg-list"></div>
    <button class="btn btn-ghost btn-full" id="msg-owner" style="margin-top:20px;font-size:13px">I'm Marco: open the inbox</button>`);
  const $ = s => root.querySelector(s);
  const draw = items => {
    if (!root.isConnected) return;
    $('#msg-list').innerHTML = items.length ? `<p class="section-title" style="margin-top:20px">What you sent</p>${newest(items).map(it => itemHTML(it, false)).join('')}` : '';
    root.querySelectorAll('.msg-item [data-reply]').forEach(b => b.addEventListener('click', () => {
      const box = b.closest('.msg-item'), text = box.querySelector('textarea').value.trim();
      if (text) busy(b, async () => draw((await call({ action: 'reply', key: await myKey(false), itemId: box.dataset.id, text })).items));
    }));
    seenNow(items);
  };
  root.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => {
    kind = b.dataset.kind;
    root.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('on', x === b));
    $('#msg-text').placeholder = kind === 'idea' ? 'What would you like the app to do?' : 'What do you want to ask?';
  }));
  $('#msg-send').addEventListener('click', () => {
    const who = $('#msg-name').value.trim(), text = $('#msg-text').value.trim();
    if (!who || !text) { toast(who ? 'Type your message first.' : 'Add your name so Marco knows who it is.'); return; }
    busy($('#msg-send'), async () => {
      await setSetting('messageName', who);
      const { items } = await call({ action: 'send', key: await myKey(true), name: who, kind, text });
      if (root.isConnected) $('#msg-text').value = '';
      draw(items);
      toast('Sent to Marco. His reply shows up here.', { type: 'success' });
    });
  });
  $('#msg-owner').addEventListener('click', askCode);
  if (key) call({ action: 'load', key }).then(r => draw(r.items)).catch(e => { if (root.isConnected) $('#msg-list').innerHTML = `<p class="settings-hint" style="margin-top:16px">${esc(e.message)}</p>`; });
}

function askCode() {
  const root = sheet('Inbox code', `<p class="settings-hint" style="margin-bottom:10px">Only Marco has this. You enter it once on this phone.</p>
    <input class="input" id="msg-code" placeholder="word-word-word-word-word-000" autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="Inbox code">
    <button class="btn btn-primary btn-full" id="msg-code-go" style="margin-top:8px">Open inbox</button>`);
  const btn = root.querySelector('#msg-code-go');
  btn.addEventListener('click', () => busy(btn, async () => {
    const code = root.querySelector('#msg-code').value.trim().toLowerCase();
    if (!code) return;
    await call({ action: 'inbox', code });
    ls(LS.code, code);
    await showInbox();
  }));
}

async function showInbox() {
  const code = ls(LS.code);
  const root = sheet('App inbox', `<div class="mr-chips">${[['open', 'Needs you'], ['idea', 'Ideas'], ['question', 'Questions']].map(([k, l], i) => `<button class="mr-chip${i ? '' : ' on'}" data-f="${k}">${l}</button>`).join('')}</div>
    <div id="msg-list"><p class="settings-hint">Loading…</p></div>
    <button class="btn btn-ghost btn-full" id="msg-out" style="margin-top:20px;font-size:13px">Close the inbox on this phone</button>`);
  let items = [], f = 'open';
  const list = root.querySelector('#msg-list');
  // Needs you: they wrote last, or an idea he has not ruled on.
  const open = it => it.lastFrom === 'them' || (it.kind === 'idea' && status(it) === 'new');
  const draw = () => {
    if (!root.isConnected) return;
    const shown = newest(items).filter(it => (f === 'open' ? open(it) : it.kind === f));
    list.innerHTML = shown.map(it => itemHTML(it, true)).join('') || '<p class="settings-hint">Nothing here.</p>';
    const act = (b, extra) => {
      const box = b.closest('.msg-item');
      return busy(b, async () => {
        const { item } = await call({ action: 'answer', code, person: box.dataset.person, itemId: box.dataset.id, ...extra });
        items = items.map(it => (it.id === item.id ? { ...it, ...item } : it));
        seenNow(items); draw();
      });
    };
    list.querySelectorAll('[data-reply]').forEach(b => b.addEventListener('click', () => {
      const text = b.closest('.msg-item').querySelector('textarea').value.trim();
      if (text) act(b, { text });
    }));
    // Two taps, in place: the confirm sheet would replace the inbox.
    list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete it for both of you'; return; }
      const box = b.closest('.msg-item');
      busy(b, async () => {
        await call({ action: 'remove', code, person: box.dataset.person, itemId: box.dataset.id });
        items = items.filter(it => it.id !== box.dataset.id); draw();
      });
    }));
    list.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', () => act(b, { status: b.dataset.status })));
  };
  root.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { f = b.dataset.f; root.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); draw(); }));
  root.querySelector('#msg-out').addEventListener('click', async () => {
    if (!(await confirmSheet({ title: 'Close the inbox on this phone?', body: 'You will need the code to open it again. Messages stay saved.', confirmLabel: 'Close inbox' }))) return;
    ls(LS.code, null); ls(LS.unread, null); toast('Inbox closed on this phone.');
  });
  try { items = flat((await call({ action: 'inbox', code })).people); seenNow(items); draw(); }
  catch (e) { if (e.code === 'wrong_code') { ls(LS.code, null); askCode(); } else if (root.isConnected) list.innerHTML = `<p class="settings-hint">${esc(e.message)}</p>`; }
}
