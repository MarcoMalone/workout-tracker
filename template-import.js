import { getExercises, addExercise, addTemplate } from './db.js';
import { icon } from './icons.js';
import { parseWorkoutText, nameKey } from './workout-text.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// The copy-paste format users hand to Claude/ChatGPT ("fill this out for a
// beginner push day"), then paste the result back in.
export const TEMPLATE_FORMAT = `{
  "name": "My Push Day",
  "group": "arms",
  "exercises": [
    { "name": "Bench Press", "sets": 3, "reps": 8 },
    { "name": "Overhead Press", "sets": 3, "reps": 10 },
    { "name": "Plank", "sets": 3, "seconds": 45 }
  ]
}`;

// Parse a pasted template (JSON, possibly wrapped in prose) into a normalized
// object. Throws a friendly Error on anything unusable. Pure — unit-tested.
export function parseTemplateJSON(text) {
  const m = (text || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Could not find a template — paste the JSON block (the part with { }).');
  let obj;
  try { obj = JSON.parse(m[0]); } catch { throw new Error('That JSON has a typo somewhere — check it and try again.'); }
  const name = (obj.name || '').toString().trim();
  if (!name) throw new Error('The template needs a "name".');
  const group = ['arms', 'legs', 'core'].includes(obj.group) ? obj.group : 'arms';
  const num = v => (v != null && v !== '' && !isNaN(Number(v))) ? Number(v) : null;
  const exercises = (Array.isArray(obj.exercises) ? obj.exercises : [])
    .filter(e => e && (e.name || '').toString().trim())
    .map(e => ({
      name: e.name.toString().trim(),
      sets: Math.max(1, Math.round(num(e.sets) || 3)),
      reps: num(e.reps) != null ? Math.round(num(e.reps)) : null,
      seconds: num(e.seconds) != null ? Math.round(num(e.seconds)) : null,
      weight: num(e.weight),
    }));
  if (!exercises.length) throw new Error('Add at least one exercise with a "name".');
  return { name, group, exercises };
}

// The library entry an imported line means, or null for "make a new exercise". Same name after
// ignoring case, plurals and word order; a timed hold never matches an exercise done for reps.
export function matchExercise(e, library) {
  const fits = x => (e.seconds != null ? !!x.isTimed : e.reps != null ? !x.isTimed : true);
  const name = e.name.toLowerCase(), key = nameKey(e.name);
  return library.find(x => x.name.toLowerCase() === name && fits(x)) || library.find(x => nameKey(x.name) === key && fits(x)) || null;
}

// Create any missing exercise definitions (matched by name) and add the
// template. Returns a small summary.
export async function importTemplate(parsed) {
  const library = await getExercises();
  const tplExercises = [];
  for (let i = 0; i < parsed.exercises.length; i++) {
    const e = parsed.exercises[i];
    let def = matchExercise(e, library);
    if (!def) {
      def = {
        id: `ex-${slug(e.name) || 'exercise'}-${crypto.randomUUID().slice(0, 4)}`,
        name: e.name,
        bodyPartGroup: parsed.group,
        equipment: e.weight != null ? 'weight' : 'bodyweight',
        machineId: null,
        unit: e.seconds != null ? 'seconds' : (e.weight != null ? 'lbs' : 'reps'),
        isTimed: e.seconds != null,
        isUnilateral: !!e.perSide,
        isBodyweight: e.weight == null && e.seconds == null,
        notes: '',
      };
      await addExercise(def);
      library.push(def);
    }
    const tplEx = { exerciseId: def.id, defaultSets: e.sets, targetReps: def.isTimed ? null : e.reps, defaultSeconds: def.isTimed ? (e.seconds ?? 30) : null, order: i };
    if (e.weight != null) tplEx.defaultWeight = e.weight;
    tplExercises.push(tplEx);
  }

  const tpl = {
    id: `tpl-${slug(parsed.name) || 'template'}-${crypto.randomUUID().slice(0, 4)}`,
    name: parsed.name,
    bodyPartGroup: parsed.group,
    createdAt: Date.now(),
    exercises: tplExercises,
  };
  await addTemplate(tpl);
  return { name: parsed.name, exerciseCount: tplExercises.length };
}

// Notes or the JSON format, whichever was pasted.
export function readPasted(text, library) {
  if (/^\s*(```|\{)/.test(text) || /"exercises"\s*:/.test(text)) return { workouts: [parseTemplateJSON(text)], skipped: [] };
  const r = parseWorkoutText(text, library);
  if (!r.workouts.length) throw new Error('No exercises found. Put one exercise on each line, like “Bench press 3x8 135”.');
  return r;
}

const EXAMPLE_NOTE = `Push day
Bench press 3x8 135
Push ups 3x12
Plank 3 x 45 sec

Leg day
Leg press 3x10 180
Split squat 3x8 each leg`;

// "Add from my notes": paste or open a text file, check what the app understood, save.
// onDone({ name, count }) fires after a successful import.
export function showPasteTemplateModal(onDone) {
  const overlay = document.getElementById('modal-overlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  let text = '';
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  const head = title => `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <h2 class="modal-title" style="margin-bottom:0">${title}</h2>
        <button class="modal-dismiss-btn" id="pt-dismiss" aria-label="Dismiss">${icon('closeX', 18)}</button>
      </div>`;

  function showInput(error = '') {
    overlay.innerHTML = `
    <div class="modal-sheet">${head('Add from my notes')}
      <p class="settings-hint" style="margin-bottom:10px">Copy your workout from Notes and paste it here. Put one exercise on each line. A line like “Leg day” starts a new workout. You check it before it saves.</p>
      <textarea class="input" id="pt-input" rows="9" placeholder="${esc(EXAMPLE_NOTE)}" aria-label="Your workout notes" style="width:100%;box-sizing:border-box">${esc(text)}</textarea>
      <p class="pt-error" id="pt-msg" role="alert">${esc(error)}</p>
      <button class="btn btn-primary btn-full" id="pt-read">Check it</button>
      <button class="btn btn-ghost btn-full" id="pt-open" style="margin-top:8px">${icon('upload', 15)} Open a text file</button>
      <input type="file" id="pt-file" accept=".txt,.md,.markdown,.csv,.tsv,.json,text/plain,text/markdown,text/csv,application/json" class="hidden">
      <p class="settings-hint" style="margin-top:10px">Workout in a photo or screenshot? In Photos, press and hold the words, tap Copy, then paste here.</p>
      <details class="settings-collapsible" style="margin-top:10px">
        <summary class="settings-hint">Using Claude or ChatGPT instead <span class="collapse-caret">${icon('chevronDown', 14)}</span></summary>
        <p class="settings-hint" style="margin:8px 0">Copy this format, ask the AI to fill it out, and paste its answer above.</p>
        <pre class="pt-format" id="pt-format">${esc(TEMPLATE_FORMAT)}</pre>
        <button class="btn btn-ghost btn-full" id="pt-copy">${icon('copy', 15)} Copy format</button>
      </details>
    </div>`;
    overlay.querySelector('#pt-dismiss').addEventListener('click', close);
    overlay.querySelector('#pt-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(TEMPLATE_FORMAT).then(() => {
        const b = overlay.querySelector('#pt-copy');
        if (!b) return;
        b.innerHTML = icon('check', 14) + ' Copied';
        setTimeout(() => { b.innerHTML = icon('copy', 15) + ' Copy format'; }, 1500);
      });
    });
    overlay.querySelector('#pt-open').addEventListener('click', () => overlay.querySelector('#pt-file').click());
    overlay.querySelector('#pt-file').addEventListener('change', async ev => {
      const f = ev.target.files[0];
      if (!f) return;
      if (f.size > 200000) { overlay.querySelector('#pt-msg').textContent = 'That file is too big to be workout notes. Copy the text and paste it instead.'; return; }
      text = await f.text();
      if (/\.csv$/i.test(f.name)) text = text.replace(/"?,"?/g, '\t').replace(/"/g, '');
      if (/[\u0000\ufffd]/.test(text)) { text = ''; showInput('That file is not plain text. Copy the workout and paste it instead.'); return; }
      read();
    });
    overlay.querySelector('#pt-read').addEventListener('click', () => { text = overlay.querySelector('#pt-input').value; read(); });
  }

  async function read() {
    try {
      const library = await getExercises();
      showCheck(readPasted(text, library), library);
    } catch (err) { showInput(err.message); }
  }

  function showCheck({ workouts, skipped }, library) {
    const rowHtml = (e, w, i) => `
        <div class="pt-row" data-w="${w}" data-i="${i}">
          <div class="pt-row-top"><input class="input pt-name" list="pt-lib" value="${esc(e.name)}" aria-label="Exercise name"><button class="tpl-remove pt-del" aria-label="Remove ${esc(e.name)}">${icon('removeX', 14)}</button></div>
          <div class="tpl-ex-cfg">
            <input class="tpl-mini" data-f="sets" type="number" inputmode="numeric" min="1" value="${e.sets}" aria-label="Sets"><span class="tpl-x">×</span>
            <input class="tpl-mini" data-f="amount" type="number" inputmode="numeric" min="1" value="${e.seconds ?? e.reps ?? ''}" aria-label="Reps or seconds">
            <select class="tpl-mini pt-unit" aria-label="Reps or seconds"><option value="reps">reps</option><option value="seconds"${e.seconds != null ? ' selected' : ''}>sec</option></select>
            <input class="tpl-mini pt-weight" data-f="weight" type="number" inputmode="decimal" min="0" value="${e.weight ?? ''}" placeholder="–" aria-label="Weight in pounds"><span class="tpl-x">lb</span>
            ${e.perSide ? '<span class="uni-tag">per side</span>' : ''}
          </div>
          <p class="pt-match"></p>
        </div>`;
    overlay.innerHTML = `
    <div class="modal-sheet">${head('Check your workouts')}
      <p class="settings-hint" style="margin-bottom:10px">Fix anything that looks wrong. Lines with no sets are set to 3.</p>
      ${workouts.map((w, k) => `
      <div class="pt-workout" data-w="${k}">
        <div class="pt-row-top"><input class="input pt-wname" value="${esc(w.name)}" aria-label="Workout name">
          <select class="input pt-group" aria-label="Body part">${['arms', 'legs', 'core'].map(g => `<option value="${g}"${w.group === g ? ' selected' : ''}>${g[0].toUpperCase() + g.slice(1)}</option>`).join('')}</select></div>
        ${w.exercises.map((e, i) => rowHtml(e, k, i)).join('')}
      </div>`).join('')}
      ${skipped.length ? `<div class="pt-skipped"><p class="settings-label" style="margin:0 0 4px">Left out</p>${skipped.map(s => `<p class="settings-hint" style="margin:0">${esc(s)}</p>`).join('')}</div>` : ''}
      <datalist id="pt-lib">${library.map(x => `<option value="${esc(x.name)}"></option>`).join('')}</datalist>
      <p class="pt-error" id="pt-msg" role="alert"></p>
      <button class="btn btn-primary btn-full" id="pt-import">Save ${workouts.length > 1 ? `${workouts.length} workouts` : 'workout'}</button>
      <button class="btn btn-ghost btn-full" id="pt-back" style="margin-top:8px">Back to my notes</button>
    </div>`;
    const num = v => (v !== '' && Number(v) > 0 ? Number(v) : null);
    const readRow = row => {
      const f = k => num(row.querySelector(`[data-f="${k}"]`).value);
      const timed = row.querySelector('.pt-unit').value === 'seconds';
      const amount = f('amount') && Math.round(f('amount'));
      return { name: row.querySelector('.pt-name').value.trim(), sets: Math.min(20, Math.max(1, Math.round(f('sets') || 3))), reps: timed ? null : amount, seconds: timed ? amount || 30 : null, weight: f('weight'), perSide: workouts[row.dataset.w].exercises[row.dataset.i].perSide };
    };
    const showMatch = row => {
      const e = readRow(row), m = e.name && matchExercise(e, library);
      row.querySelector('.pt-match').textContent = !e.name ? 'Needs a name' : m ? (m.name.toLowerCase() === e.name.toLowerCase() ? 'In the exercise library' : `Uses “${m.name}” from the library`) : 'New exercise';
    };
    overlay.querySelectorAll('.pt-row').forEach(row => {
      showMatch(row);
      row.addEventListener('input', () => showMatch(row));
      row.querySelector('.pt-del').addEventListener('click', () => row.remove());
    });
    overlay.querySelector('#pt-dismiss').addEventListener('click', close);
    overlay.querySelector('#pt-back').addEventListener('click', () => showInput());
    const btn = overlay.querySelector('#pt-import');
    btn.addEventListener('click', async () => {
      const list = [...overlay.querySelectorAll('.pt-workout')].map(w => ({
        name: w.querySelector('.pt-wname').value.trim() || 'My workout',
        group: w.querySelector('.pt-group').value,
        exercises: [...w.querySelectorAll('.pt-row')].map(readRow).filter(e => e.name),
      })).filter(w => w.exercises.length);
      const msg = overlay.querySelector('#pt-msg');
      if (!list.length) { msg.textContent = 'Nothing left to save. Go back to your notes.'; return; }
      btn.disabled = true;
      try {
        for (const w of list) await importTemplate(w);
        close();
        if (onDone) onDone({ name: list.map(w => w.name).join(', '), count: list.length });
      } catch (err) { msg.textContent = err.message; btn.disabled = false; }
    });
    overlay.querySelector('.modal-sheet').scrollTop = 0;
  }

  showInput();
}
