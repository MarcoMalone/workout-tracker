import { addExercise, getExercise, addTemplate, getTemplate, deleteTemplate, getSetting, setSetting, getAllSessions, saveSession } from './db.js';
import { DAY_START_HOUR, appDayKey } from './appday.js';
import { linkMorningGoals } from './morning.js';
import { rescaleChecklistLog, checklistTarget, checklistCredit } from './metrics.js';

const MIGRATE_V = 6;

// All exercise definitions. These are the REPO-owned fields; on every load they are
// merged over whatever is already in the DB (see upsertLibraryExercise below), which
// preserves the fields the user owns in-app. Never write a bare addExercise() of these
// records — put() is a whole-record replace and silently wipes user edits.
const FOREARM_PICK_IDS = ['ex-claw-grip-plate-raise', 'ex-fingertip-roll-curl', 'ex-grip-spiders'];

export const ALL_EXERCISES = [
  // === ARM EXERCISES (updated to add isBodyweight where applicable) ===
  { id: 'ex-mn-lat-pulldown', name: 'Neutral-Grip Lat Pulldown', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '', variationGroupId: 'grp-lat-pulldown', variationBase: 'Lat Pulldown', variationLabel: 'Neutral-Grip' },
  // Lat-pulldown grip variants — rotate in Arm A (close → machine-neutral → wide).
  { id: 'ex-cg-lat-pulldown', name: 'Close-Grip Lat Pulldown', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Narrow/neutral grip — more lat + lower-lat emphasis.', variationGroupId: 'grp-lat-pulldown', variationBase: 'Lat Pulldown', variationLabel: 'Close-Grip' },
  { id: 'ex-wg-lat-pulldown', name: 'Wide-Grip Lat Pulldown', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Wide pronated grip — upper-back / teres emphasis.', variationGroupId: 'grp-lat-pulldown', variationBase: 'Lat Pulldown', variationLabel: 'Wide-Grip' },
  // Shoulder-stability options for an Arm B choice-swap slot.
  { id: 'ex-half-kneeling-landmine-press', name: 'Half-Kneeling Landmine Press', bodyPartGroup: 'arms', equipment: 'barbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Bar end in the landmine. Kneel on the knee on the SAME side as the pressing arm. Bar starts at the front of the shoulder; press up and forward, reach at the top, ribs down, no leaning back. Start with the empty bar; log the plates you add.' },
  // Thrower / rotational options (Nov 2026). All Planet-Fitness-doable: cable stack only.
  { id: 'ex-half-kneeling-cable-press', name: 'Half-Kneeling Single-Arm Cable Press', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Landmine stand-in when there is no landmine. Pulley at the bottom, kneel facing AWAY from the stack, same-side knee down. Press up and forward at about 45 degrees, ribs down.' },
  { id: 'ex-half-kneeling-cable-row', name: 'Half-Kneeling Single-Arm Cable Row', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Pulley at chest height, single handle. Kneel facing the stack. Reach long at the front so the shoulder blade glides forward, then row to the hip; do not let the torso twist with the pull.' },
  { id: 'ex-cable-speed-rotation', name: 'Explosive Cable Rotation', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Do this FIRST, while fresh. Stand side-on to the stack in your hitting/throwing stance, handle at chest height, arms long. Load into the back hip, then turn through as FAST as you can, hips first. Light weight: speed is the point. Slow return. End the set when you slow down.' },
  { id: 'ex-half-kneeling-cable-lift', name: 'Half-Kneeling Cable Lift', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Rope on the LOW pulley. Kneel side-on, knee nearest the stack up. Pull from the near hip up and across past the far shoulder, turning through the upper back while hips stay square. Controlled, both directions.' },
  // Marco's daily PT drills (Nov 2026): T-spine rotation + cuff/scap stability. Library only, in no template.
  { id: 'ex-thread-the-needle', name: 'Banded Thread the Needle with Sky Rotation', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'From PT. On all fours. Slide one arm under your body and through to the far side, then bring it back, put that hand behind your head and open your chest to the ceiling. Go slowly and breathe out as you open. If you have a band, anchor it to the side and loop it around the working shoulder, as in PT.' },
  { id: 'ex-row-er-press', name: 'Row to External Rotation to Press', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Shoulder stabilizer, from PT. Face the stack, pulley at chest height, LIGHT weight (a band works too). 1) Row with the elbow at shoulder height. 2) Rotate the forearm up until the fist points at the ceiling. 3) Press straight up. Then reverse each step slowly. The elbow never drops below the shoulder. You should feel the back of the shoulder, not the front.' },
  { id: 'ex-bottoms-up-kb-press', name: 'Bottoms-Up KB Press', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Shoulder/cuff stability — kettlebell inverted, grip tight.' },
  // Same id as the old "Semi-Pronated DB Curls" so history/PRs carry over — Marco does
  // regular supinated curls now (Nov 2026); only the name changed.
  { id: 'ex-semi-pronated-db-curls', name: 'DB Bicep Curls', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Lower for 3 seconds to a fully straight elbow. Strength at the long end of the range is the point, so go lighter if you need to.' },
  { id: 'ex-rear-delt-fly-machine', name: 'Rear Delt Fly Machine', bodyPartGroup: 'arms', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-seated-cable-rows', name: 'Close-Grip Seated Row', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Close/neutral grip — mid-back + lat.', variationGroupId: 'grp-seated-row', variationBase: 'Seated Row', variationLabel: 'Close-Grip' },
  { id: 'ex-hammer-curls', name: 'Hammer Curls', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-reverse-cable-flys', name: 'Reverse Cable Flys', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-dead-hangs', name: 'Dead Hangs', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: false, notes: 'While the arm nerves are irritable: keep your feet on the floor or a box and take only part of your weight. Stop at any tingling or numbness.' },
  { id: 'ex-seated-shoulder-press', name: 'Seated Shoulder Press', bodyPartGroup: 'arms', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-db-bench', name: 'DB Bench', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-push-ups', name: 'Push-Ups', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-rope-tricep-pushdowns', name: 'Rope Tricep Pushdowns', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '', variationGroupId: 'grp-triceps', variationBase: 'Triceps', variationLabel: 'Pushdown' },
  { id: 'ex-cambered-bar-pushdowns', name: 'Cambered Bar Tricep Pushdowns', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Cambered/EZ-curl bar attachment — not the rope.', variationGroupId: 'grp-triceps', variationBase: 'Triceps', variationLabel: 'Cambered Bar' },
  { id: 'ex-overhead-tricep-extension', name: 'Overhead Tricep Extension', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Overhead cable/rope extension — long-head emphasis. Swap to pushdowns if the wrist complains.', variationGroupId: 'grp-triceps', variationBase: 'Triceps', variationLabel: 'Overhead' },
  { id: 'ex-face-pulls', name: 'Face Pulls', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-pec-flys-machine', name: 'Pec Flys Machine', bodyPartGroup: 'arms', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-single-arm-lateral-raises', name: 'Single-Arm Lateral Raises', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-forearm-rope-rollups', name: 'Forearm Rope Roll-Ups', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '1 rep = roll up (backward) + roll down (forward) with wrists' },

  // === LEG EXERCISES ===
  { id: 'ex-hip-thrusts', name: 'Hip Thrusts', bodyPartGroup: 'legs', equipment: 'barbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  // RDL now done on the Smith Machine (fixed bar path while relearning the hinge).
  { id: 'ex-rdl', name: 'Romanian Deadlift (Smith Machine)', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Smith Machine for now — transition to free weight once the hinge is automatic and pain-free' },
  // Free-weight RDL — offered as a swap on the Legs B RDL slot: the Smith bar's fixed
  // path limits how far the dumbbells can travel, so ROM suffers. Two dumbbells, both
  // legs (bilateral, like ex-rdl) so swapping between them keeps the same set rows.
  { id: 'ex-rdl-db', name: 'Romanian Deadlift (Dumbbell)', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Two dumbbells, hinge at the hips. Let them track down the front of the legs — go for the deeper stretch the Smith bar path blocks.' },
  { id: 'ex-hamstring-curls', name: 'Hamstring Curls', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  // Legs A finisher — Nordic (primary) with a single-leg-curl fallback for no-anchor days (choice slot).
  { id: 'ex-nordic-hamstring-curl', name: 'Nordic Hamstring Curl', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Needs an anchor for the ankles — lower under control, push back up. If no anchor is available, swap to the Single-Leg Hamstring Curl.' },
  { id: 'ex-single-leg-hamstring-curl', name: 'Single-Leg Hamstring Curl', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'One leg at a time on the curl machine. Fallback when the Nordic anchor is not available.' },
  { id: 'ex-leg-extensions', name: 'Leg Extensions', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-bulgarian-split-squat', name: 'Bulgarian Split Squat', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-leg-press', name: 'Leg Press', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-sumo-goblet-squat', name: 'Sumo Goblet Squat', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Wide stance, dumbbell held at the chest.' },
  { id: 'ex-hip-abduction-machine', name: 'Hip Abduction Machine', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-hip-adduction-machine', name: 'Hip Adduction Machine', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Primary adductor strength day — progressive overload' },
  { id: 'ex-back-extensions', name: 'Back Extensions', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-calf-raises', name: 'Calf Raises', bodyPartGroup: 'legs', equipment: 'machine', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-copenhagen-adduction', name: 'Copenhagen with Active Adduction', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-weighted-step-ups', name: 'Weighted Step Ups', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-curtsy-lateral-lunge', name: 'Curtsy Lunge to Lateral Lunge', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-split-squat', name: 'Split Squat', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Front foot planted, lower back knee toward the floor, controlled tempo — not a jump. Start light (new to the rotation).' },
  { id: 'ex-side-lying-hip-abduction', name: 'Side-Lying Hip Abduction', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: '3 lb ankle weight (home). Replaces Standing Cable Hip Abduction.' },
  // Wide-grip row variant for upper-back emphasis (pairs with existing Seated Cable Rows = close/neutral).
  { id: 'ex-wide-grip-row', name: 'Wide-Grip Seated Row', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Wide, high-elbow pull — biases upper back / rear delts.', variationGroupId: 'grp-seated-row', variationBase: 'Seated Row', variationLabel: 'Wide-Grip' },
  { id: 'ex-toe-flexion-band', name: 'Toe Flexion with Band', bodyPartGroup: 'legs', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Standard grip' },
  { id: 'ex-toe-abduction-band', name: 'Toe Abduction with Band', bodyPartGroup: 'legs', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Variant of toe flexion with band' },
  { id: 'ex-tibia-bar-raises', name: 'Tibia Bar Raises', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },

  // === CORE EXERCISES ===
  { id: 'ex-cable-crunch', name: 'Cable Crunch', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Controlled tempo, progressive overload' },
  { id: 'ex-pallof-press', name: 'Pallof Press', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Standing, anti-rotation' },
  // Same anti-rotation press, standing on one leg — the balance demand is the point,
  // so it is loaded lighter and done as a short finisher after the regular Pallof sets.
  { id: 'ex-pallof-press-single-leg', name: 'Single-Leg Pallof Press', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Standing on the leg FARTHEST from the cable stack. Anti-rotation plus balance — go lighter than the two-legged version.' },
  { id: 'ex-dead-bug', name: 'Dead Bug', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Slow and controlled, low back flat against floor' },
  { id: 'ex-side-plank', name: 'Side Plank', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: '' },
  { id: 'ex-bird-dog', name: 'Bird Dog', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Anti-extension core stability — 3s hold per rep' },
  { id: 'ex-landmine-rotation', name: 'Landmine Rotation', bodyPartGroup: 'core', equipment: 'barbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  // Rotates with Cable Crunch (Arm A) and Dead Bug (Arm B), auto-advancing each session.
  { id: 'ex-stir-the-pot', name: 'Stir the Pot (Stability Ball)', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Big squishy stability (Swiss) ball. Forearms on the ball, plank on your toes, body in one straight line, ribs down, glutes tight. Draw small circles with your forearms: half the reps one way, then the other. Hips stay still; make the circles smaller before you let the low back sag. Hits the lower abs hard: start with small circles.' },
  // ── Dec 18 2026: Marco's shoulder/forearm PT, plus chops ──
  { id: 'ex-overcoming-iso-er-ir', name: 'Overcoming Isometrics, ER and IR (Wall)', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: 'Elbow at your side, bent 90. Push the back of the hand into the wall (external rotation) as hard as you can for 10 sec, rest, 10 times. Then the palm side (internal rotation), 10 times.' },
  { id: 'ex-wrist-pronation-db', name: 'Wrist Pronation on Table (Dumbbell)', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Forearm on a table, 5 lb dumbbell (5-10 lb). Turn the palm down to the end of your range and hold 10 sec, then back. 2 sets.' },
  { id: 'ex-brachioradialis-iso', name: 'Brachioradialis Isometric Holds', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: 'Two holds, 3 x 30 sec each at 50-70% effort: (1) hammer grip (thumb up), elbow at 90, push up into your other hand or under a table and do not let it move; (2) forearm on a table holding a hammer or a dumbbell by one end, hold it turned partway palm-down. Pain no more than 3/10 and no worse the next day. New: check with your PT.' },
  { id: 'ex-wall-y-band', name: 'Wall Y with Band at Wrists', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Band around the wrists, hands above the head on the wall. Pull the shoulder blades back and up to lift the arms higher into a Y, keeping tension out against the band. No shrug, ribs down.' },
  { id: 'ex-bottoms-up-kb-arnold-press', name: 'Standing Bottoms-Up KB Arnold Press', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Kettlebell upside down, crush the handle. Start palm facing you at the shoulder, turn out as you press up. Light bell; the wobble is the point (cuff and shoulder blade stability). Stand tall, ribs down. Shoulder-friendly replacement for machine pressing.' },
  { id: 'ex-foam-roller-wall-slide', name: 'Foam Roller Wall Slides (Band at Wrists)', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Forearms on a foam roller on the wall, band around the wrists, wrists over elbows. Push into the wall by spreading the shoulder blades and press out against the band. Roll up, shoulder blades up and around, no shrug. At the top lift the forearms off the wall 1-2 sec without arching. Lower slowly.' },
  { id: 'ex-swiss-ball-wall-press', name: 'Half-Kneeling Swiss Ball Wall Press (ER)', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Half kneeling, Swiss ball against the wall under your hand, shoulder turned out (thumb pointing back). Press into the ball and roll it up the wall, lifting it a little, shoulder blade up and around. Ribs down, squeeze the glute of the down knee. Lower slowly.' },
  { id: 'ex-supraspinatus-floor-clocks', name: 'Supraspinatus Floor Clocks (Sliders)', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Hands on sliders with a band between them. Push the floor away and keep the shoulder blades flat while the hands trace the clock. Slow. Needs sliders (gym).' },
  { id: 'ex-cable-wood-chop', name: 'Cable Wood Chop (High to Low)', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Rope or handle on the HIGH pulley, side-on. Pull down and across to the far hip, turning through the trunk with the arms long. Hold 2 sec at the end, exhale, slow back.' },
  { id: 'ex-cable-reverse-wood-chop', name: 'Cable Reverse Wood Chop (Low to High)', bodyPartGroup: 'core', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Handle on the LOW pulley, side-on. Pull up and across past the far shoulder. Hips stay quiet, the turn comes from the trunk. Hold 2 sec at the top, slow back.' },
  { id: 'ex-hip-swivels', name: 'Hip Swivels (Hip-Shoulder Separation)', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Athletic stance, arms crossed or a bat across the shoulders. Shoulders stay square to the front while the hips turn back and forth. Turn from the hips, not the knees. Smooth first, then faster.' },
  // ── Dec 18 2026 (later): pitching templates ──
  { id: 'ex-incline-hammer-curl-eccentric', name: 'Incline Hammer Curl (Slow Eccentric)', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Sit back on an incline bench, arms hanging, thumbs up. Curl up, then take 2-5 seconds to lower. Brachioradialis builder. About 20 lb for 3x8.' },
  { id: 'ex-incline-yt-raise', name: 'Incline Y-T Raises', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Chest down on an incline bench, light dumbbells (2-5 lb). Y: arms up overhead at about 120, thumbs up. T: arms straight out to the sides, thumbs up. Squeeze the shoulder blades back and down, no shrug. Trains the lower and middle traps that rotate the shoulder blade up for throwing.' },
  { id: 'ex-mb-step-back-shot-put', name: 'Med Ball Step-Back Shot Put', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Side-on to a wall, med ball (6-8 lb) at the back shoulder. Step back, load the back hip, then drive the hips through and push-throw the ball into the wall. Fast and crisp. Do it first, while fresh.' },
  { id: 'ex-mb-rotational-scoop-toss', name: 'Med Ball Rotational Scoop Toss', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Side-on to a wall, med ball at the back hip. Load the back hip and turn the hips through hard, scooping the ball into the wall with long arms. Do it first, while fresh.' },
  { id: 'ex-lateral-bound', name: 'Lateral Bound (Stick the Landing)', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Push off one leg sideways as far as you can and land on the other, hold the landing 2 sec. Quality over number.' },
  { id: 'ex-skater-jump', name: 'Skater Jump', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Side to side off one leg, land soft and stick it before the next one.' },
  { id: 'ex-goblet-lateral-lunge', name: 'Goblet Lateral Lunge', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Dumbbell at the chest, big step sideways, sit back into that hip with the other leg straight. Push back to the start.' },
  { id: 'ex-single-leg-rdl-db', name: 'Single-Leg RDL (Dumbbell)', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Dumbbell in the opposite hand, soft standing knee, hinge with the back leg reaching long. Hips stay square.' },
  { id: 'ex-90-90-hip-liftoffs', name: '90/90 Hip IR/ER Lift-Offs', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Sit in 90/90. Lift the front foot (external rotation) then the back foot (internal rotation) off the floor without leaning. Small, slow, 2 sec holds.' },
  { id: 'ex-swiss-ball-ham-curl', name: 'Swiss Ball Hamstring Curl', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'On your back, heels on a Swiss ball, hips up. Curl the ball in, keep the hips high, roll it back out slowly.' },
  { id: 'ex-ab-wheel-rollout', name: 'Ab Wheel Rollout', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  // Loaded / dynamic core block — concentrated on Legs C (the "real" core day).
  { id: 'ex-weighted-side-plank-hip-drops', name: 'Weighted Side Plank Hip Drops', bodyPartGroup: 'core', equipment: 'plate', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '45 lb; reps ALAP-style (as long as possible)' },
  { id: 'ex-x-man-crunch', name: '"X" Man Crunch', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-step-through-planks', name: 'Step-Through Planks', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-alternating-jackknives', name: 'Alternating Jackknives', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-stationary-bikes', name: 'Stationary Bikes', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: 'Bicycle-crunch style' },

  // === PT / REHAB EXERCISES ===
  { id: 'ex-butterfly-bridge', name: 'Butterfly Bridge', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Light activation. Alternate variations: butterfly bridge / single-leg bridge w/ ball squeeze.' },
  { id: 'ex-straight-leg-raise-vmo', name: 'Straight Leg Raise (VMO)', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: '3s hold at top per rep' },
  { id: 'ex-side-star-plank', name: 'Isometric Side Star Plank', bodyPartGroup: 'core', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: '' },
  { id: 'ex-glute-iso-captain-morgan', name: 'Glute Iso (Captain Morgan)', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: '5s hold per rep' },
  { id: 'ex-hip-ir-stretch', name: 'Prone Bilateral Hip Internal Rotation Stretch', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-happy-baby', name: 'Happy Baby', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-kneeling-hip-flexor-stretch', name: 'Kneeling Hip Flexor/Adductor Stretch', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: '' },
  { id: 'ex-modified-pigeon', name: 'Modified Pigeon, Table ER Stretch', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: true, isBodyweight: true, notes: '' },

  // === PT EXERCISES for Full PT Session ===
  { id: 'ex-sciatic-nerve-glides', name: 'Supine Sciatic Nerve Glides in Hip 90/90', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-leg-swings', name: 'Side to Side Leg Swings', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-seated-hip-rotations', name: 'Seated Hip Rotations', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: '' },
  { id: 'ex-pelvic-floor-elevators', name: 'Pelvic Floor Elevators w/ Lengthening (Seated)', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '5s hold per rep — log as 25s per set (5 reps × 5s)' },
  { id: 'ex-butterfly-pf-stretch', name: 'Butterfly Stretch w/ Pelvic Floor Relaxation', bodyPartGroup: 'legs', equipment: 'bodyweight', machineId: null, unit: 'seconds', isTimed: true, isUnilateral: false, isBodyweight: true, notes: '' },
  // Dec 2026 (Marco's 12-10 list): leg-day hip IR with a band, and the forearm
  // candidates for the "spider grip" slot he has not picked yet.
  { id: 'ex-prone-banded-hip-ir', name: 'Prone Banded Hip Internal Rotation', bodyPartGroup: 'legs', equipment: 'band', machineId: null, unit: 'reps', isTimed: false, isUnilateral: true, isBodyweight: true, notes: 'Face down, working knee bent 90°. Band around that ankle, anchored low on the INNER side (toward the other leg). Rotate the foot OUTWARD, away from the midline, pause 1–2 s, return slowly. Hips flat, pelvis does not lift or twist; the thigh stays still, only the shin moves. Start with a light band. 10–12 per side.' },
  { id: 'ex-claw-grip-plate-raise', name: 'Claw-Grip Plate Raise', bodyPartGroup: 'arms', equipment: 'plate', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Candidate for the spider-grip forearm slot. Hold a plate from the top with fingertips spread, raise it with the wrist.' },
  { id: 'ex-fingertip-roll-curl', name: 'Fingertip Roll Curl', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Candidate for the spider-grip forearm slot. Let the dumbbell roll down to the fingertips, then curl it back into the fist.' },
  { id: 'ex-grip-spiders', name: 'Spiders (Grip Switches)', bodyPartGroup: 'arms', equipment: 'barbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Candidate for the spider-grip forearm slot. Hold a loaded bar and switch grips: palms down, mixed, palms up.' },
  // Underhand lat pulldown (Dec 22): fourth grip in the pulldown rotation.
  { id: 'ex-ug-lat-pulldown', name: 'Underhand-Grip Lat Pulldown', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: 'Palms facing you, hands about shoulder width. Pull to the upper chest with elbows driving down to the sides. More biceps help than the other grips, so the weight may go up.', variationGroupId: 'grp-lat-pulldown', variationBase: 'Lat Pulldown', variationLabel: 'Underhand-Grip' },
  // Equipment swaps (Dec 22): stand-ins when a machine or cable is taken. See EQUIPMENT_SWAPS.
  { id: 'ex-band-rotation', name: 'Band Rotation (Explosive)', bodyPartGroup: 'core', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Band anchored at chest height, turn fast from the hips. Stand-in for cable rotation and med ball throws.' },
  { id: 'ex-hk-sa-cable-pulldown', name: 'Half-Kneeling Single-Arm Cable Pulldown', bodyPartGroup: 'arms', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-band-lat-pulldown', name: 'Band Lat Pulldown', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-one-arm-db-row', name: 'One-Arm DB Row', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: 'Hand and knee on a bench.' },
  { id: 'ex-db-rear-delt-raise', name: 'Bent-Over DB Rear Delt Raise', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-band-pallof-press', name: 'Band Pallof Press', bodyPartGroup: 'core', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-hk-band-lift', name: 'Half-Kneeling Band Lift', bodyPartGroup: 'core', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-forearm-wall-slide', name: 'Forearm Wall Slides', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Same as the foam roller version with forearms flat on the wall.' },
  { id: 'ex-wall-slide-liftoff', name: 'Wall Slide with Lift-Off', bodyPartGroup: 'arms', equipment: 'bodyweight', machineId: null, unit: 'reps', isTimed: false, isUnilateral: false, isBodyweight: true, notes: 'Slide up the wall, then lift the forearms an inch off at the top.' },
  { id: 'ex-hk-sa-db-press', name: 'Half-Kneeling Single-Arm DB Press', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-db-overhead-extension', name: 'DB Overhead Tricep Extension', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-band-pushdown', name: 'Band Tricep Pushdowns', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-band-face-pull', name: 'Band Face Pulls', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-band-pull-apart', name: 'Band Pull-Aparts', bodyPartGroup: 'arms', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-db-wrist-curl', name: 'DB Wrist Curls + Reverse Wrist Curls', bodyPartGroup: 'arms', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-goblet-squat', name: 'Goblet Squat', bodyPartGroup: 'legs', equipment: 'dumbbell', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: false, isBodyweight: false, notes: '' },
  { id: 'ex-cable-hip-adduction', name: 'Standing Cable Hip Adduction', bodyPartGroup: 'legs', equipment: 'cable', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-band-wood-chop', name: 'Band Wood Chop (High to Low)', bodyPartGroup: 'core', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
  { id: 'ex-band-reverse-wood-chop', name: 'Band Reverse Wood Chop (Low to High)', bodyPartGroup: 'core', equipment: 'band', machineId: null, unit: 'lbs', isTimed: false, isUnilateral: true, isBodyweight: false, notes: '' },
];

// Equipment swaps (Dec 22): when the machine or cable is taken, the card shows these as
// a second row of buttons. Tapping one swaps the exercise for this workout only; the
// first button goes back. Lives on the library entry, so it reaches every template.
const PULLDOWN_SWAPS = ['ex-hk-sa-cable-pulldown', 'ex-band-lat-pulldown'];
export const EQUIPMENT_SWAPS = {
  'ex-cable-speed-rotation': ['ex-band-rotation', 'ex-mb-rotational-scoop-toss'],
  'ex-cg-lat-pulldown': PULLDOWN_SWAPS, 'ex-mn-lat-pulldown': PULLDOWN_SWAPS,
  'ex-wg-lat-pulldown': PULLDOWN_SWAPS, 'ex-ug-lat-pulldown': PULLDOWN_SWAPS,
  'ex-half-kneeling-cable-row': ['ex-one-arm-db-row'],
  'ex-rear-delt-fly-machine': ['ex-db-rear-delt-raise'],
  'ex-half-kneeling-cable-lift': ['ex-hk-band-lift'],
  'ex-pallof-press': ['ex-band-pallof-press'],
  'ex-pallof-press-single-leg': ['ex-band-pallof-press'],
  'ex-cable-crunch': ['ex-stir-the-pot', 'ex-dead-bug'],
  'ex-foam-roller-wall-slide': ['ex-forearm-wall-slide'],
  'ex-swiss-ball-wall-press': ['ex-wall-slide-liftoff'],
  'ex-half-kneeling-landmine-press': ['ex-hk-sa-db-press'],
  'ex-overhead-tricep-extension': ['ex-db-overhead-extension'],
  'ex-rope-tricep-pushdowns': ['ex-band-pushdown'],
  'ex-face-pulls': ['ex-band-face-pull', 'ex-band-pull-apart'],
  'ex-forearm-rope-rollups': ['ex-db-wrist-curl'],
  'ex-mb-step-back-shot-put': ['ex-band-rotation'],
  'ex-mb-rotational-scoop-toss': ['ex-band-rotation'],
  'ex-leg-press': ['ex-goblet-squat'],
  'ex-hip-adduction-machine': ['ex-cable-hip-adduction'],
  'ex-cable-wood-chop': ['ex-band-wood-chop'],
  'ex-cable-reverse-wood-chop': ['ex-band-reverse-wood-chop'],
};
for (const ex of ALL_EXERCISES) if (EQUIPMENT_SWAPS[ex.id]) ex.swapIds = EQUIPMENT_SWAPS[ex.id].slice();

// ── Canonical templates ────────────────────────────────────────────────────
// NOTE: templates are NOT pushed to every install (see migrateNewTemplates).
// The five IDs listed in REWORK_TEMPLATE_IDS below are force-synced ONCE onto
// devices that already had the old Leg A/Leg B split (Marco's), via the
// REWORK_SYNC_KEY flag. Reps within a stated range use the value shown here.
// Unilateral exercises: defaultSets is PER SIDE (the Log tab doubles it into
// L/R rows), so "3 sets each leg" => defaultSets: 3.
// Ab finisher slots that take turns with Stir the Pot (Dec 2026). Arrays are copied per slot below.
const AB_ROTATION = {
  get crunch() { return ['ex-cable-crunch', 'ex-stir-the-pot']; },
  get deadBug() { return ['ex-dead-bug', 'ex-stir-the-pot']; },
};
const ALL_TEMPLATES = [
  // ── Arm A — back/biceps day + core finisher (Cable Crunch + Pallof) before Dead Hangs ──
  {
    id: 'tpl-arm-a',
    name: 'Arm A',
    bodyPartGroup: 'arms',
    createdAt: 1749600000000,
    exercises: [
      // Rotating grip slot: close → machine-neutral → wide, auto-advancing each session.
      { exerciseId: 'ex-cg-lat-pulldown', variantIds: ['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown', 'ex-ug-lat-pulldown'], variantMode: 'auto', defaultSets: 3, targetReps: 12, defaultWeight: 110, order: 0 },
      { exerciseId: 'ex-semi-pronated-db-curls', defaultSets: 3, targetReps: 12, defaultWeight: 25, order: 1 },
      { exerciseId: 'ex-rear-delt-fly-machine', defaultSets: 3, targetReps: 12, defaultWeight: 70, order: 2 },
      // Rotating grip slot: close → wide, auto-advancing each session.
      { exerciseId: 'ex-seated-cable-rows', variantIds: ['ex-seated-cable-rows', 'ex-wide-grip-row'], variantMode: 'auto', defaultSets: 3, targetReps: 12, defaultWeight: 80, order: 3 },
      { exerciseId: 'ex-hammer-curls', defaultSets: 3, targetReps: 10, defaultWeight: 25, order: 4 },
      { exerciseId: 'ex-reverse-cable-flys', defaultSets: 3, targetReps: 12, defaultWeight: 50, order: 5 },
      // Core finisher — inserted immediately before Dead Hangs
      { exerciseId: 'ex-cable-crunch', variantIds: AB_ROTATION.crunch, variantMode: 'auto', defaultSets: 2, targetReps: 12, defaultWeight: 50, order: 6 },
      { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, defaultWeight: 15, order: 7 }, // 2 per side
      // Single-leg Pallof finisher — one set per side, straight after the regular Pallof.
      // Its own slot rather than a set inside the Pallof card, so it gets its own history,
      // its own progress chart and its own PRs instead of being logged as light Pallof.
      { exerciseId: 'ex-pallof-press-single-leg', defaultSets: 1, targetReps: 10, defaultWeight: 10, order: 8 }, // 1 per side
      // Dead Hangs must remain the final exercise
      { exerciseId: 'ex-dead-hangs', defaultSets: 3, targetReps: null, defaultSeconds: 30, order: 9 },
    ]
  },

  // ── Arm A (Thrower) — OPTIONAL alternative to Arm A (Nov 2026). Arm A itself is left
  // as Marco has it. Speed rotation first, single-arm/anti-rotation pulling, controlled
  // rotation, no reverse cable flys / hammer curls. Cable Crunch is optional (skip for time).
  {
    id: 'tpl-arm-a-thrower',
    name: 'Arm A (Thrower)',
    bodyPartGroup: 'arms',
    createdAt: 1794700800000,
    exercises: [
      { exerciseId: 'ex-cable-speed-rotation', defaultSets: 3, targetReps: 5, order: 0 }, // per side, light + fast
      { exerciseId: 'ex-cg-lat-pulldown', variantIds: ['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown', 'ex-ug-lat-pulldown'], variantMode: 'auto', defaultSets: 3, targetReps: 12, order: 1 },
      { exerciseId: 'ex-half-kneeling-cable-row', defaultSets: 3, targetReps: 10, order: 2 }, // per side
      { exerciseId: 'ex-semi-pronated-db-curls', defaultSets: 3, targetReps: 12, order: 3 },
      { exerciseId: 'ex-hammer-curls', defaultSets: 2, targetReps: 10, optional: true, order: 4 },
      { exerciseId: 'ex-rear-delt-fly-machine', defaultSets: 3, targetReps: 12, order: 5 },
      { exerciseId: 'ex-reverse-cable-flys', defaultSets: 2, targetReps: 12, optional: true, order: 6 }, // lat finisher
      { exerciseId: 'ex-half-kneeling-cable-lift', defaultSets: 2, targetReps: 8, order: 7 }, // per side
      { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, order: 8 }, // per side
      { exerciseId: 'ex-pallof-press-single-leg', defaultSets: 1, targetReps: 10, order: 9 }, // per side
      { exerciseId: 'ex-cable-crunch', variantIds: AB_ROTATION.crunch, variantMode: 'auto', defaultSets: 2, targetReps: 12, optional: true, order: 10 },
      // Optional while the arm nerves are irritable (full-bodyweight traction on the plexus).
      { exerciseId: 'ex-dead-hangs', defaultSets: 3, targetReps: null, defaultSeconds: 30, optional: true, order: 11 },
    ]
  },

  // ── Arm B — chest/shoulders/triceps day + core finisher (Bird Dog + Dead Bug) at the end ──
  {
    id: 'tpl-arm-b',
    name: 'Arm B',
    bodyPartGroup: 'arms',
    createdAt: 1749772800000,
    exercises: [
      // Choice slot: landmine press (default) ⇄ cable press (no landmine) ⇄ the old machine press.
      { exerciseId: 'ex-half-kneeling-landmine-press', variantIds: ['ex-half-kneeling-landmine-press', 'ex-half-kneeling-cable-press', 'ex-seated-shoulder-press'], variantMode: 'choice', defaultSets: 3, targetReps: 10, order: 0 }, // per side
      { exerciseId: 'ex-db-bench', defaultSets: 3, targetReps: 12, defaultWeight: 65, order: 1 },
      { exerciseId: 'ex-push-ups', defaultSets: 3, targetReps: 10, order: 2 },
      // Overhead extension to failure, straight into rope pushdowns to failure: one superset pair.
      { exerciseId: 'ex-overhead-tricep-extension', defaultSets: 3, targetReps: 12, supersetId: 'ss-armb-triceps', order: 3 },
      { exerciseId: 'ex-rope-tricep-pushdowns', defaultSets: 3, targetReps: 12, defaultWeight: 35, supersetId: 'ss-armb-triceps', order: 3.5 },
      { exerciseId: 'ex-face-pulls', defaultSets: 3, targetReps: 12, defaultWeight: 30, order: 4 },
      { exerciseId: 'ex-pec-flys-machine', defaultSets: 3, targetReps: 12, defaultWeight: 92.5, order: 5 },
      { exerciseId: 'ex-single-arm-lateral-raises', defaultSets: 3, targetReps: 12, defaultWeight: 10, order: 6 }, // 3 PER SIDE (unilateral doubles to 6 rows)
      { exerciseId: 'ex-forearm-rope-rollups', defaultSets: 3, targetReps: 2, defaultWeight: 5, order: 7 },
      // Placeholder until Marco picks his spider-grip forearm exercise: optional choice slot.
      { exerciseId: 'ex-claw-grip-plate-raise', variantIds: FOREARM_PICK_IDS, variantMode: 'choice', optional: true, defaultSets: 2, targetReps: 10, order: 7.5 },
      // Core finisher — appended at the end (after current final exercise)
      { exerciseId: 'ex-bird-dog', defaultSets: 2, targetReps: 10, order: 8 },
      { exerciseId: 'ex-dead-bug', variantIds: AB_ROTATION.deadBug, variantMode: 'auto', defaultSets: 2, targetReps: 10, order: 9 },
    ]
  },

  // ── Pitching versions (Dec 18 2026). Separate from the regular days, which are kept as
  // they are. No barbell or machine overhead pressing (Cressey / Driveline / Tread).
  {
    id: 'tpl-arm-b-pitching',
    name: 'Arm B (Pitching)',
    bodyPartGroup: 'arms',
    createdAt: 1797638400000,
    exercises: [
      { exerciseId: 'ex-foam-roller-wall-slide', defaultSets: 2, targetReps: 8, order: 0 },
      { exerciseId: 'ex-swiss-ball-wall-press', defaultSets: 2, targetReps: 8, order: 1 }, // per side
      { exerciseId: 'ex-half-kneeling-landmine-press', variantIds: ['ex-half-kneeling-landmine-press', 'ex-half-kneeling-cable-press'], variantMode: 'choice', defaultSets: 3, targetReps: 8, order: 2 }, // per side
      { exerciseId: 'ex-db-bench', defaultSets: 3, targetReps: 8, order: 3 },
      { exerciseId: 'ex-push-ups', defaultSets: 3, targetReps: 12, order: 4 },
      { exerciseId: 'ex-overhead-tricep-extension', defaultSets: 3, targetReps: 12, supersetId: 'ss-armbp-triceps', order: 5 },
      { exerciseId: 'ex-rope-tricep-pushdowns', defaultSets: 3, targetReps: 12, supersetId: 'ss-armbp-triceps', order: 6 },
      { exerciseId: 'ex-face-pulls', defaultSets: 3, targetReps: 12, order: 7 },
      { exerciseId: 'ex-incline-yt-raise', defaultSets: 2, targetReps: 12, order: 8 },
      { exerciseId: 'ex-single-arm-lateral-raises', defaultSets: 2, targetReps: 12, optional: true, order: 9 }, // per side; light, below shoulder height
      { exerciseId: 'ex-forearm-rope-rollups', defaultSets: 3, targetReps: 2, order: 10 },
      { exerciseId: 'ex-claw-grip-plate-raise', variantIds: FOREARM_PICK_IDS, variantMode: 'choice', optional: true, defaultSets: 2, targetReps: 10, order: 11 },
      { exerciseId: 'ex-bird-dog', defaultSets: 2, targetReps: 10, order: 12 },
      { exerciseId: 'ex-dead-bug', defaultSets: 2, targetReps: 10, order: 13 },
    ]
  },
  {
    id: 'tpl-legs-a-pitching',
    name: 'Legs A (Pitching)',
    bodyPartGroup: 'legs',
    createdAt: 1797638400001,
    exercises: [
      { exerciseId: 'ex-mb-step-back-shot-put', defaultSets: 3, targetReps: 4, order: 0 }, // per side
      { exerciseId: 'ex-lateral-bound', defaultSets: 3, targetReps: 4, order: 1 }, // per side
      { exerciseId: 'ex-rdl-db', variantIds: ['ex-rdl-db', 'ex-rdl'], variantMode: 'choice', defaultSets: 4, targetReps: 8, order: 2 },
      { exerciseId: 'ex-bulgarian-split-squat', defaultSets: 3, targetReps: 8, order: 3 }, // per side
      { exerciseId: 'ex-goblet-lateral-lunge', defaultSets: 3, targetReps: 6, order: 4 }, // per side
      { exerciseId: 'ex-copenhagen-adduction', defaultSets: 3, targetReps: 10, order: 5 },
      { exerciseId: 'ex-prone-banded-hip-ir', defaultSets: 2, targetReps: 12, order: 6 },
      { exerciseId: 'ex-leg-press', defaultSets: 2, targetReps: 10, order: 7 },
      { exerciseId: 'ex-pallof-press', defaultSets: 3, targetReps: 10, order: 8 }, // per side
    ]
  },
  {
    id: 'tpl-legs-b-pitching',
    name: 'Legs B (Pitching)',
    bodyPartGroup: 'legs',
    createdAt: 1797638400002,
    exercises: [
      { exerciseId: 'ex-mb-rotational-scoop-toss', defaultSets: 3, targetReps: 5, order: 0 }, // per side
      { exerciseId: 'ex-skater-jump', defaultSets: 3, targetReps: 4, order: 1 }, // per side
      { exerciseId: 'ex-single-leg-rdl-db', defaultSets: 3, targetReps: 8, order: 2 }, // per side
      { exerciseId: 'ex-weighted-step-ups', defaultSets: 3, targetReps: 8, order: 3 }, // per side
      { exerciseId: 'ex-hip-thrusts', defaultSets: 3, targetReps: 10, order: 4 },
      { exerciseId: 'ex-90-90-hip-liftoffs', defaultSets: 2, targetReps: 8, order: 5 }, // per side
      { exerciseId: 'ex-swiss-ball-ham-curl', variantIds: ['ex-swiss-ball-ham-curl', 'ex-nordic-hamstring-curl', 'ex-hamstring-curls'], variantMode: 'choice', defaultSets: 3, targetReps: 10, order: 6 },
      { exerciseId: 'ex-hip-adduction-machine', defaultSets: 2, targetReps: 12, order: 7 },
      { exerciseId: 'ex-cable-wood-chop', defaultSets: 2, targetReps: 8, supersetId: 'ss-legsbp-chops', order: 8 }, // per side
      { exerciseId: 'ex-cable-reverse-wood-chop', defaultSets: 2, targetReps: 8, supersetId: 'ss-legsbp-chops', order: 9 }, // per side
    ]
  },

  // ── Legs A — Quad Focus (was the app's "Leg B") ──
  {
    id: 'tpl-legs-a',
    name: 'Legs A',
    bodyPartGroup: 'legs',
    createdAt: 1750896000000,
    exercises: [
      { exerciseId: 'ex-hip-adduction-machine', defaultSets: 2, targetReps: 15, defaultWeight: 120, order: 0 },
      { exerciseId: 'ex-hip-abduction-machine', defaultSets: 2, targetReps: 15, defaultWeight: 130, order: 1 },
      { exerciseId: 'ex-prone-banded-hip-ir', defaultSets: 3, targetReps: 12, order: 1.5 }, // per side
      { exerciseId: 'ex-bulgarian-split-squat', defaultSets: 3, targetReps: 10, defaultWeight: 25, order: 2 }, // 3 per leg
      { exerciseId: 'ex-calf-raises', defaultSets: 3, targetReps: 15, defaultWeight: 50, order: 3 },
      { exerciseId: 'ex-leg-extensions', defaultSets: 3, targetReps: 12, defaultWeight: 70, order: 4 },
      // Choice slot: Nordic Hamstring Curl (primary) ⇄ Single-Leg Hamstring Curl for no-anchor days.
      { exerciseId: 'ex-nordic-hamstring-curl', variantIds: ['ex-nordic-hamstring-curl', 'ex-single-leg-hamstring-curl'], variantMode: 'choice', defaultSets: 3, targetReps: 12, defaultWeight: 30, order: 5 },
    ]
  },

  // ── Legs B — Glute/Hip Focus (was the app's "Leg A") ──
  {
    id: 'tpl-legs-b',
    name: 'Legs B',
    bodyPartGroup: 'legs',
    createdAt: 1750896000001,
    exercises: [
      { exerciseId: 'ex-butterfly-bridge', defaultSets: 3, targetReps: 8, order: 0 },
      // Choice slot: Smith RDL (default) ⇄ Dumbbell RDL for better range of motion.
      // NOTE: adding this did NOT bump REWORK_SYNC_KEY on purpose — re-running that sync
      // would overwrite every in-app template edit. Live devices get it via ensureLegsBDbRdl().
      { exerciseId: 'ex-rdl', variantIds: ['ex-rdl', 'ex-rdl-db'], variantMode: 'choice', defaultSets: 3, targetReps: 8, defaultWeight: 95, order: 1 }, // Smith Machine — hardest lift, done fresh
      { exerciseId: 'ex-hip-thrusts', defaultSets: 3, targetReps: 10, defaultWeight: 135, order: 2 },
      { exerciseId: 'ex-leg-press', defaultSets: 3, targetReps: 12, defaultWeight: 180, order: 3 }, // inserted after hip thrusts (3×10–12); prefills from prior leg-press history
      { exerciseId: 'ex-side-lying-hip-abduction', defaultSets: 3, targetReps: 15, order: 4 }, // 3 per side, 3 lb ankle weight
      { exerciseId: 'ex-hamstring-curls', defaultSets: 3, targetReps: 12, defaultWeight: 60, order: 5 },
      { exerciseId: 'ex-straight-leg-raise-vmo', defaultSets: 3, targetReps: 10, order: 6 }, // PT version: 3 per side, 3s hold
      { exerciseId: 'ex-pallof-press', defaultSets: 2, targetReps: 10, defaultWeight: 15, order: 7 }, // 2 per side
      { exerciseId: 'ex-back-extensions', defaultSets: 2, targetReps: 12, order: 8 }, // ALWAYS last — non-negotiable
    ]
  },

  // ── Legs C — Full PT + Core + Foot/Ankle (BRAND NEW) ──
  {
    id: 'tpl-legs-c',
    name: 'Legs C',
    bodyPartGroup: 'legs',
    createdAt: 1750896000002,
    exercises: [
      // 1. Split Squat — first real lift, done fresh
      { exerciseId: 'ex-split-squat', defaultSets: 3, targetReps: 10, defaultWeight: 15, order: 0 }, // 3 per leg, start light
      // 2. Full PT Program (in this order)
      { exerciseId: 'ex-sciatic-nerve-glides', defaultSets: 1, targetReps: 12, order: 1 },
      { exerciseId: 'ex-leg-swings', defaultSets: 2, targetReps: 12, order: 2 },
      { exerciseId: 'ex-seated-hip-rotations', defaultSets: 2, targetReps: 12, order: 3 },
      { exerciseId: 'ex-copenhagen-adduction', defaultSets: 3, targetReps: 10, order: 4 },
      { exerciseId: 'ex-butterfly-bridge', defaultSets: 3, targetReps: 8, order: 5 },
      { exerciseId: 'ex-straight-leg-raise-vmo', defaultSets: 3, targetReps: 10, order: 6 }, // 3 per side, 3s hold
      { exerciseId: 'ex-side-star-plank', defaultSets: 3, targetReps: null, defaultSeconds: 25, order: 7 }, // 3 per side (6 total), 25s hold
      { exerciseId: 'ex-weighted-step-ups', defaultSets: 3, targetReps: 8, order: 8 }, // 3 per leg
      { exerciseId: 'ex-curtsy-lateral-lunge', defaultSets: 3, targetReps: 10, order: 9 }, // 3 per side
      { exerciseId: 'ex-pelvic-floor-elevators', defaultSets: 3, targetReps: null, defaultSeconds: 25, order: 10 }, // 3×5, 5s hold
      { exerciseId: 'ex-glute-iso-captain-morgan', defaultSets: 3, targetReps: 5, order: 11 }, // 3 per side, 5s hold
      { exerciseId: 'ex-hip-ir-stretch', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 12 },
      { exerciseId: 'ex-happy-baby', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 13 },
      { exerciseId: 'ex-butterfly-pf-stretch', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 14 },
      { exerciseId: 'ex-kneeling-hip-flexor-stretch', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 15 }, // 2 per side
      { exerciseId: 'ex-modified-pigeon', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 16 }, // 2 per side
      // 3. Core Block (loaded/dynamic)
      { exerciseId: 'ex-weighted-side-plank-hip-drops', defaultSets: 2, targetReps: null, defaultWeight: 45, order: 17 }, // 2 per side, ALAP — adjust
      { exerciseId: 'ex-x-man-crunch', defaultSets: 2, targetReps: 12, order: 18 },
      { exerciseId: 'ex-step-through-planks', defaultSets: 2, targetReps: null, defaultSeconds: 45, order: 19 },
      { exerciseId: 'ex-alternating-jackknives', defaultSets: 2, targetReps: null, defaultSeconds: 45, order: 20 },
      { exerciseId: 'ex-stationary-bikes', defaultSets: 2, targetReps: null, defaultSeconds: 30, order: 21 },
      // 4. Foot/Toe Work (fixed every session)
      { exerciseId: 'ex-toe-flexion-band', defaultSets: 2, targetReps: 15, order: 22 },
      { exerciseId: 'ex-toe-abduction-band', defaultSets: 2, targetReps: 15, order: 23 },
      { exerciseId: 'ex-tibia-bar-raises', defaultSets: 2, targetReps: 15, order: 24 },
    ]
  },
];

// One-time forced sync for the Jul 2026 legs rework. Templates are normally NOT
// pushed to existing devices, but this reworked the whole leg/arm split, so we
// upsert the five affected templates once — guarded by REWORK_SYNC_KEY and gated
// so it only runs on a device that already had the old Leg A/Leg B split (i.e.
// not a brand-new install). After it runs once, in-app template edits win.
// Bump the _vN suffix whenever these templates change, to re-run the sync on
// devices that already synced an earlier version.
// NOTE: Arm A/B are intentionally NOT force-synced anymore — Marco curates those
// in-app (e.g. the 3-grip pulldowns), and overwriting them from the repo would
// wipe those edits. Only the leg templates are pushed. Arm changes (finishers,
// wide-grip row) are delivered as library exercises he adds in-app himself.
const REWORK_SYNC_KEY = 'tplSync_legsRework_2026_07_v3';
const REWORK_TEMPLATE_IDS = ['tpl-legs-a', 'tpl-legs-b', 'tpl-legs-c'];
const OLD_TEMPLATE_IDS_TO_REMOVE = ['tpl-leg-a', 'tpl-leg-b'];
// A device "has Marco's split" if it carries either the old Leg A/B templates
// (pre-rework) or any of the new Legs A/B/C (already synced once). Either way the
// sync should (re)apply; a brand-new install has none, so it never gets pushed.
const MARCO_SPLIT_IDS = ['tpl-leg-a', 'tpl-leg-b', 'tpl-legs-a', 'tpl-legs-b', 'tpl-legs-c'];

// Fields on an exercise definition that the USER owns, not the repo. They are set
// in-app (log tab ⚙ panel, Settings → exercise edit / "group as variations") and must
// survive the library refresh below — otherwise they silently revert on the next app
// launch, which is exactly what made saved machine setups look like they never saved.
// Add any new user-editable def field here.
const USER_OWNED_FIELDS = [
  'setupNotes',      // machine setup note — ⚙ panel, shown as a chip every session
  'startSide',       // which side leads on a unilateral exercise
  'variationGroupId', // set by Settings → group existing exercises as variations
  'variationBase',
  'variationLabel',
];

// Refresh one library exercise from the repo WITHOUT destroying user-owned fields.
// Repo wins on name/equipment/flags/coaching notes (that's the point of the refresh);
// the user wins on everything in USER_OWNED_FIELDS.
async function upsertLibraryExercise(repoDef) {
  const current = await getExercise(repoDef.id);
  if (!current) { await addExercise(repoDef); return; }
  const merged = { ...current, ...repoDef };
  for (const f of USER_OWNED_FIELDS) {
    if (current[f] !== undefined) merged[f] = current[f];
  }
  await addExercise(merged);
}

export async function migrateNewTemplates() {
  // Always refresh all exercise definitions so the library stays current for everyone.
  // Merge, never replace — see upsertLibraryExercise.
  for (const ex of ALL_EXERCISES) await upsertLibraryExercise(ex);

  // One-time legs-rework template sync (see comment above).
  if (!(await getSetting(REWORK_SYNC_KEY))) {
    let hasMarcoSplit = false;
    for (const id of MARCO_SPLIT_IDS) { if (await getTemplate(id)) { hasMarcoSplit = true; break; } }
    if (hasMarcoSplit) {
      for (const id of OLD_TEMPLATE_IDS_TO_REMOVE) await deleteTemplate(id);
      const byId = Object.fromEntries(ALL_TEMPLATES.map(t => [t.id, t]));
      for (const id of REWORK_TEMPLATE_IDS) if (byId[id]) await addTemplate(byId[id]);
    }
    // Set the flag regardless so brand-new installs don't get the personal split
    // and the sync never re-runs.
    await setSetting(REWORK_SYNC_KEY, true);
  }

  await ensurePulldownRotation();
  await ensureRowRotation();
  await ensureTricepChoice();
  await ensureLegsAGoblet();
  await ensureLegsANordicCurl();
  await ensureLegsBLegPress();
  await ensureLegsBDbRdl();
  await ensureArmASingleLegPallof();
  await ensureArmAThrowerOption();
  await ensureArmBShoulderPressChoice();
  await ensureArmBLateralRaiseSets();
  await ensureArmAThrowerOptionals();
  await ensureArmAThrowerOptionalFlags();
  await ensureArmAThrowerMobility();
  await ensureArmAThrowerDrillsOut();
  await ensureDailyPtGoal();
  await ensureDailyPtDec10();
  await ensureLegsAHipIR();
  await ensureArmBTricepPair();
  await ensureArmBForearmPick();
  await ensureAbStirPotRotation();
  await ensureLateNightDays();
  await ensureDailyPtDec18();
  await ensureMobilityGoal();
  await ensureShoulderDec18();
  await ensurePitchingDec18();
  await ensureUnderhandPulldown();
  await ensureMorningLinks();
  await ensureIsoDose();
  await ensureExamples();
}

// ── Marco's workouts as examples on everyone else's phone (Dec 31 2026) ─────────────────
// Copies with their own IDs, because the original IDs mean "this is Marco's phone" to the
// syncs above. No weights: each person fills in their own. Legs C is left out, it is his own
// rehab. Saving an edit drops the `example` flag, so the workout becomes that person's own.
const EXAMPLE_IDS = ['tpl-arm-a-thrower', 'tpl-arm-b-pitching', 'tpl-legs-a-pitching', 'tpl-legs-b-pitching', 'tpl-arm-a', 'tpl-arm-b', 'tpl-legs-a', 'tpl-legs-b'];
export function exampleTemplates() {
  return EXAMPLE_IDS.map((id, i) => {
    const t = JSON.parse(JSON.stringify(ALL_TEMPLATES.find(x => x.id === id)));
    if (id === 'tpl-arm-a-thrower') pitchArmA(t);
    for (const e of t.exercises) delete e.defaultWeight;
    return { ...t, id: id.replace('tpl-', 'tpl-ex-'), example: true, createdAt: 1798675200000 + i };
  });
}
const EXAMPLES_KEY = 'tplSync_examples_2026_12_31';
async function ensureExamples() {
  let marco = false;
  for (const t of ALL_TEMPLATES) if (await getTemplate(t.id)) { marco = true; break; }
  if (marco) {
    // His phone, or his backup restored onto a new one: he has the originals.
    for (const t of exampleTemplates()) if ((await getTemplate(t.id))?.example) await deleteTemplate(t.id);
  } else if (!(await getSetting(EXAMPLES_KEY))) {
    for (const t of exampleTemplates()) await addTemplate(t);
  }
  // Once only: an example someone deletes stays deleted.
  await setSetting(EXAMPLES_KEY, true);
}

// One-time (1.7.47): Marco's daily PT as ONE checklist goal on the Log home. A day counts
// only when every item is ticked. Only on his device (marked by the Thrower template), and
// only if the goal is not already there; he edits the list in-app afterwards (Edit list).
const DAILY_PT_GOAL_KEY = 'goalSync_dailyPt_2026_11';
// 12-10 wording (Marco's list).
const PIGEON_DETAIL = '30–60 sec each side, 2 rounds';
const PRONATION_DETAIL = '3×10; forearm on a table, palm up, turn palm down and back with control';
const FOAM_ROLL_DETAIL = '3 parts: pec flys, opposite-arm reaches, snow angels (3 lb dumbbells)';
const ROW_ER_DETAIL = '3×10 each arm; row, rotate out, press the arm up and hold the top';
export const DAILY_PT_ITEMS = [
  ['Adductor rehab', 'Seated hip rotations', '2×12'],
  ['Adductor rehab', 'Copenhagens with active adduction', '3×10'],
  ['Adductor rehab', 'Kneeling hip adductor stretch', '2×30 sec'],
  ['Adductor rehab', 'Thomas hip flexor stretch', '2×30 sec'],
  ['Adductor rehab', 'Pigeon stretch', PIGEON_DETAIL],
  ['Arm nerve', 'Radial nerve glides', '3×10'],
  ['Arm nerve', 'Wrist pronation on table', PRONATION_DETAIL],
  ['T-spine and pecs', 'Postural foam roll', FOAM_ROLL_DETAIL],
  ['T-spine and pecs', 'Banded thread the needle', ''],
  ['T-spine and pecs', 'Band row to external rotation to press', ROW_ER_DETAIL],
];
async function ensureDailyPtGoal() {
  if (await getSetting(DAILY_PT_GOAL_KEY)) return;
  if (await getTemplate('tpl-arm-a-thrower')) {
    const goals = (await getSetting('goals')) || [];
    if (!goals.some(g => g.id === 'goal-daily-pt')) {
      const d = new Date();
      const createdAt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const items = DAILY_PT_ITEMS.map(([group, title, detail], i) => ({ id: `pt-${i + 1}`, title, detail, group }));
      goals.unshift({ id: 'goal-daily-pt', title: 'Daily PT', target: items.length, unit: '', items, createdAt });
      await setSetting('goals', goals);
    }
  }
  await setSetting(DAILY_PT_GOAL_KEY, true);
}

// One-time: Marco wanted Hammer Curls and Reverse Cable Flys kept in Arm A (Thrower) as
// OPTIONAL slots (skip them when short on time) instead of dropped. The 1.7.40 copy of the
// template already landed on his device without them, so insert each right after its
// partner (hammer after DB Bicep Curls, flys after Rear Delt Fly Machine). Idempotent;
// skips any that are already there; no-op without the Thrower template.
const ARMA_THROWER_OPT_KEY = 'tplSync_armAThrowerOptionals_2026_11';
async function ensureArmAThrowerOptionals() {
  if (await getSetting(ARMA_THROWER_OPT_KEY)) return;
  const t = await getTemplate('tpl-arm-a-thrower');
  if (t && Array.isArray(t.exercises)) {
    const ex = t.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    let changed = false;
    const insertAfter = (afterId, slot) => {
      if (ex.some(e => e.exerciseId === slot.exerciseId)) return;
      const i = ex.findIndex(e => e.exerciseId === afterId);
      if (i === -1) return;
      ex.splice(i + 1, 0, slot);
      changed = true;
    };
    insertAfter('ex-semi-pronated-db-curls', { exerciseId: 'ex-hammer-curls', defaultSets: 2, targetReps: 10, optional: true });
    insertAfter('ex-rear-delt-fly-machine', { exerciseId: 'ex-reverse-cable-flys', defaultSets: 2, targetReps: 12, optional: true });
    if (changed) {
      ex.forEach((e, i) => { e.order = i; });
      t.exercises = ex;
      await addTemplate(t);
    }
  }
  await setSetting(ARMA_THROWER_OPT_KEY, true);
}

// One-time, targeted, non-destructive patch: turn Arm A's single machine-neutral
// pulldown into an auto-rotating close → machine-neutral → wide grip slot. Only
// touches that one slot (finishers and any other edits are preserved), only on a
// device that already has Arm A, and only once.
const PULLDOWN_ROTATION_KEY = 'tplSync_pulldownRotation_2026_07';
async function ensurePulldownRotation() {
  if (await getSetting(PULLDOWN_ROTATION_KEY)) return;
  const armA = await getTemplate('tpl-arm-a');
  if (armA && Array.isArray(armA.exercises)) {
    const slot = armA.exercises.find(e => e.exerciseId === 'ex-mn-lat-pulldown' && !e.variantIds);
    if (slot) {
      slot.exerciseId = 'ex-cg-lat-pulldown';
      slot.variantIds = ['ex-cg-lat-pulldown', 'ex-mn-lat-pulldown', 'ex-wg-lat-pulldown'];
      slot.variantMode = 'auto';
      await addTemplate(armA);
    }
  }
  await setSetting(PULLDOWN_ROTATION_KEY, true);
}

// Same targeted one-time patch for Arm A's seated row slot → close → wide rotation.
const ROW_ROTATION_KEY = 'tplSync_rowRotation_2026_07';
async function ensureRowRotation() {
  if (await getSetting(ROW_ROTATION_KEY)) return;
  const armA = await getTemplate('tpl-arm-a');
  if (armA && Array.isArray(armA.exercises)) {
    const slot = armA.exercises.find(e => e.exerciseId === 'ex-seated-cable-rows' && !e.variantIds);
    if (slot) {
      slot.variantIds = ['ex-seated-cable-rows', 'ex-wide-grip-row'];
      slot.variantMode = 'auto';
      await addTemplate(armA);
    }
  }
  await setSetting(ROW_ROTATION_KEY, true);
}

// One-time targeted patch: turn Arm B's tricep-pushdown slot into a CHOICE slot
// defaulting to Overhead Tricep Extension, so it starts on overhead each session
// and you swap to pushdowns on bad-wrist days. Preserves other slots.
const TRICEP_CHOICE_KEY = 'tplSync_tricepChoice_2026_07';
async function ensureTricepChoice() {
  if (await getSetting(TRICEP_CHOICE_KEY)) return;
  const armB = await getTemplate('tpl-arm-b');
  if (armB && Array.isArray(armB.exercises)) {
    const slot = armB.exercises.find(e => e.exerciseId === 'ex-rope-tricep-pushdowns' && !e.variantIds);
    if (slot) {
      slot.exerciseId = 'ex-overhead-tricep-extension';
      slot.variantIds = ['ex-overhead-tricep-extension', 'ex-rope-tricep-pushdowns'];
      slot.variantMode = 'choice';
      await addTemplate(armB);
    }
  }
  await setSetting(TRICEP_CHOICE_KEY, true);
}

// One-time targeted patch: swap Legs A's leg-press slot for Sumo Goblet Squat
// (too much quad volume alongside Bulgarians + leg extensions). Keeps its position.
const LEGSA_GOBLET_KEY = 'tplSync_legsAGoblet_2026_07';
async function ensureLegsAGoblet() {
  if (await getSetting(LEGSA_GOBLET_KEY)) return;
  const legsA = await getTemplate('tpl-legs-a');
  if (legsA && Array.isArray(legsA.exercises)) {
    const slot = legsA.exercises.find(e => e.exerciseId === 'ex-leg-press');
    if (slot) {
      slot.exerciseId = 'ex-sumo-goblet-squat';
      slot.defaultSets = 3;
      slot.targetReps = 12;
      slot.defaultWeight = 25;
      await addTemplate(legsA);
    }
  }
  await setSetting(LEGSA_GOBLET_KEY, true);
}

// One-time targeted patch: turn Legs A's final slot (Sumo Goblet Squat — or Leg
// Press on any device that never received the goblet swap) into a CHOICE slot:
// Nordic Hamstring Curl (primary) ⇄ Single-Leg Hamstring Curl for no-anchor days.
// Both 3×12. Keeps the slot's position; other slots untouched.
const LEGSA_NORDIC_KEY = 'tplSync_legsANordic_2026_07';
async function ensureLegsANordicCurl() {
  if (await getSetting(LEGSA_NORDIC_KEY)) return;
  const legsA = await getTemplate('tpl-legs-a');
  if (legsA && Array.isArray(legsA.exercises)) {
    const slot = legsA.exercises.find(e => e.exerciseId === 'ex-sumo-goblet-squat' || e.exerciseId === 'ex-leg-press');
    if (slot) {
      slot.exerciseId = 'ex-nordic-hamstring-curl';
      slot.variantIds = ['ex-nordic-hamstring-curl', 'ex-single-leg-hamstring-curl'];
      slot.variantMode = 'choice';
      slot.defaultSets = 3;
      slot.targetReps = 12;
      slot.defaultWeight = 30;
      await addTemplate(legsA);
    }
  }
  await setSetting(LEGSA_NORDIC_KEY, true);
}

// One-time targeted patch: insert Leg Press (3×10–12) into Legs B, right after
// Hip Thrusts. Every other slot keeps its exercise and just slides down one
// position (orders reindexed to array order). Idempotent — skips if a leg-press
// slot is already present.
const LEGSB_LEGPRESS_KEY = 'tplSync_legsBLegPress_2026_07';
async function ensureLegsBLegPress() {
  if (await getSetting(LEGSB_LEGPRESS_KEY)) return;
  const legsB = await getTemplate('tpl-legs-b');
  if (legsB && Array.isArray(legsB.exercises)) {
    const already = legsB.exercises.some(e => e.exerciseId === 'ex-leg-press');
    const idx = legsB.exercises.findIndex(e => e.exerciseId === 'ex-hip-thrusts');
    if (!already && idx !== -1) {
      legsB.exercises.splice(idx + 1, 0, { exerciseId: 'ex-leg-press', defaultSets: 3, targetReps: 12, defaultWeight: 180 });
      legsB.exercises.forEach((e, i) => { e.order = i; });
      await addTemplate(legsB);
    }
  }
  await setSetting(LEGSB_LEGPRESS_KEY, true);
}

// One-time targeted patch: turn Legs B's Smith-machine RDL slot into a CHOICE slot so
// the dumbbell RDL can be swapped in for the sessions where the Smith bar path is
// costing range of motion. Smith stays variantIds[0], i.e. still the default every
// session — the dumbbell version is opt-in per workout, not a replacement.
// Skips a slot that already carries its own rotation.
const LEGSB_DB_RDL_KEY = 'tplSync_legsBDbRdl_2026_09';
async function ensureLegsBDbRdl() {
  if (await getSetting(LEGSB_DB_RDL_KEY)) return;
  const legsB = await getTemplate('tpl-legs-b');
  if (legsB && Array.isArray(legsB.exercises)) {
    const slot = legsB.exercises.find(e => e.exerciseId === 'ex-rdl' && !e.variantIds);
    if (slot) {
      slot.variantIds = ['ex-rdl', 'ex-rdl-db'];
      slot.variantMode = 'choice';
      await addTemplate(legsB);
    }
  }
  await setSetting(LEGSB_DB_RDL_KEY, true);
}

// One-time targeted patch: add the Single-Leg Pallof Press finisher to Arm A, directly
// after the regular Pallof slot (so it stays ahead of Dead Hangs, which must be last).
// One set per side. Idempotent — skips if the finisher is already there, and no-ops on a
// device that has no Arm A. Deliberately NOT added to Legs B's Pallof slot; that was not
// asked for, and Legs B is force-sync territory.
const ARMA_SL_PALLOF_KEY = 'tplSync_armASingleLegPallof_2026_09';
async function ensureArmASingleLegPallof() {
  if (await getSetting(ARMA_SL_PALLOF_KEY)) return;
  const armA = await getTemplate('tpl-arm-a');
  if (armA && Array.isArray(armA.exercises)) {
    const already = armA.exercises.some(e => e.exerciseId === 'ex-pallof-press-single-leg');
    const idx = armA.exercises.findIndex(e => e.exerciseId === 'ex-pallof-press');
    if (!already && idx !== -1) {
      armA.exercises.splice(idx + 1, 0, { exerciseId: 'ex-pallof-press-single-leg', defaultSets: 1, targetReps: 10, defaultWeight: 10 });
      armA.exercises.forEach((e, i) => { e.order = i; });
      await addTemplate(armA);
    }
  }
  await setSetting(ARMA_SL_PALLOF_KEY, true);
}

// One-time: add the OPTIONAL "Arm A (Thrower)" template next to Arm A. Only on a device
// that already has Arm A (Marco's), never on a fresh install, and never over an existing
// copy (in-app edits to it win). Arm A itself is not touched.
const ARMA_THROWER_KEY = 'tplSync_armAThrower_2026_11';
async function ensureArmAThrowerOption() {
  if (await getSetting(ARMA_THROWER_KEY)) return;
  if ((await getTemplate('tpl-arm-a')) && !(await getTemplate('tpl-arm-a-thrower'))) {
    const tpl = ALL_TEMPLATES.find(t => t.id === 'tpl-arm-a-thrower');
    await addTemplate(JSON.parse(JSON.stringify(tpl)));
  }
  await setSetting(ARMA_THROWER_KEY, true);
}

// One-time: Arm B's machine shoulder press becomes a CHOICE slot defaulting to the
// half-kneeling landmine press, with a cable-press fallback (no landmine) and the old
// machine press still one tap away. Unilateral now, so 3 sets = 3 PER SIDE at 10 reps.
// The slot's default weight is dropped — 85 lb was the machine's number; each variant
// prefills from its own history instead. Skips a slot that already has a rotation.
const ARMB_PRESS_KEY = 'tplSync_armBShoulderPressChoice_2026_11';
async function ensureArmBShoulderPressChoice() {
  if (await getSetting(ARMB_PRESS_KEY)) return;
  const armB = await getTemplate('tpl-arm-b');
  if (armB && Array.isArray(armB.exercises)) {
    const slot = armB.exercises.find(e => e.exerciseId === 'ex-seated-shoulder-press' && !e.variantIds);
    if (slot) {
      slot.exerciseId = 'ex-half-kneeling-landmine-press';
      slot.variantIds = ['ex-half-kneeling-landmine-press', 'ex-half-kneeling-cable-press', 'ex-seated-shoulder-press'];
      slot.variantMode = 'choice';
      slot.targetReps = 10;
      delete slot.defaultWeight;
      await addTemplate(armB);
    }
  }
  await setSetting(ARMB_PRESS_KEY, true);
}

// One-time: Single-Arm Lateral Raises were seeded at defaultSets 6, and unilateral sets are
// PER SIDE, so the log showed 12 rows. Marco does 3 per side. Only corrects the seeded 6 —
// any other number was set in-app on purpose and is left alone.
const ARMB_LATERAL_KEY = 'tplSync_armBLateralRaiseSets_2026_11';
async function ensureArmBLateralRaiseSets() {
  if (await getSetting(ARMB_LATERAL_KEY)) return;
  const armB = await getTemplate('tpl-arm-b');
  if (armB && Array.isArray(armB.exercises)) {
    const slot = armB.exercises.find(e => e.exerciseId === 'ex-single-arm-lateral-raises' && e.defaultSets === 6);
    if (slot) { slot.defaultSets = 3; await addTemplate(armB); }
  }
  await setSetting(ARMB_LATERAL_KEY, true);
}

// One-time: the "optional" slot flag exists now (1.7.42). Mark Arm A (Thrower)'s
// Hammer Curls, Reverse Cable Flys and Cable Crunch optional on a device that already
// has the template. Only sets the flag — sets/reps/order/edits are left alone.
const ARMA_THROWER_OPTFLAG_KEY = 'tplSync_armAThrowerOptionalFlags_2026_11';
async function ensureArmAThrowerOptionalFlags() {
  if (await getSetting(ARMA_THROWER_OPTFLAG_KEY)) return;
  const t = await getTemplate('tpl-arm-a-thrower');
  if (t && Array.isArray(t.exercises)) {
    const ids = ['ex-hammer-curls', 'ex-reverse-cable-flys', 'ex-cable-crunch'];
    let changed = false;
    for (const e of t.exercises) if (ids.includes(e.exerciseId) && !e.optional) { e.optional = true; changed = true; }
    if (changed) await addTemplate(t);
  }
  await setSetting(ARMA_THROWER_OPTFLAG_KEY, true);
}

// One-time (1.7.43): Dead Hangs become OPTIONAL in Arm A (Thrower) while Marco's arm nerves
// are irritable. (1.7.43 also inserted his two PT drills at the front; he does those daily
// as PT, not as a warm-up, so 1.7.44 stopped inserting them — see ensureArmAThrowerDrillsOut.)
// Touches no other slot; no-op without the Thrower template.
const ARMA_THROWER_MOBILITY_KEY = 'tplSync_armAThrowerMobility_2026_11';
async function ensureArmAThrowerMobility() {
  if (await getSetting(ARMA_THROWER_MOBILITY_KEY)) return;
  const t = await getTemplate('tpl-arm-a-thrower');
  if (t && Array.isArray(t.exercises)) {
    const ex = t.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    let changed = false;
    for (const e of ex) if (e.exerciseId === 'ex-dead-hangs' && !e.optional) { e.optional = true; changed = true; }
    if (changed) {
      ex.forEach((e, i) => { e.order = i; });
      t.exercises = ex;
      await addTemplate(t);
    }
  }
  await setSetting(ARMA_THROWER_MOBILITY_KEY, true);
}

// One-time (1.7.44): take the two PT drills back out of Arm A (Thrower) on a device where
// 1.7.43 already inserted them. They stay in the exercise library (daily PT, not a warm-up).
const ARMA_THROWER_DRILLS_OUT_KEY = 'tplSync_armAThrowerDrillsOut_2026_11';
async function ensureArmAThrowerDrillsOut() {
  if (await getSetting(ARMA_THROWER_DRILLS_OUT_KEY)) return;
  const t = await getTemplate('tpl-arm-a-thrower');
  if (t && Array.isArray(t.exercises)) {
    const drills = ['ex-thread-the-needle', 'ex-row-er-press'];
    const ex = t.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).filter(e => !drills.includes(e.exerciseId));
    if (ex.length !== t.exercises.length) {
      ex.forEach((e, i) => { e.order = i; });
      t.exercises = ex;
      await addTemplate(t);
    }
  }
  await setSetting(ARMA_THROWER_DRILLS_OUT_KEY, true);
}


// ── 12-10 changes from Marco's list ───────────────────────────────────────────

// Daily PT: the three floor drills become ONE "Postural foam roll" item with its 3 parts
// (keeps the first drill's id so today's tick survives), pigeon stretch joins the leg
// group, wrist pronation joins the arm group, and the row-ER-press wording is fixed.
// Matches items by their current title, so anything Marco renamed in-app is left alone.
// Ticks key on item id; the past-days log is rescaled only if the item count changes.
const PT_DEC10_KEY = 'goalSync_dailyPt_2026_12_10';
export function applyPtDec10(goal, newId = n => `pt-${n}`) {
  const items = (goal.items || []).map(it => ({ ...it }));
  const find = re => items.findIndex(it => re.test(it.title || ''));
  const floor = [/^floor pec fl/i, /^floor opposite-arm/i, /^floor snow angel/i].map(find);
  if (floor.every(i => i !== -1) && find(/foam roll/i) === -1) {
    const keep = items[floor[0]];
    keep.title = 'Postural foam roll';
    keep.detail = FOAM_ROLL_DETAIL;
    const drop = new Set([items[floor[1]].id, items[floor[2]].id]);
    for (let k = items.length - 1; k >= 0; k--) if (drop.has(items[k].id)) items.splice(k, 1);
  } else if (find(/foam roll/i) === -1) {
    items.push({ id: '', title: 'Postural foam roll', detail: FOAM_ROLL_DETAIL, group: 'T-spine and pecs' });
  }
  const row = find(/row to external rotation/i);
  if (row !== -1) items[row].detail = ROW_ER_DETAIL;
  const insertAfterGroup = (group, item) => {
    let at = -1;
    items.forEach((it, k) => { if ((it.group || '') === group) at = k; });
    if (at === -1) items.push(item); else items.splice(at + 1, 0, item);
  };
  if (find(/pigeon/i) === -1) insertAfterGroup('Adductor rehab', { id: '', title: 'Pigeon stretch', detail: PIGEON_DETAIL, group: 'Adductor rehab' });
  if (find(/pronation/i) === -1) insertAfterGroup('Arm nerve', { id: '', title: 'Wrist pronation on table', detail: PRONATION_DETAIL, group: 'Arm nerve' });
  // Fresh ids for new items, never colliding with existing ones.
  // Avoid every id the list ever had, so a merged-away item's tick never lands on a new item.
  const used = new Set([...(goal.items || []), ...items].map(it => it.id).filter(Boolean));
  let n = 1;
  for (const it of items) {
    if (it.id) continue;
    while (used.has(newId(n))) n++;
    it.id = newId(n); used.add(it.id);
  }
  return { ...goal, items, target: items.length };
}
async function ensureDailyPtDec10() {
  if (await getSetting(PT_DEC10_KEY)) return;
  const goals = (await getSetting('goals')) || [];
  const gi = goals.findIndex(g => g.id === 'goal-daily-pt');
  if (gi !== -1 && Array.isArray(goals[gi].items) && goals[gi].items.length) {
    const before = goals[gi];
    const after = applyPtDec10(before);
    goals[gi] = after;
    await setSetting('goals', goals);
    // Today's ticks key on item id: drop ticks of merged-away items and keep today's count in step.
    const ids = new Set(after.items.map(it => it.id));
    const checks = (await getSetting('goalChecks')) || {};
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todays = ((checks[before.id] || {})[today] || []).filter(id => ids.has(id));
    if (checks[before.id] && checks[before.id][today]) {
      checks[before.id][today] = todays;
      await setSetting('goalChecks', checks);
      const log = (await getSetting('goalLog')) || {};
      (log[before.id] = log[before.id] || {})[today] = todays.length;
      await setSetting('goalLog', log);
    }
    if (after.items.length !== before.items.length) {
      const log = (await getSetting('goalLog')) || {};
      log[before.id] = rescaleChecklistLog(log[before.id] || {}, before.items.length, after.items.length);
      await setSetting('goalLog', log);
    }
  }
  await setSetting(PT_DEC10_KEY, true);
}

// Generic one-slot insert after an anchor, for the syncs below.
async function insertSlot(templateId, anchorMatch, slot) {
  const t = await getTemplate(templateId);
  if (!t || !Array.isArray(t.exercises)) return false;
  const ex = t.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (ex.some(e => e.exerciseId === slot.exerciseId)) return false;
  const i = ex.findIndex(anchorMatch);
  ex.splice(i === -1 ? ex.length : i + 1, 0, slot);
  ex.forEach((e, k) => { e.order = k; });
  t.exercises = ex;
  await addTemplate(t);
  return true;
}

// Legs A: prone banded hip IR right after the hip abduction machine (end if it is gone).
const LEGS_A_HIP_IR_KEY = 'tplSync_legsAHipIR_2026_12';
async function ensureLegsAHipIR() {
  if (await getSetting(LEGS_A_HIP_IR_KEY)) return;
  await insertSlot('tpl-legs-a', e => e.exerciseId === 'ex-hip-abduction-machine',
    { exerciseId: 'ex-prone-banded-hip-ir', defaultSets: 3, targetReps: 12 });
  await setSetting(LEGS_A_HIP_IR_KEY, true);
}

// Arm B: overhead extension then rope pushdowns as a superset pair (each round logs both).
// The device copy has them as ONE choice slot; split it back into two linked slots.
const ARMB_TRICEP_PAIR_KEY = 'tplSync_armBTricepPair_2026_12';
export function pairTriceps(exercises, ssId = 'ss-armb-triceps') {
  const ex = exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(e => ({ ...e }));
  const OH = 'ex-overhead-tricep-extension', ROPE = 'ex-rope-tricep-pushdowns';
  let i = ex.findIndex(e => e.exerciseId === OH || (e.variantIds || []).includes(OH));
  if (i === -1) {
    const r = ex.findIndex(e => e.exerciseId === ROPE);
    if (r === -1) return null;
    ex.splice(r, 0, { exerciseId: OH, defaultSets: ex[r].defaultSets || 3, targetReps: 12 });
    i = r;
  }
  const oh = ex[i];
  oh.exerciseId = OH;
  delete oh.variantIds; delete oh.variantMode;
  oh.supersetId = ssId;
  const r = ex.findIndex((e, k) => k !== i && e.exerciseId === ROPE);
  if (r === -1) {
    ex.splice(i + 1, 0, { exerciseId: ROPE, defaultSets: oh.defaultSets || 3, targetReps: 12, defaultWeight: 35, supersetId: ssId });
  } else {
    const [rope] = ex.splice(r, 1);
    rope.supersetId = ssId;
    delete rope.variantIds; delete rope.variantMode;
    ex.splice(ex.indexOf(oh) + 1, 0, rope);
  }
  ex.forEach((e, k) => { e.order = k; });
  return ex;
}
async function ensureArmBTricepPair() {
  if (await getSetting(ARMB_TRICEP_PAIR_KEY)) return;
  const t = await getTemplate('tpl-arm-b');
  if (t && Array.isArray(t.exercises)) {
    const ex = pairTriceps(t.exercises);
    if (ex) { t.exercises = ex; await addTemplate(t); }
  }
  await setSetting(ARMB_TRICEP_PAIR_KEY, true);
}

// Arm B: optional placeholder for the spider-grip forearm exercise, after rope roll-ups.
const ARMB_FOREARM_PICK_KEY = 'tplSync_armBForearmPick_2026_12';
async function ensureArmBForearmPick() {
  if (await getSetting(ARMB_FOREARM_PICK_KEY)) return;
  await insertSlot('tpl-arm-b', e => e.exerciseId === 'ex-forearm-rope-rollups',
    { exerciseId: FOREARM_PICK_IDS[0], variantIds: FOREARM_PICK_IDS.slice(), variantMode: 'choice', optional: true, defaultSets: 2, targetReps: 10 });
  await setSetting(ARMB_FOREARM_PICK_KEY, true);
}

// Ab finishers: Cable Crunch (Arm A, Arm A Thrower) and Dead Bug (Arm B) become
// auto-rotating slots that take turns with Stir the Pot. Only a slot without its own
// rotation is touched; every other edit to the templates is kept.
export function addStirPotRotation(exercises) {
  let changed = false;
  for (const slot of exercises || []) {
    if (slot.variantIds && slot.variantIds.length) continue;
    const ids = slot.exerciseId === 'ex-cable-crunch' ? AB_ROTATION.crunch
      : slot.exerciseId === 'ex-dead-bug' ? AB_ROTATION.deadBug : null;
    if (!ids) continue;
    slot.variantIds = ids; slot.variantMode = 'auto'; changed = true;
  }
  return changed;
}
const AB_STIRPOT_KEY = 'tplSync_abStirPot_2026_12';
async function ensureAbStirPotRotation() {
  if (await getSetting(AB_STIRPOT_KEY)) return;
  for (const id of ['tpl-arm-a', 'tpl-arm-a-thrower', 'tpl-arm-b']) {
    const tpl = await getTemplate(id);
    if (tpl && Array.isArray(tpl.exercises) && addStirPotRotation(tpl.exercises)) await addTemplate(tpl);
  }
  await setSetting(AB_STIRPOT_KEY, true);
}

// The app day now runs 4 am to 4 am. One-time backfill (2026-12-15):
//  - A logged workout that STARTED between midnight and 4 am, and is dated that same
//    calendar day, moves to the day before (Marco's midnight Arm sessions count for the
//    evening they began).
//  - PT ticks Marco re-clicked after midnight on Mon 12-14 landed on 12-15: merged back
//    into 12-14. Only while it is still before Tue 12-15 4 pm, so real Tuesday ticks
//    made later in the day are never moved.
export function lateNightDate(session) {
  if (!session || !session.startedAt || !session.date) return null;
  const s = new Date(session.startedAt);
  if (s.getHours() >= DAY_START_HOUR) return null;
  const cal = `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
  if (session.date !== cal) return null;
  const p = new Date(s.getFullYear(), s.getMonth(), s.getDate() - 1);
  return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}-${String(p.getDate()).padStart(2, '0')}`;
}
export function mergeDayTicks(checksForGoal = {}, from, to) {
  const moved = checksForGoal[from];
  if (!Array.isArray(moved) || !moved.length) return null;
  const merged = Array.from(new Set([...(checksForGoal[to] || []), ...moved]));
  const out = { ...checksForGoal, [to]: merged };
  delete out[from];
  return out;
}
const LATE_NIGHT_KEY = 'daySync_4amCutoff_2026_12_15';
async function ensureLateNightDays(now = new Date()) {
  if (await getSetting(LATE_NIGHT_KEY)) return;
  for (const s of await getAllSessions(100000)) {
    const d = lateNightDate(s);
    if (d) { s.date = d; await saveSession(s); }
  }
  if (now < new Date(2026, 11, 15, 16, 0, 0)) {
    const checks = (await getSetting('goalChecks')) || {};
    const pt = mergeDayTicks(checks['goal-daily-pt'], '2026-12-15', '2026-12-14');
    if (pt) {
      checks['goal-daily-pt'] = pt;
      await setSetting('goalChecks', checks);
      const log = (await getSetting('goalLog')) || {};
      const g = log['goal-daily-pt'] || (log['goal-daily-pt'] = {});
      g['2026-12-14'] = pt['2026-12-14'].length;
      delete g['2026-12-15'];
      await setSetting('goalLog', log);
    }
  }
  await setSetting(LATE_NIGHT_KEY, true);
}

// ── Dec 18 2026: Marco's PT rework ──────────────────────────────────────────────
// Legs (Adductor rehab) is every item, every day. The shoulder and arm list is one
// section sorted by priority (green every day, yellow most days, red when you can,
// mostly gym-only). Daily PT is DONE with every leg item plus 3 shoulder/arm items:
// no partial credit. Items link to library exercises so a logged workout ticks them.
const PT_REQUIRED_GROUP = 'Adductor rehab';
const PT_SHOULDER_GROUP = 'Shoulder and arm';
// [was (old title, to keep its id and today's tick), group, title, detail, priority, exerciseIds]
export const PT_DEC18_SPEC = [
  ['Seated hip rotations', PT_REQUIRED_GROUP, 'Seated hip rotations', '2×12', null, ['ex-seated-hip-rotations']],
  ['Copenhagens with active adduction', PT_REQUIRED_GROUP, 'Copenhagens with active adduction', '3×10', null, ['ex-copenhagen-adduction']],
  ['Kneeling hip adductor stretch', PT_REQUIRED_GROUP, 'Kneeling hip adductor stretch', '2×30 sec', null, ['ex-kneeling-hip-flexor-stretch']],
  ['Thomas hip flexor stretch', PT_REQUIRED_GROUP, 'Thomas hip flexor stretch', '2×30 sec', null, []],
  ['Pigeon stretch', PT_REQUIRED_GROUP, 'Pigeon stretch', PIGEON_DETAIL, null, ['ex-modified-pigeon']],
  [null, PT_SHOULDER_GROUP, 'Overcoming isometrics, ER and IR', '10 × 10 sec each way, all-out into the wall', 'daily', ['ex-overcoming-iso-er-ir']],
  ['Band row to external rotation to press', PT_SHOULDER_GROUP, 'Band row to external rotation to press', ROW_ER_DETAIL, 'daily', ['ex-row-er-press']],
  ['Wrist pronation on table', PT_SHOULDER_GROUP, 'Wrist pronation on table', '5 lb dumbbell, turn palm down to end range, 10 sec holds, 2 sets', 'daily', ['ex-wrist-pronation-db']],
  [null, PT_SHOULDER_GROUP, 'Brachioradialis holds', 'Hammer-grip hold + pronation hold, 3 × 30 sec each at 50-70%. New: check with your PT', 'daily', ['ex-brachioradialis-iso']],
  ['Banded thread the needle', PT_SHOULDER_GROUP, 'Banded thread the needle with sky rotation', '3×10 each side', 'often', ['ex-thread-the-needle']],
  ['Postural foam roll', PT_SHOULDER_GROUP, 'Postural ball series', 'On a Bosu or med ball: pec flys, opposite-arm reaches, snow angels (3 lb)', 'often', []],
  [null, PT_SHOULDER_GROUP, 'Wall Y with band at wrists', '2×10', 'often', ['ex-wall-y-band']],
  [null, PT_SHOULDER_GROUP, 'Bottoms-up KB Arnold press', '3×10 each arm (also on Arm A)', 'often', ['ex-bottoms-up-kb-arnold-press', 'ex-bottoms-up-kb-press']],
  [null, PT_SHOULDER_GROUP, 'Foam roller wall slides, band at wrists', 'Gym. 2×8 with a lift-off at the top (also opens Arm B)', 'sometimes', ['ex-foam-roller-wall-slide']],
  [null, PT_SHOULDER_GROUP, 'Half-kneeling Swiss ball wall press', 'Gym. 2×8 each arm (also on Arm B)', 'sometimes', ['ex-swiss-ball-wall-press']],
  [null, PT_SHOULDER_GROUP, 'Supraspinatus floor clocks', 'Gym, needs sliders. 3×6', 'sometimes', ['ex-supraspinatus-floor-clocks']],
  ['Radial nerve glides', PT_SHOULDER_GROUP, 'Radial nerve glides', '3×10, once in a while', 'sometimes', []],
];
export const PT_DONE_MIN = 3;
export function applyPtDec18(goal, today) {
  const old = goal.items || [];
  const byTitle = new Map(old.map(it => [String(it.title).toLowerCase(), it]));
  const used = new Set(old.map(it => it.id));
  let n = 0;
  const freshId = () => { do { n++; } while (used.has(`pt-${n}`)); used.add(`pt-${n}`); return `pt-${n}`; };
  const taken = new Set();
  const items = PT_DEC18_SPEC.map(([was, group, title, detail, priority, exerciseIds]) => {
    const prev = was ? byTitle.get(was.toLowerCase()) : null;
    const id = prev && !taken.has(prev.id) ? prev.id : freshId();
    taken.add(id);
    return { id, title, detail, group, ...(priority ? { priority } : {}), exerciseIds: exerciseIds.slice() };
  });
  const next = { ...goal, items, requiredGroups: [PT_REQUIRED_GROUP], doneMin: PT_DONE_MIN, prioritySince: today };
  next.target = checklistTarget(next);
  return next;
}
const PT_DEC18_KEY = 'goalSync_dailyPt_2026_12_18';
async function ensureDailyPtDec18() {
  if (await getSetting(PT_DEC18_KEY)) return;
  const goals = (await getSetting('goals')) || [];
  const gi = goals.findIndex(g => g.id === 'goal-daily-pt');
  if (gi !== -1 && Array.isArray(goals[gi].items) && goals[gi].items.length) {
    const today = appDayKey();
    const before = goals[gi];
    const oldTarget = before.items.length;
    const after = applyPtDec18(before, today);
    goals[gi] = after;
    await setSetting('goals', goals);
    const log = (await getSetting('goalLog')) || {};
    log[after.id] = rescaleChecklistLog(log[after.id] || {}, oldTarget, after.target);
    const checks = (await getSetting('goalChecks')) || {};
    const ids = new Set(after.items.map(it => it.id));
    const todays = ((checks[after.id] || {})[today] || []).filter(id => ids.has(id));
    if (todays.length) {
      checks[after.id][today] = todays;
      await setSetting('goalChecks', checks);
      log[after.id][today] = checklistCredit(after, todays);
    }
    await setSetting('goalLog', log);
  }
  await setSetting(PT_DEC18_KEY, true);
}

// A daily mobility list (morning or night). Done with any 3 of the 4.
export const MOBILITY_ITEMS = [
  ['Hip swivels', 'Shoulders square, hips turn back and forth, 2×20', ['ex-hip-swivels']],
  ['90/90 hip switches', '8-10 slow switches', []],
  ['Open books', '8 per side', []],
  ["World's greatest stretch", '4 per side', []],
];
const MOBILITY_KEY = 'goalSync_mobility_2026_12_18';
async function ensureMobilityGoal() {
  if (await getSetting(MOBILITY_KEY)) return;
  const goals = (await getSetting('goals')) || [];
  if (goals.some(g => g.id === 'goal-daily-pt') && !goals.some(g => g.id === 'goal-mobility')) {
    const items = MOBILITY_ITEMS.map(([title, detail, exerciseIds], i) => ({ id: `mob-${i + 1}`, title, detail, group: '', exerciseIds }));
    const g = { id: 'goal-mobility', title: 'Mobility (morning or night)', unit: '', items, doneMin: 3, createdAt: appDayKey() };
    g.target = checklistTarget(g);
    const pi = goals.findIndex(x => x.id === 'goal-daily-pt');
    goals.splice(pi + 1, 0, g);
    await setSetting('goals', goals);
  }
  await setSetting(MOBILITY_KEY, true);
}

// Templates (Dec 18): bottoms-up KB Arnold press on Arm A and Arm A (Thrower) right after
// the pulldown; Arm B opens with foam roller wall slides then the Swiss ball wall press;
// Stir the Pot leaves Arm B (the shoulder day) and stays on the Arm A days; Legs B gets a
// chop + reverse chop pair after the Pallof press.
async function insertAt(templateId, slot, where) {
  const t = await getTemplate(templateId);
  if (!t || !Array.isArray(t.exercises)) return false;
  const ex = t.exercises.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (ex.some(e => e.exerciseId === slot.exerciseId)) return false;
  const i = where(ex);
  ex.splice(i < 0 ? ex.length : i, 0, slot);
  ex.forEach((e, k) => { e.order = k; });
  t.exercises = ex;
  await addTemplate(t);
  return true;
}
export function dropStirPot(exercises) {
  let changed = false;
  for (const s of exercises || []) {
    if (Array.isArray(s.variantIds) && s.variantIds.includes('ex-stir-the-pot')) {
      s.variantIds = s.variantIds.filter(id => id !== 'ex-stir-the-pot');
      if (s.exerciseId === 'ex-stir-the-pot') s.exerciseId = s.variantIds[0];
      if (s.variantIds.length < 2) { delete s.variantIds; delete s.variantMode; }
      changed = true;
    }
  }
  return changed;
}
const SHOULDER_DEC18_KEY = 'tplSync_shoulderDec18_2026_12';
async function ensureShoulderDec18() {
  if (await getSetting(SHOULDER_DEC18_KEY)) return;
  const afterPulldown = ex => { const i = ex.findIndex(e => /lat-pulldown/.test(e.exerciseId)); return i === -1 ? 0 : i + 1; };
  for (const id of ['tpl-arm-a', 'tpl-arm-a-thrower']) {
    await insertAt(id, { exerciseId: 'ex-bottoms-up-kb-arnold-press', defaultSets: 3, targetReps: 8 }, afterPulldown);
  }
  await insertAt('tpl-arm-b', { exerciseId: 'ex-foam-roller-wall-slide', defaultSets: 2, targetReps: 8 }, () => 0);
  await insertAt('tpl-arm-b', { exerciseId: 'ex-swiss-ball-wall-press', defaultSets: 2, targetReps: 8 }, () => 1);
  const armB = await getTemplate('tpl-arm-b');
  if (armB && dropStirPot(armB.exercises)) await addTemplate(armB);
  const afterPallof = ex => { const i = ex.findIndex(e => e.exerciseId === 'ex-pallof-press'); return i === -1 ? -1 : i + 1; };
  if (await insertAt('tpl-legs-b', { exerciseId: 'ex-cable-wood-chop', defaultSets: 2, targetReps: 8, supersetId: 'ss-legsb-chops' }, afterPallof)) {
    await insertAt('tpl-legs-b', { exerciseId: 'ex-cable-reverse-wood-chop', defaultSets: 2, targetReps: 8, supersetId: 'ss-legsb-chops' },
      ex => ex.findIndex(e => e.exerciseId === 'ex-cable-wood-chop') + 1);
  }
  await setSetting(SHOULDER_DEC18_KEY, true);
}

// Pitching templates (Dec 18, later): Arm A (Thrower) becomes "Arm A (Pitching)" (same
// template, same history) with the incline slow-eccentric hammer curl in place of the
// optional hammer curls and the bottoms-up Arnold press optional. Arm B, Legs A and
// Legs B (Pitching) are added. The regular days are not touched.
export const PITCHING_TEMPLATE_IDS = ['tpl-arm-b-pitching', 'tpl-legs-a-pitching', 'tpl-legs-b-pitching'];
export function pitchArmA(t) {
  t.name = 'Arm A (Pitching)';
  for (const s of t.exercises || []) {
    if (s.exerciseId === 'ex-hammer-curls') { s.exerciseId = 'ex-incline-hammer-curl-eccentric'; s.defaultSets = 3; s.targetReps = 8; delete s.optional; delete s.variantIds; delete s.variantMode; }
    if (s.exerciseId === 'ex-bottoms-up-kb-arnold-press') s.optional = true;
  }
  if (!(t.exercises || []).some(s => s.exerciseId === 'ex-incline-hammer-curl-eccentric')) {
    const ex = (t.exercises || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const i = ex.findIndex(s => s.exerciseId === 'ex-semi-pronated-db-curls');
    ex.splice(i === -1 ? ex.length : i + 1, 0, { exerciseId: 'ex-incline-hammer-curl-eccentric', defaultSets: 3, targetReps: 8 });
    ex.forEach((s, k) => { s.order = k; });
    t.exercises = ex;
  }
  return t;
}
// Underhand grip (Dec 22): add it as the fourth grip in every pulldown rotation slot
// (close → neutral → wide → underhand). Only touches slots that rotate the close grip.
export function addUnderhandGrip(t) {
  let changed = false;
  for (const s of (t && t.exercises) || []) {
    if (Array.isArray(s.variantIds) && s.variantIds.includes('ex-cg-lat-pulldown') && !s.variantIds.includes('ex-ug-lat-pulldown')) {
      s.variantIds.push('ex-ug-lat-pulldown'); changed = true;
    }
  }
  return changed;
}
const UNDERHAND_KEY = 'tplSync_underhandPulldown_2026_12_22';
async function ensureUnderhandPulldown() {
  if (await getSetting(UNDERHAND_KEY)) return;
  for (const id of ['tpl-arm-a', 'tpl-arm-a-thrower', 'tpl-arm-b', 'tpl-arm-b-pitching']) {
    const t = await getTemplate(id);
    if (t && addUnderhandGrip(t)) await addTemplate(t);
  }
  await setSetting(UNDERHAND_KEY, true);
}
const PITCHING_KEY = 'tplSync_pitching_2026_12_18';
async function ensurePitchingDec18() {
  if (await getSetting(PITCHING_KEY)) return;
  const thrower = await getTemplate('tpl-arm-a-thrower');
  if (thrower && Array.isArray(thrower.exercises)) await addTemplate(pitchArmA(thrower));
  // Marco's own templates: a new person's phone (no Thrower template) does not get them.
  for (const id of thrower ? PITCHING_TEMPLATE_IDS : []) {
    if (await getTemplate(id)) continue;
    await addTemplate(JSON.parse(JSON.stringify(ALL_TEMPLATES.find(x => x.id === id))));
  }
  await setSetting(PITCHING_KEY, true);
}

// Dec 28: let the morning routine tick the matching PT and Mobility items. Runs on every
// load and writes only when a link is missing, so a restored older backup gets them too.
async function ensureMorningLinks() {
  const goals = (await getSetting('goals')) || [];
  if (linkMorningGoals(goals)) await setSetting('goals', goals);
}

// Dec 28: Marco's overcoming isometrics are 30 sec each way, morning and night.
const ISO_DOSE_KEY = 'goalSync_isoDose_2026_12_28';
async function ensureIsoDose() {
  if (await getSetting(ISO_DOSE_KEY)) return;
  const goals = (await getSetting('goals')) || [];
  const it = goals.flatMap(g => g.items || []).find(x => x.detail === '10 × 10 sec each way, all-out into the wall');
  if (it) { it.detail = '3 × 10 sec each way, all-out into the wall. Morning and night'; await setSetting('goals', goals); }
  await setSetting(ISO_DOSE_KEY, true);
}
