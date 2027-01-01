// claude-api.js
import Anthropic from './vendor/anthropic-sdk.js';
import { cardioLine, liftingMinutes, cardioMinutes } from './cardio.js';

const SYSTEM_BASE = `You are a personal fitness coach. Priority order: (1) injury prevention — flag anything that risks aggravating a known issue; (2) keeping the athlete active, strong, and progressing. Be direct and specific: reference actual exercises, weights, and trends from the logged data. No generic advice, no disclaimers. Keep responses under 200 words — this is read on a phone.`;

export function buildSessionSummary(session) {
  const title = session.workoutLabel ? `${session.templateName} — ${session.workoutLabel}` : session.templateName;
  const lines = [`${session.date} — ${title}`];
  for (const ex of session.exercises) {
    const setStrs = ex.sets.map(s => {
      if (s.seconds != null) return `${s.seconds}s`;
      if (s.side) return `${s.weight}×${s.reps} (${s.side})`;
      return `${s.weight}×${s.reps}${s.isDropSet ? ' (drop)' : ''}`;
    });
    const notePart = ex.notes ? ` — note: ${ex.notes}` : '';
    lines.push(`  ${ex.exerciseName}: ${setStrs.join(', ')}${notePart}`);
  }
  for (const c of session.cardio || []) lines.push(`  Cardio: ${cardioLine(c)}`);
  const lift = liftingMinutes(session);
  if (lift != null && (session.cardio || []).length) lines.push(`  Time: ${lift} min lifting + ${Math.round(cardioMinutes(session))} min cardio`);
  if (session.sessionNotes) lines.push(`  Session notes: "${session.sessionNotes}"`);
  return lines.join('\n');
}

const fmtPace = mpm => {
  if (!(mpm > 0)) return '—';
  const m = Math.floor(mpm);
  const s = Math.round((mpm - m) * 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
};

// First-half vs second-half pace drift from cached splits (empty string if no splits).
function runFade(run) {
  const splits = run.stravaDetail && run.stravaDetail.splits;
  if (!splits || splits.length < 2) return '';
  const mid = Math.floor(splits.length / 2);
  const avg = arr => arr.reduce((a, s) => a + (s.paceMinPerMile || 0), 0) / arr.length;
  const diffSec = Math.round((avg(splits.slice(mid)) - avg(splits.slice(0, mid))) * 60);
  if (Math.abs(diffSec) <= 5) return 'even splits';
  return diffSec > 0 ? `faded ${diffSec}s/mi in the 2nd half` : `negative split (${-diffSec}s/mi faster 2nd half)`;
}

// One-line run summary for the Coach: distance, pace, HR, cadence, elevation, effort, fade.
export function buildRunSummary(run) {
  const parts = [`${run.distanceMiles} mi`, `${fmtPace(run.paceMinPerMile)}/mi`];
  if (run.avgHr != null) parts.push(`HR ${run.avgHr}${run.maxHr != null ? `/${run.maxHr}` : ''}`);
  if (run.avgCadence != null) parts.push(`${Math.round(run.avgCadence * 2)} spm`);
  if (run.elevationGain != null) parts.push(`${Math.round(run.elevationGain)}m elev`);
  if (run.perceivedEffort != null) parts.push(`effort ${run.perceivedEffort}/10`);
  const fade = runFade(run);
  return `${run.date} — Run: ${parts.join(', ')}${fade ? `; ${fade}` : ''}`;
}

// The check-in is free text: the athlete tells the whole story (sleep, illness,
// time of day, what they want) and the coach decides what fits today. It is not
// tied to one body part, so mixed sessions are normal.
const CHECKIN_GUIDE = `This is a daily check-in. The athlete describes how they feel, how they slept, what is going on and what they want. Recent sessions across ALL body areas are included. Recommend what fits today: a full session, a short one, a mix of arms, legs and core, just their PT, or rest. Do not default to a single body part; mix areas whenever that serves them. If they should train, end with a short outline of the session (exercise names with sets x reps) so it can be built in one tap.`;

export function buildPreWorkoutContext(recentSessions, userNote, healthContext, readinessNote = '', recentRuns = []) {
  const base = `${SYSTEM_BASE}\n\n${CHECKIN_GUIDE}`;
  const system = healthContext ? `${base}\n\n${healthContext}` : base;
  const sessionBlock = recentSessions.map(buildSessionSummary).join('\n\n');
  const runsBlock = recentRuns.length ? `\n\nRecent runs:\n${recentRuns.map(buildRunSummary).join('\n')}` : '';
  const readinessBlock = readinessNote ? `\n\n${readinessNote}` : '';
  const userMessage = `Recent training sessions (all body areas, newest first):\n\n${sessionBlock}${runsBlock}${readinessBlock}\n\n---\nCheck-in: ${userNote}`;
  return { system, userMessage };
}

export function buildPostWorkoutContext(justFinished, recentSessions, healthContext) {
  const system = healthContext ? `${SYSTEM_BASE}\n\n${healthContext}` : SYSTEM_BASE;
  const sessionBlock = recentSessions.map(buildSessionSummary).join('\n\n');
  const userMessage = `Recent sessions for context:\n\n${sessionBlock}\n\n---\nJust completed:\n\n${buildSessionSummary(justFinished)}\n\nPlease give me a post-workout debrief — what went well, what to watch, and a recommendation for next session.`;
  return { system, userMessage };
}

// Debrief for a single run, opened from the run's detail view.
export function buildRunDebriefContext(run, recentRuns, healthContext) {
  const system = healthContext ? `${SYSTEM_BASE}\n\n${healthContext}` : SYSTEM_BASE;
  const history = (recentRuns || []).filter(r => r.id !== run.id).slice(0, 6).map(buildRunSummary).join('\n');
  const userMessage = `Recent runs for context:\n${history || '(none yet)'}\n\n---\nThis run:\n${buildRunSummary(run)}\n\nGive me a short debrief on this run — pacing, effort vs heart rate, and one specific thing to work on next run. Reference the actual numbers.`;
  return { system, userMessage };
}

export async function callClaude(system, userMessage, apiKey, maxTokens = 400) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const MAX_RETRIES = 2;
  let lastErr;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await client.messages.create({
        model: 'claude-sonnet-5',
        max_tokens: maxTokens,
        // Thinking OFF: keeps the coach fast (no reasoning pause) and the response a
        // single text block for these JSON/text tasks. Sonnet 5 is a straight quality
        // upgrade over 4.6 at the same speed with thinking disabled.
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: userMessage }]
      });
      // Return the first text block (robust even if a non-text block ever leads).
      const textBlock = (response.content || []).find(b => b.type === 'text');
      return textBlock ? textBlock.text : '';
    } catch (err) {
      lastErr = err;
      const msg = (err.message || '').toLowerCase();
      const retryable = msg.includes('timeout') || msg.includes('stream') || msg.includes('connection') || msg.includes('network') || (err.status >= 500);
      if (!retryable || attempt === MAX_RETRIES) throw err;
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export async function buildAdjustedWorkoutTemplate(template, exerciseDefs, sorenessNote, healthContext, apiKey) {
  const system = `You are a fitness coach adjusting workout templates based on athlete condition. Return ONLY valid JSON — no prose, no markdown.${healthContext ? '\n\n' + healthContext : ''}`;
  const exLines = template.exercises.map((tplEx, idx) => {
    const def = exerciseDefs.find(e => e.id === tplEx.exerciseId) || {};
    const name = def.name || tplEx.exerciseId;
    const weight = tplEx.defaultWeight ? `@ ${tplEx.defaultWeight} lbs` : '(bodyweight)';
    const reps = tplEx.defaultSeconds ? `${tplEx.defaultSets} × ${tplEx.defaultSeconds}s` : `${tplEx.defaultSets} × ${tplEx.targetReps || '?'} reps`;
    return `${idx}. ${name} — ${reps} ${weight}`;
  }).join('\n');
  const userMessage = `Athlete condition: "${sorenessNote}"\n\nTemplate: ${template.name}\nExercises:\n${exLines}\n\nReturn a JSON array. Only include exercises that need adjustment. Format: [{"idx": <number>, "defaultWeight": <number|null>, "targetReps": <number|null>, "skip": <boolean>, "note": <string>}]. Conservative approach — reduce load 20-30% for sore muscles, skip if clearly aggravating.`;
  const response = await callClaude(system, userMessage, apiKey);
  const jsonMatch = response.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return null;
  return JSON.parse(jsonMatch[0]);
}

// Parse a coach's goal-suggestion reply (a JSON array, possibly wrapped in
// prose) into clean daily-goal objects. Returns [] on anything unparseable.
export function parseGoalSuggestions(text) {
  const m = (text || '').match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(g => g && typeof g.title === 'string' && g.title.trim())
      .map(g => ({
        title: String(g.title).trim(),
        target: Math.max(1, Math.round(Number(g.target) || 1)),
        unit: g.unit ? String(g.unit).trim() : '',
        why: g.why ? String(g.why).trim() : '',
      }))
      .slice(0, 4);
  } catch { return []; }
}

export function buildGoalSuggestionPrompt(healthContext, recentSummaries, painNote, currentGoalTitles = []) {
  const system = `You are a fitness coach proposing simple DAILY goals for an athlete. Return ONLY a JSON array — no prose, no markdown. Each element: {"title": string, "target": number (daily count; 1 means a yes/no habit), "unit": string (short, e.g. "hangs", "min", "sessions", or ""), "why": string (one short sentence)}. Propose 2-3 goals that fit their profile, training, and any flagged pain. Favor injury prevention and consistency. Do not duplicate existing goals.${healthContext ? '\n\n' + healthContext : ''}`;
  const userMessage = `Recent training:\n${recentSummaries || '(no recent sessions)'}\n\n${painNote || 'No active pain.'}\n\nExisting daily goals: ${currentGoalTitles.length ? currentGoalTitles.join(', ') : 'none'}\n\nPropose 2-3 daily goals as a JSON array.`;
  return { system, userMessage };
}

export async function buildGoalSuggestions(healthContext, recentSummaries, painNote, currentGoalTitles, apiKey) {
  const { system, userMessage } = buildGoalSuggestionPrompt(healthContext, recentSummaries, painNote, currentGoalTitles);
  const response = await callClaude(system, userMessage, apiKey);
  return parseGoalSuggestions(response);
}

// ── Coach builds a workout ────────────────────────────────────────────────────
// The coach designs a full workout from a natural-language request, choosing from
// the athlete's exercise library (and proposing new exercises when needed), and it
// becomes a real, startable template.

// Render the athlete's saved templates so the coach can reference them by name
// (e.g. "combine Legs A and Legs B"). Compact on purpose — names + sets×reps only
// (the coach estimates weight itself) — to keep the request within the token cap.
export function formatSavedWorkouts(templates, exerciseDefs) {
  if (!templates || !templates.length) return '';
  const defById = new Map((exerciseDefs || []).map(e => [e.id, e]));
  const lines = templates.map(t => {
    const exes = (t.exercises || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(x => {
      const d = defById.get(x.exerciseId);
      const nm = (d?.name || x.exerciseId || '').replace(/_/g, ' ');
      const side = d?.isUnilateral ? '/side' : '';
      const scheme = d?.isTimed
        ? `${x.defaultSets}×${x.defaultSeconds ?? '?'}s${side}`
        : `${x.defaultSets}×${x.targetReps ?? '?'}${side}`;
      const link = x.supersetId ? '+' : ''; // marks a supersetted move so the coach can preserve pairings
      return `${link}${nm} ${scheme}`;
    });
    return `- ${t.name} (${t.bodyPartGroup}): ${exes.join(', ')}`;
  });
  return `SAVED WORKOUTS (the athlete's existing templates — reference these by name if asked to combine, modify, or base the new workout on them; "+" marks a supersetted move):\n${lines.join('\n')}`;
}

export function buildPrescribedWorkoutPrompt(request, exerciseDefs, healthContext, painNote, templates) {
  const lib = (exerciseDefs || []).map(e => {
    const tags = [e.isTimed && 'timed', e.isUnilateral && 'unilateral', e.isBodyweight && 'bodyweight'].filter(Boolean).join(',');
    return `- ${e.id} — ${e.name} (${e.bodyPartGroup}${tags ? '; ' + tags : ''})`;
  }).join('\n');
  const saved = formatSavedWorkouts(templates, exerciseDefs);
  const system = `You are a fitness coach building ONE workout for an athlete. Return ONLY valid JSON — no prose, no markdown.

STRONGLY prefer exercises from the athlete's LIBRARY, using the exact id — reuse an existing exercise rather than duplicating it. Only add a NEW exercise when nothing in the library fits: set "exerciseId" to null and provide "name" plus the flags isTimed/isUnilateral/isBodyweight.

The athlete may ask you to combine, modify, or base the workout on their SAVED WORKOUTS (listed in the request). When they do, use those templates as the basis: keep the movements they contain unless asked to change them, drop exact duplicates when merging two days, and still return the JSON shape below using LIBRARY ids for every movement you reuse.

Return exactly this shape:
{"name": string, "bodyPartGroup": "arms"|"legs"|"core", "exercises": [{"exerciseId": string|null, "name": string, "bodyPartGroup": "arms"|"legs"|"core", "isTimed": boolean, "isUnilateral": boolean, "isBodyweight": boolean, "sets": number, "reps": number|null, "seconds": number|null, "weight": number|null, "supersetGroup": number|null}]}

A workout may MIX arms, legs and core: the top-level bodyPartGroup is the main area of the session, and each exercise carries its own bodyPartGroup. Rules: use reps for normal moves and seconds (with reps null) for timed holds. Always give "weight" in lbs — your best starting estimate for THIS athlete based on their logged history — for any loaded (non-bodyweight, non-timed) exercise; use null only for bodyweight or timed moves. For a UNILATERAL exercise, "sets" means sets PER SIDE (e.g. 3 = 3 per arm). To superset two exercises, give them the SAME supersetGroup number AND place them adjacent in the list. You may include lighter warm-up / ramp-up sets by giving an exercise extra sets at a lower weight. If the athlete gives a time limit, keep the total number of exercises and sets realistic for that limit. Keep the workout scoped to the request; prioritize injury prevention above all. Output ONLY the JSON object — no explanation before or after.${healthContext ? '\n\n' + healthContext : ''}`;
  const userMessage = `LIBRARY:\n${lib || '(empty — you will need to add new exercises)'}\n\n${saved ? saved + '\n\n' : ''}${painNote || 'No active pain flagged.'}\n\n---\nBuild me this workout: ${request}`;
  return { system, userMessage };
}

// Parse the coach's workout reply (a JSON object, possibly wrapped in prose) into
// a prescription. Returns null on anything unparseable or with no exercises.
export function parsePrescribedWorkout(text) {
  let raw = (text || '').trim();
  if (!raw) return null;
  // Strip a ```json … ``` (or bare ```) code fence if the model wrapped the JSON.
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) raw = fence[1].trim();
  // Try a direct parse first (clean JSON), then fall back to the outermost braces.
  const candidates = [raw];
  const braces = raw.match(/\{[\s\S]*\}/);
  if (braces) candidates.push(braces[0]);
  for (const c of candidates) {
    try {
      const o = JSON.parse(c);
      if (o && Array.isArray(o.exercises) && o.exercises.length) return o;
    } catch { /* try next candidate */ }
  }
  return null;
}

// Turn a parsed prescription + the athlete's existing library into a template plus
// any brand-new exercise definitions to persist. Pure (no DB): the caller saves
// newExercises, then the template. An exercise with an unknown id and no usable
// name is dropped; if nothing resolves, returns null. supersetGroup numbers become
// shared supersetIds. `newId` is injectable for deterministic tests.
const GROUPS = ['arms', 'legs', 'core'];

// Turn a check-in and the coach's answer into a request for the workout builder,
// so "Build this workout" builds what the coach just recommended.
export function buildCheckinBuildRequest(note, advice, statusNote = '') {
  return [
    `The athlete checked in: ${note}`,
    statusNote ? `Their status today:\n${statusNote}` : '',
    `The coach recommended:\n${advice}`,
    'Build the workout the coach recommended, matching its outline and any time limit. Mix arms, legs and core if the recommendation does.',
  ].filter(Boolean).join('\n\n');
}

export function buildTemplateFromPrescription(pres, existingDefs, newId = () => crypto.randomUUID()) {
  if (!pres || !Array.isArray(pres.exercises)) return null;
  const group = GROUPS.includes(pres.bodyPartGroup) ? pres.bodyPartGroup : 'arms';
  const byId = new Map((existingDefs || []).map(e => [e.id, e]));
  // Match on a normalized name so the coach reuses an existing exercise instead of
  // minting a near-duplicate ("Cable Row" → the existing "Seated Cable Rows"),
  // which would otherwise show up as a separate exercise in the Progress tab.
  const normName = n => (n || '').replace(/[_-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const byNorm = new Map((existingDefs || []).map(e => [normName(e.name), e]));
  const newExercises = [];
  const exList = [];
  const groupIdByNum = {};
  for (const pe of pres.exercises) {
    let def = pe.exerciseId ? byId.get(pe.exerciseId) : null;
    if (!def && pe.name) def = byNorm.get(normName(pe.name)) || null; // reuse an existing exercise by name
    if (!def) {
      const name = (pe.name || '').trim();
      if (!name) continue; // unknown id, no name → can't resolve; drop it
      const exGroup = GROUPS.includes(pe.bodyPartGroup) ? pe.bodyPartGroup : group;
      def = {
        id: newId(), name, bodyPartGroup: exGroup, equipment: '', machineId: null,
        unit: pe.isBodyweight ? 'reps' : 'lbs',
        isTimed: !!pe.isTimed, isUnilateral: !!pe.isUnilateral, isBodyweight: !!pe.isBodyweight, notes: '',
      };
      newExercises.push(def);
      byId.set(def.id, def);
      byNorm.set(normName(def.name), def); // so a repeated name later in the same plan reuses this one
    }
    let supersetId = null;
    if (pe.supersetGroup != null) {
      const k = String(pe.supersetGroup);
      supersetId = groupIdByNum[k] || (groupIdByNum[k] = newId());
    }
    const loaded = !def.isTimed && !def.isBodyweight;
    exList.push({
      exerciseId: def.id,
      defaultSets: Math.max(1, Math.round(Number(pe.sets)) || 3),
      targetReps: def.isTimed ? null : (Math.round(Number(pe.reps)) || 10),
      defaultSeconds: def.isTimed ? (Math.round(Number(pe.seconds)) || 30) : null,
      defaultWeight: loaded && Number(pe.weight) > 0 ? Math.round(Number(pe.weight)) : null,
      order: exList.length,
      supersetId,
    });
  }
  if (!exList.length) return null;
  const template = { id: newId(), name: (pres.name || '').trim() || 'Coach Workout', bodyPartGroup: group, exercises: exList, createdAt: 0 };
  return { template, newExercises };
}

export async function buildPrescribedWorkout(request, exerciseDefs, healthContext, painNote, apiKey, templates) {
  const { system, userMessage } = buildPrescribedWorkoutPrompt(request, exerciseDefs, healthContext, painNote, templates);
  // 2500 tokens: a full multi-exercise workout with warm-ups can exceed the old
  // 1200-token cap, which truncated the JSON mid-object and looked like a failure.
  const response = await callClaude(system, userMessage, apiKey, 2500);
  return parsePrescribedWorkout(response);
}

export const APP_HELP_SYSTEM = `You are the in-app help assistant for a personal workout-tracker PWA. Answer the user's how-to / where-do-I question about USING THE APP — briefly and concretely (2-4 sentences), naming the exact tab and button. Do NOT give training or medical advice; for that, point them to the Coach tab. If you don't know, say so.

APP MAP:
- Log tab: tap a template to start a workout; the gear on a template edits it. "Add from my notes" turns pasted notes or a text file into workouts (one exercise per line, no AI key needed). "Marco's workouts (examples)" can be used, edited or removed. "Morning Check-In" card logs how you feel today (sleep/energy/soreness/mood -> a readiness score the Coach uses). "Daily Goals" section adds/tracks daily goals. "This Week" bars + streak. Quick "Log a Run"/"Log a Walk". During a workout: tap the check to complete a set (auto-starts a rest timer with -15s/+15s); "+ Add Exercise"; the X on an exercise removes it; edit date/time and jot session notes; "Finish" opens the post-workout checklist + rating.
- History tab: every logged workout/run/walk. Tap one for detail; you can edit its DATE, CONTEXT TAG, the SESSION NOTES and each EXERCISE'S NOTE (they save automatically on blur), and delete it. Runs and walks also allow editing their notes from History detail.
- Progress tab: 12-week heatmap; Training Load (ACWR) gauge and This Week volume board (each has a "?" explainer button); Lifts to Watch (stalled lifts); per-exercise strength charts + PR board; segmented control to switch body part.
- Coach tab (needs an Anthropic API key set in Settings): Body Check-In (tap a body region to log pain 0-10); Check In with the Coach (one free-text box: say how you feel, how you slept, how much time you have and what you want — e.g. "just over a cold, late night, 40 min, mostly legs and a little arms"; it reads all your recent sessions, readiness, pain and goals, answers, and then "Build this workout" designs it from your exercise library, adding new exercises if needed, mixing arms, legs and core if that fits; you preview it and tap "Start this workout"); Post-Workout Debrief; Goal Coach (suggests daily goals); export a training summary. This is how you get a custom workout without building a template by hand.
- Settings tab: "Ask Marco or suggest a feature" (send Marco a question or a feature idea and read his replies); Anthropic API key; Coach Profile (a persistent note about you and your injuries injected into every Coach request -- the place to record an ONGOING injury like "avoiding arms, forearm strain"); edit Checklists, Exercise Library, Workout Templates; Theme; Data & Privacy (export/restore JSON backup, import from Google Sheets — your data stays on this device).`;

export async function askHelp(question, apiKey) {
  return callClaude(APP_HELP_SYSTEM, question, apiKey);
}

export function buildExportSummary(sessions, runs, walks = []) {
  const byPart = { arms: [], legs: [], core: [] };
  for (const s of sessions) {
    if (byPart[s.bodyPartGroup]) byPart[s.bodyPartGroup].push(s);
  }
  const lines = [`## Training Summary — Last ${sessions.length} sessions\n`];
  for (const [part, partSessions] of Object.entries(byPart)) {
    if (partSessions.length === 0) continue;
    lines.push(`### ${part.charAt(0).toUpperCase() + part.slice(1)} (${partSessions.length} sessions)`);
    for (const s of partSessions.slice(0, 4)) lines.push(buildSessionSummary(s));
    lines.push('');
  }
  if (runs.length > 0) {
    lines.push(`### Runs (${runs.length})`);
    for (const r of runs.slice(0, 4)) lines.push(`${r.date}: ${r.distanceMiles} mi, ${Math.round(r.durationMinutes)} min, effort ${r.perceivedEffort}/10${r.notes ? ` — ${r.notes}` : ''}`);
    lines.push('');
  }
  if (walks.length > 0) {
    const totalMiles = walks.reduce((sum, w) => sum + w.distanceMiles, 0).toFixed(1);
    lines.push(`### Treadmill Walks (${walks.length} sessions, ${totalMiles} mi total)`);
    for (const w of walks.slice(0, 6)) {
      const calPart = w.calories != null ? `, ~${w.calories} cal` : '';
      lines.push(`${w.date}: ${w.distanceMiles} mi, ${Math.round(w.durationMinutes)} min at ${w.speedMph} mph${calPart}${w.notes ? ` — ${w.notes}` : ''}`);
    }
    lines.push('');
  }
  const allNotes = sessions.flatMap(s => [s.sessionNotes, ...s.exercises.map(e => e.notes)]).filter(Boolean);
  if (allNotes.length > 0) {
    lines.push('### Things to flag for your Health Project:');
    for (const note of allNotes.slice(0, 8)) lines.push(`- ${note}`);
  }
  return lines.join('\n');
}
