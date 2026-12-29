// Daily plan (Dec 28): what to do this morning and tonight, in priority order. Fixed
// rules worked out on the phone from Marco's own history: no server, no Claude call.
//   Must do      his required PT every day, then whatever is most due until his time
//                limit is used, counted with his own measured times.
//   Three tiers  everything else, most due first, about 10 minutes per tier.
//   Tonight      anything required that was missed, the nightly arm work, then stretches.
// Pure: the caller passes the data in.
import { MORNING_SECTIONS, averageMs, doneItems } from './morning.js';

export const LIMITS = [15, 30, 45];
export const NIGHT_LIMIT = 15;

// key: [seconds until he has timed it, how often in days, importance, flags]
//   must   required every morning        rest   a day off between (shoulder strength)
//   hard   moved down when he is tired   night  part of every night
//   stretch can fill the night list      add    loads the adductors
//   arm    counts as Daily PT's 3rd shoulder/arm item (isometrics and pronation are the
//          other two)                    mob    counts for the Mobility list
const RULES = {
  pogo: [60, 1, 4], twists: [45, 1, 4], waves: [45, 1, 4], elephant: [60, 1, 4], squat: [60, 1, 4], squattwist: [45, 1, 4], tspine: [60, 1, 4, 'mob'],
  cossack: [75, 1, 4, 'add'], pancake: [75, 1, 4, 'add'], wgs: [90, 1, 4.5, 'mob'], catcow: [45, 1, 4], needle: [130, 1, 4.5, 'arm'],
  dislocates: [45, 1, 4], trunk: [45, 1, 4],
  ball: [120, 2, 3, 'stretch'], kot: [100, 1, 3], kotside: [60, 1, 2.5], circles: [60, 1, 2.5], calf: [60, 2, 3, 'stretch'],
  reach: [75, 2, 3, 'stretch'], baby: [60, 2, 3, 'stretch'], cop: [330, 1, 5, 'must'], star: [180, 2, 4, 'hard'],
  seatedhip: [75, 1, 5, 'must'], kneeling: [150, 1, 5, 'must'], thomas: [150, 1, 5, 'must'], pigeon: [120, 1, 5, 'must'],
  overcoming: [90, 1, 5, 'must night'], pronation: [120, 1, 5, 'must'], brachio: [240, 1, 2.5, 'arm'],
  bander: [75, 2, 3, 'rest'], bandir: [75, 2, 3, 'rest'], band9er: [75, 2, 3, 'rest'],
  lat: [60, 2, 3, 'stretch'], wristband: [75, 3, 2], rolls: [180, 4, 2, 'stretch'], flexbar: [300, 1, 1.5, 'night'],
  wrist: [150, 1, 2.5, 'night'], rower: [150, 2, 3, 'rest arm'], postural: [180, 4, 3, 'arm'], wally: [90, 4, 3, 'rest arm'],
  nerve: [90, 10, 2, 'arm'], swivels: [60, 2, 2.5, 'mob'],
};
// On the plan but not in the worksheet: the rest of his at-home PT, and wrist care.
const EXTRA_ITEMS = [
  ['wrist', 'Wrist care, pain-free range only', 'Figure eights and side to side, 10 each way. Then push the back of your hand up into your other hand, wrist straight, 3 × 30 sec at half effort', []],
  ['rower', 'Band row to rotation to press', '', ['ex-row-er-press']],
  ['postural', 'Postural ball series', 'Pec flys, reaches, snow angels', ['ex-postural-ball']],
  ['wally', 'Wall Y, band at wrists', '2 × 10', ['ex-wall-y-band']],
  ['nerve', 'Radial nerve glides', '3 × 10, gentle', ['ex-radial-nerve-glides']],
  ['swivels', 'Hip swivels', '', ['ex-hip-swivels']],
];
// Always placed right behind its partner, never on its own.
const AFTER = { squattwist: 'squat' };
const RENAMED = { ninety: 'seatedhip' }; // saved runs from before Dec 29
const COP_ROUNDS = { 2: '2 rounds: right 30 sec, 10 bridges, left 30 sec', 3: '3 rounds: right 30 sec, 10 bridges, left 30 sec' };
export const setRounds = (it, n) => { it.rounds = n; it.dose = COP_ROUNDS[n]; it.scale = n / 3; };

export const CATALOG = [
  ...MORNING_SECTIONS.flatMap(s => s.items), ...EXTRA_ITEMS,
].map(([key, name, dose = '', exerciseIds = []]) => {
  const [est, every, weight, flags = ''] = RULES[key];
  return { key, name, dose, exerciseIds, est, every, weight, flags: flags.split(' ') };
});
const has = (it, f) => it.flags.includes(f);
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const addDays = (key, n) => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const logged = ex => (ex.sets || []).filter(s => s && (s.done || s.weight != null || s.reps != null || s.seconds != null)).length;

// Every date each item was done: timed runs, PT / Mobility ticks, and logged workouts.
export function doneDates({ runs = [], goals = [], checks = {}, sessions = [] }) {
  const out = Object.fromEntries(CATALOG.map(it => [it.key, new Set()]));
  for (const r of runs) for (const it of doneItems(r)) out[RENAMED[it.key] || it.key]?.add(r.date);
  for (const it of CATALOG) {
    if (!it.exerciseIds.length) continue;
    const ids = new Set(it.exerciseIds);
    for (const s of sessions) if ((s.exercises || []).some(ex => ids.has(ex.exerciseId) && logged(ex))) out[it.key].add(s.date);
    for (const g of goals) for (const gi of g.items || []) {
      if (!(gi.exerciseIds || []).some(id => ids.has(id))) continue;
      for (const [date, ticked] of Object.entries(checks[g.id] || {})) if (ticked.includes(gi.id)) out[it.key].add(date);
    }
  }
  return out;
}

const SHOULDER = /shoulder|bench|lateral-raise|rear-delt|face-pull|yt-raise|push-ups|arnold|landmine-press|cable-press|db-press|kb-press|fly/;
const ADDUCTOR = /copenhagen|adduction|lateral-lunge|goblet/;
export function loadOn(sessions, date) {
  const exs = (sessions || []).filter(s => s.date === date).flatMap(s => s.exercises || []);
  const sets = re => exs.filter(ex => re.test(ex.exerciseId)).reduce((n, ex) => n + logged(ex), 0);
  return { shoulder: sets(SHOULDER) >= 6, adductor: sets(ADDUCTOR) >= 3 };
}

function toItem(it, est, opts) {
  const o = { key: it.key, name: it.name, dose: it.dose, exerciseIds: it.exerciseIds, est };
  if (it.key === 'cop') { setRounds(o, opts.tired ? 2 : 3); o.est = Math.round(est * o.scale); }
  return o;
}
const sum = items => items.reduce((n, it) => n + it.est, 0);
const TIERS = [['t1', 'Do these if you have time'], ['t2', 'Good to add'], ['t3', 'Only if you have lots of time']];

// data: { runs, goals, checks, sessions }; opts: { limit, tired, threw }.
export function buildPlan(data, today, opts = {}, slot = 'morning') {
  const night = slot === 'night';
  const limit = (night ? NIGHT_LIMIT : opts.limit || 30) * 60;
  const avg = averageMs(data.runs);
  const estOf = it => Math.round(avg[it.key] ? avg[it.key] / 1000 : it.est);
  const dates = doneDates(data);
  const load = loadOn(data.sessions, addDays(today, -1));
  const armRest = load.shoulder || !!opts.threw;
  const doneToday = it => dates[it.key].has(today);
  const lastBefore = it => [...dates[it.key]].filter(d => d < today).sort().pop() || null;
  const score = it => {
    const last = lastBefore(it);
    const days = last ? daysBetween(last, today) : null;
    let s = it.weight * (days == null ? 2.5 : Math.min(3, days / it.every));
    if (has(it, 'rest') && (armRest || days === 1)) s *= 0.1;
    if (has(it, 'add') && load.adductor) s *= 0.3;
    if (has(it, 'hard') && opts.tired) s *= 0.3;
    return s;
  };
  const order = new Map(CATALOG.map((it, i) => [it.key, i]));
  const byOrder = (a, b) => order.get(a.key) - order.get(b.key);

  // Tonight leaves out what was done today, except the arm and wrist work done twice.
  const twice = ['overcoming', 'wrist'];
  const partners = it => CATALOG.filter(x => AFTER[x.key] === it.key);
  const estWith = it => [it, ...partners(it)].reduce((n, x) => n + estOf(x), 0);
  const pool = CATALOG.filter(it => !night || twice.includes(it.key) || !doneToday(it))
    .filter(it => !night || has(it, 'must') || has(it, 'night') || has(it, 'stretch'));
  const ranked = pool.filter(it => !AFTER[it.key]).map(it => ({ it, s: score(it) })).sort((a, b) => b.s - a.s || byOrder(a.it, b.it)).map(x => x.it);
  const must = ranked.filter(it => has(it, 'must') || (night && has(it, 'night')));
  const picked = new Set(must.map(it => it.key));
  let used = must.reduce((n, it) => n + toItem(it, estOf(it), opts).est, 0);
  const pick = it => { for (const x of [it, ...partners(it)]) picked.add(x.key); used += estWith(it); };
  const free = it => !picked.has(it.key) && !(has(it, 'rest') && armRest);
  // Doing the morning must-do list always finishes Daily PT, and Mobility from 30 min up
  // (seated hip rotations are its first item), so the checklists never need separate work.
  if (!night) {
    ranked.filter(it => has(it, 'arm') && free(it)).slice(0, 1).forEach(pick);
    if (limit >= 1800) ranked.filter(it => has(it, 'mob') && free(it)).slice(0, 2).forEach(pick);
  }
  for (const it of ranked) if (free(it) && used + estWith(it) <= limit) pick(it);
  const mustItems = pool.filter(it => picked.has(it.key)).sort(byOrder).map(it => toItem(it, estOf(it), opts));
  const tiers = TIERS.map(([id, title]) => ({ id, title, items: [] }));
  let acc = 0;
  for (const it of ranked) {
    if (picked.has(it.key)) continue;
    tiers[acc < 600 ? 0 : acc < 1200 ? 1 : 2].items.push(...[it, ...partners(it)].map(x => toItem(x, estOf(x), opts)));
    acc += estWith(it);
  }
  const notes = [];
  if (!night && opts.tired) notes.push('Tired today: Copenhagens drop to 2 rounds.');
  if (armRest) notes.push(`${opts.threw ? 'You threw' : 'You worked your shoulders'} yesterday, so band work waits.`);
  if (!night && load.adductor) notes.push('You trained your adductors yesterday, so extra adductor work moved down.');
  const sections = [{ id: 'must', title: 'Must do', items: mustItems }, ...tiers].filter(s => s.items.length);
  return { slot, date: today, sections, mustSec: sum(mustItems), limitSec: limit, timed: Object.keys(avg).length, notes };
}

// Today's lift: the other half of the body from last time, the A or B day done least
// recently, and a rest day after two lifting days in a row.
const DAYS = { arms: [['tpl-arm-a-thrower', 'tpl-arm-a'], ['tpl-arm-b-pitching', 'tpl-arm-b']], legs: [['tpl-legs-a-pitching', 'tpl-legs-a'], ['tpl-legs-b-pitching', 'tpl-legs-b']] };
export function suggestWorkout(sessions, templates, today, opts = {}) {
  const lifts = (sessions || []).filter(s => DAYS[s.bodyPartGroup] && !String(s.templateId || '').startsWith('tpl-pt') && s.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const on = d => lifts.some(s => s.date === d);
  if (on(today)) return { done: true, text: 'Workout done today' };
  const y = addDays(today, -1);
  if (on(y) && on(addDays(today, -2))) return { rest: true, text: 'Rest day', why: 'You lifted the last two days.' };
  const last = lifts[0];
  let group = last && last.bodyPartGroup === 'legs' ? 'arms' : 'legs';
  if (group === 'arms' && opts.threw) {
    if (last.date === y) return { rest: true, text: 'Rest day', why: 'You threw and trained legs yesterday.' };
    group = 'legs';
  }
  const lastOf = ids => lifts.find(s => ids.includes(s.templateId))?.date || '';
  const [a, b] = DAYS[group];
  const ids = lastOf(b) < lastOf(a) ? b : a;
  const tpl = ids.map(id => (templates || []).find(t => t.id === id)).find(Boolean);
  if (!tpl) return null;
  const n = last ? daysBetween(last.date, today) : null;
  const why = !last ? '' : `Last lift was ${last.bodyPartGroup}, ${n === 1 ? 'yesterday' : `${n} days ago`}.${n >= 6 || opts.tired ? ' Go lighter.' : ''}`;
  return { templateId: tpl.id, text: tpl.name, why };
}

export function planNoteFor(plan, workout) {
  if (!plan) return '';
  const lines = plan.sections.map(s => `- ${s.title}: ${s.items.map(it => it.name).join(', ')}`);
  return `App's plan for this ${plan.slot} (fixed rules; explain or adjust it if asked):\n${lines.join('\n')}${workout ? `\n- Suggested lift: ${workout.text}. ${workout.why || ''}` : ''}`;
}
