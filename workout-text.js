// Turns plain workout notes ("Bench 3x8 135") into templates, with no AI. Pure: no DOM, no DB.
// Anything it cannot place is returned in `skipped`, so the preview can show it instead of
// losing it silently.

const DAY_WORDS = new Set(('day a b c d 1 2 3 4 5 6 7 one two three four five six monday tuesday wednesday thursday friday saturday sunday '
  + 'mon tue tues wed thu thur thurs fri sat sun push pull leg legs upper lower body full arm arms chest back shoulder shoulders bi bis tri tris '
  + 'biceps triceps glutes quads hamstrings core abs workout workouts session week heavy light and pitching lifting lift gym').split(' '));
const NOISE = /^(rest|warm[\s-]?up|cool[\s-]?down|notes?|tempo|superset|super set|circuit|giant set|repeat|rpe|total|time|date)\b/i;
const ABBR = { db: 'dumbbell', dbs: 'dumbbell', bb: 'barbell', kb: 'kettlebell', mb: 'medicine ball', ohp: 'overhead press', rdl: 'romanian deadlift', rdls: 'romanian deadlift', pushup: 'push up', pushups: 'push up', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', situp: 'sit up', situps: 'sit up', pulldown: 'pull down', pulldowns: 'pull down', pushdown: 'push down', pushdowns: 'push down', flys: 'fly', flies: 'fly', flyes: 'fly' };
const SEC = '(?:s|secs?|seconds?)';
const MIN = '(?:m|mins?|minutes?)';
const TIME = `(?:${SEC}|${MIN})`;
const WT = '(?:lbs?|pounds?|#|kgs?|kilos?)';
const N = '\\d+(?:\\.\\d+)?';

// Same movement, different typing: case, punctuation, plurals, word order and common short forms.
export function nameKey(name) {
  return String(name || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .flatMap(w => (ABBR[w] || w).split(' '))
    .map(w => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .sort().join(' ');
}

const toLb = (v, unit) => (/^k/i.test(unit || '') ? Math.round(Number(v) * 2.2046) : Number(v));
const toSec = (v, unit) => Math.round(Number(v) * (/^m/i.test(unit) ? 60 : 1));

// Read the numbers out of one line. Returns what is left over as the name.
function readLine(line) {
  const r = { sets: null, reps: null, seconds: null, weight: null, perSide: false, scheme: false, bare: 0 };
  let s = ` ${line} `;
  const take = (re, fn) => { let hit = false; s = s.replace(re, (...m) => { hit = true; fn(m); return ' ~ '; }); return hit; };

  take(/[,(]?\s*\b(?:each|per|ea\.?|every)(?:\s+(?:side|leg|arm|way|direction))?\b\.?\s*\)?|\/\s*(?:side|leg|arm)\b/gi, () => { r.perSide = true; });
  take(/\b(?:set\s*#?\s*\d+\s*[:.)-])/gi, () => {});

  // 135x8x3 (weight first) or 3x8x135 (sets first)
  take(new RegExp(`(${N})\\s*${WT}?\\s*x\\s*(\\d+)\\s*x\\s*(${N})\\s*(${WT})?(?![\\w.])`, 'gi'), m => {
    r.scheme = true;
    if (Number(m[1]) > 15) { r.weight ??= toLb(m[1], m[4]); r.reps ??= Number(m[2]); r.sets = (r.sets || 0) + Number(m[3]); }
    else { r.sets = (r.sets || 0) + Number(m[1]); r.reps ??= Number(m[2]); r.weight ??= toLb(m[3], m[4]); }
  });
  // 3x30 sec, 3 sets of 45s, 3 x 1 min
  take(new RegExp(`(\\d+)\\s*(?:sets?)?\\s*(?:x|of)\\s*(${N})(?:\\s*-\\s*${N})?\\s*(${TIME})\\b`, 'gi'), m => {
    r.scheme = true; r.sets = (r.sets || 0) + Number(m[1]); r.seconds ??= toSec(m[2], m[3]);
  });
  // 3 x failure
  take(/(\d+)\s*(?:sets?)?\s*(?:x|of|to)\s*(?:failure|amrap|max)\b/gi, m => { r.scheme = true; r.sets = (r.sets || 0) + Number(m[1]); });
  // 3x8, 3x8-10, 3x12/10/8, 3 sets of 8 reps; or 135x8 (one set at a weight)
  take(new RegExp(`(${N})\\s*(${WT})?\\s*(?:sets?)?\\s*(?:x|of)\\s*(\\d+)((?:\\s*[-/,]\\s*\\d+)*)(?!\\s*x|[\\w.]|\\s*${WT})\\s*(?:reps?\\b)?`, 'gi'), m => {
    r.scheme = true;
    const a = Number(m[1]);
    if (m[2] || a > 15) { r.weight ??= toLb(m[1], m[2]); r.reps ??= Number(m[3]); r.sets = (r.sets || 0) + 1; }
    else { r.sets = (r.sets || 0) + a; r.reps ??= Number(m[3]); }
  });
  take(new RegExp(`@?\\s*(${N})\\s*(${WT})(?![\\w])`, 'gi'), m => { r.weight ??= toLb(m[1], m[2]); });
  take(new RegExp(`@\\s*(${N})(?![\\w.%])`, 'g'), m => { r.weight ??= Number(m[1]); });
  take(/(\d+)\s*sets?\b/gi, m => { r.scheme = true; r.sets ??= Number(m[1]); });
  take(/(\d+)(?:\s*-\s*\d+)?\s*reps?\b/gi, m => { r.scheme = true; r.reps ??= Number(m[1]); });
  take(new RegExp(`(${N})\\s*(${TIME})\\b`, 'gi'), m => { r.scheme = true; r.seconds ??= toSec(m[1], m[2]); });
  // 12/10/8: one number per set
  if (r.sets == null) take(/(?<![\w/])(\d+)((?:\s*[/,]\s*\d+){1,})(?![\w/]|\s*[a-z])/gi, m => { r.scheme = true; r.sets ??= 1 + m[2].match(/\d+/g).length; r.reps ??= Number(m[1]); });
  // A lone number next to the sets is the weight: "Bench 3x8 135" or "Bench 135 3x8".
  if (r.scheme && r.weight == null) take(/(?<=~[\s,:–-]*)(\d+(?:\.\d+)?)(?=\s*(?:~|$))|(?<=[a-z)]\s+)(\d+(?:\.\d+)?)(?=\s*~)/i, m => { r.weight = Number(m[1] ?? m[2]); });

  if (r.seconds != null) r.reps = null;
  const parts = s.split('~').map(p => p.replace(/^[\s,:;.@–—-]+|[\s,:;@–—-]+$/g, '').trim()).filter(p => /[a-z]{2}/i.test(p));
  r.name = (parts[0] || '').replace(/\(\s*\)/g, '').replace(/\s*\($/, '').replace(/\s{2,}/g, ' ').trim();
  return r;
}

// "Bench <tab> 3 <tab> 8 <tab> 135", from a table or spreadsheet.
function readCells(line) {
  const cells = line.split(/\t|\|/).map(c => c.trim()).filter(Boolean);
  if (cells.length < 3 || !/[a-z]{2}/i.test(cells[0]) || !/^\d+$/.test(cells[1])) return null;
  const m = cells[2].match(new RegExp(`^(${N})(?:\\s*-\\s*\\d+)?\\s*(${TIME})?`, 'i'));
  if (!m) return null;
  const w = (cells[3] || '').match(new RegExp(`^(${N})\\s*(${WT})?$`, 'i'));
  return { name: cells[0], sets: Number(cells[1]), reps: m[2] ? null : Math.round(Number(m[1])), seconds: m[2] ? toSec(m[1], m[2]) : null, weight: w ? toLb(w[1], w[2]) : null, perSide: false, scheme: true };
}

const isDayName = t => {
  const words = t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  return words.length <= 8 && /[a-z]{3}/i.test(t) && words.every(w => DAY_WORDS.has(w));
};

function guessGroup(name, exercises, groupOf) {
  if (/\b(legs?|lower|squat|glutes?|quads?)\b/i.test(name)) return 'legs';
  if (/\b(core|abs?)\b/i.test(name)) return 'core';
  if (/\b(push|pull|upper|arms?|chest|back|shoulders?)\b/i.test(name)) return 'arms';
  const n = { arms: 0, legs: 0, core: 0 };
  for (const e of exercises) {
    const g = groupOf(e.name) || (/squat|lunge|leg|calf|deadlift|glute|hip|hamstring|step[\s-]?up/i.test(e.name) ? 'legs' : /plank|crunch|sit[\s-]?up|\bab\b|core|dead bug/i.test(e.name) ? 'core' : 'arms');
    if (g in n) n[g]++;
  }
  return n.legs > n.arms && n.legs >= n.core ? 'legs' : n.core > n.arms ? 'core' : 'arms';
}

// library: [{ name, bodyPartGroup }], used to tell an exercise from a heading and to pick the group.
// Returns { workouts: [{ name, group, exercises: [{ name, sets, reps, seconds, weight, perSide }] }], skipped: [line] }.
export function parseWorkoutText(text, library = []) {
  const lib = new Map(library.map(e => [nameKey(e.name), e]));
  const lines = String(text || '').slice(0, 20000).replace(/\r/g, '').split('\n').map(raw => {
    let t = raw.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[×✕✖]/g, 'x').replace(/[‐‑‒–—]/g, '-').replace(/\*\*|__/g, '').trim();
    const hash = /^#{1,6}\s+/.test(t);
    const bullet = /^(?:[-*+•◦▪‣●○☐☑✓✔]|\[[ x]?\]|\d{1,2}[.)](?=\s))\s*/i.test(t);
    t = t.replace(/^#{1,6}\s+/, '').replace(/^(?:[-*+•◦▪‣●○☐☑✓✔]\s*|\[[ x]?\]\s*|\d{1,2}[.)]\s+)+/i, '').trim();
    const r = readCells(t) || readLine(t);
    return { t, hash, bullet, ...r };
  });

  const workouts = []; const skipped = [];
  let cur = null; let last = null;
  const open = name => { cur = { name, exercises: [] }; workouts.push(cur); last = null; };
  const nextFull = i => lines.slice(i + 1).find(l => l.t);

  lines.forEach((l, i) => {
    if (!l.t) return;
    const label = l.t.replace(/[:\s]+$/, '');
    const next = nextFull(i);
    const known = lib.has(nameKey(label));
    const numbersNext = next && next.scheme && !next.name;   // "Bench" with "3x8 135" under it
    const startsBlock = i === 0 || !lines[i - 1].t;

    if (NOISE.test(l.t)) { skipped.push(l.t); return; }
    if (/^(exercise|movement|name)\b.*\b(sets?|reps?)\b/i.test(l.t)) return;   // table header row
    // A day name wins over numbers in it ("Day 1: Push").
    if (!numbersNext && !known && !l.bullet && !l.scheme && (l.hash || isDayName(label) || /:$/.test(l.t)
      || (startsBlock && next && lines[i + 1]?.t && (next.scheme || next.bullet)))) { open(label.slice(0, 60)); return; }

    if (!l.name) {
      if (l.scheme && last) {
        // Numbers on their own line belong to the exercise above; further lines add sets.
        last.sets = (last.fromBelow ? last.sets : 0) + (l.sets || 1);
        last.fromBelow = true;
        for (const k of ['reps', 'seconds', 'weight']) last[k] ??= l[k];
        last.perSide ||= l.perSide;
      } else skipped.push(l.t);
      return;
    }
    // No numbers and not a known exercise: keep it only when it is short enough to be a name.
    if (!l.scheme && !known && l.weight == null && !numbersNext && (l.name.split(' ').length > 6 || /[.!?]$/.test(l.t))) { skipped.push(l.t); return; }
    if (!cur) open('');
    last = { name: l.name.slice(0, 80), sets: l.sets, reps: l.reps, seconds: l.seconds, weight: l.weight, perSide: l.perSide };
    cur.exercises.push(last);
  });

  const groupOf = n => lib.get(nameKey(n))?.bodyPartGroup;
  const out = workouts.filter(w => w.exercises.length).slice(0, 20);
  for (const w of workouts) if (!w.exercises.length && w.name) skipped.push(w.name);
  return {
    workouts: out.map((w, i) => ({
      name: w.name || (out.length > 1 ? `My workout ${i + 1}` : 'My workout'),
      group: guessGroup(w.name, w.exercises, groupOf),
      exercises: w.exercises.slice(0, 60).map(({ fromBelow, ...e }) => ({ ...e, sets: Math.min(20, Math.max(1, e.sets || 3)) })),
    })),
    skipped,
  };
}
