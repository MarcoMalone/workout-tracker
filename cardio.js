// Cardio inside a workout (Dec 2026): e.g. 15 min on the stair stepper at the end of
// Arm B. Stored on the session as `cardio: [{ id, type, minutes, level?, distance?, calories? }]`.
// The workout's lifting time is its clock time minus the cardio minutes, and the cardio
// shows on its own line. It can be added during the workout or afterwards from History.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const CARDIO_TYPES = ['Stair stepper', 'Treadmill walk', 'Bike', 'Elliptical', 'Rower', 'Other'];

export function cardioMinutes(session) {
  return ((session && session.cardio) || []).reduce((n, c) => n + (Number(c.minutes) || 0), 0);
}
// Lifting minutes = clock time minus cardio; null when the session has no real clock time.
export function liftingMinutes(session) {
  if (!session || !session.startedAt || !session.finishedAt || session.finishedAt - session.startedAt < 60000) return null;
  return Math.max(0, Math.round((session.finishedAt - session.startedAt) / 60000) - cardioMinutes(session));
}
export function cardioLine(c) {
  const bits = [`${Math.round(Number(c.minutes) || 0)} min ${c.type || 'cardio'}`];
  if (c.level) bits.push(`level ${c.level}`);
  if (c.distance) bits.push(`${c.distance} mi`);
  if (c.calories) bits.push(`${c.calories} cal`);
  return bits.join(' · ');
}
export function makeCardio({ type, minutes, level, distance, calories }, id = crypto.randomUUID()) {
  const m = Number(minutes);
  if (!(m > 0)) return null;
  const num = v => (v === '' || v == null || !(Number(v) > 0) ? null : Number(v));
  return { id, type: CARDIO_TYPES.includes(type) ? type : 'Other', minutes: Math.round(m * 10) / 10, level: num(level), distance: num(distance), calories: num(calories) };
}

// Bottom sheet to add one cardio entry. Resolves to the entry, or null if dismissed.
export function showCardioSheet() {
  return new Promise(resolve => {
    const overlay = document.getElementById('modal-overlay');
    overlay.classList.remove('hidden');
    let type = CARDIO_TYPES[0];
    overlay.innerHTML = `
      <div class="modal-sheet">
        <h2 class="modal-title">Add cardio</h2>
        <div class="seg-control cx-seg" id="cd-type">${CARDIO_TYPES.map((t, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div style="display:flex;gap:10px;margin-top:12px">
          <div style="flex:1"><label class="form-label">Minutes</label><input type="number" class="input" id="cd-min" inputmode="decimal" min="1" placeholder="15"></div>
          <div style="flex:1"><label class="form-label">Level <span class="form-hint">optional</span></label><input type="number" class="input" id="cd-level" inputmode="decimal" placeholder="8"></div>
        </div>
        <div style="display:flex;gap:10px">
          <div style="flex:1"><label class="form-label">Distance, mi <span class="form-hint">optional</span></label><input type="number" class="input" id="cd-dist" inputmode="decimal" step="0.01"></div>
          <div style="flex:1"><label class="form-label">Calories <span class="form-hint">optional</span></label><input type="number" class="input" id="cd-cal" inputmode="numeric"></div>
        </div>
        <p class="settings-hint" style="margin-top:8px">These minutes come off the workout's lifting time and show on their own line.</p>
        <button class="btn btn-primary btn-full" id="cd-save" style="margin-top:12px">Add</button>
        <button class="btn btn-ghost btn-full" id="cd-cancel" style="margin-top:8px">Cancel</button>
      </div>`;
    const close = v => { overlay.classList.add('hidden'); overlay.innerHTML = ''; resolve(v); };
    overlay.querySelectorAll('#cd-type button').forEach(b => b.addEventListener('click', () => {
      type = b.dataset.t;
      overlay.querySelectorAll('#cd-type button').forEach(x => x.classList.toggle('on', x === b));
    }));
    overlay.querySelector('#cd-cancel').addEventListener('click', () => close(null));
    overlay.querySelector('#cd-save').addEventListener('click', () => {
      const entry = makeCardio({ type, minutes: overlay.querySelector('#cd-min').value, level: overlay.querySelector('#cd-level').value, distance: overlay.querySelector('#cd-dist').value, calories: overlay.querySelector('#cd-cal').value });
      if (!entry) { overlay.querySelector('#cd-min').focus(); return; }
      close(entry);
    });
    setTimeout(() => overlay.querySelector('#cd-min').focus(), 50);
  });
}

// The cardio block for a session (active or past): its entries with remove buttons and
// an Add button. onChange(newList) persists.
export function cardioBlockHTML(session) {
  const list = (session && session.cardio) || [];
  const lift = liftingMinutes(session);
  return `<div class="cardio-block">
    <p class="section-title" style="margin:0 0 6px">Cardio</p>
    ${list.map(c => `<div class="cardio-entry"><span>${esc(cardioLine(c))}</span><button class="cardio-remove" data-cid="${esc(c.id)}" aria-label="Remove">×</button></div>`).join('')}
    ${list.length && lift != null ? `<p class="cardio-split">Lifting ${lift} min · cardio ${Math.round(cardioMinutes(session))} min</p>` : ''}
    <button class="btn btn-ghost cardio-add-btn" style="width:100%;border-style:dashed">+ Add cardio</button>
  </div>`;
}
export function wireCardioBlock(root, session, onChange) {
  root.querySelector('.cardio-add-btn')?.addEventListener('click', async () => {
    const entry = await showCardioSheet();
    if (entry) await onChange([...(session.cardio || []), entry]);
  });
  root.querySelectorAll('.cardio-remove').forEach(b => b.addEventListener('click', async () => {
    await onChange((session.cardio || []).filter(c => c.id !== b.dataset.cid));
  }));
}
