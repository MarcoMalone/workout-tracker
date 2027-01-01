// App version + human-readable changelog. Shown in Settings → About, and the
// newest entry is surfaced once when the version changes (see whatsnew.js).
// Bump APP_VERSION and prepend an entry when you ship something user-visible.
export const APP_VERSION = '1.7.61';

// Newest first. Keep entries short and plain-language — a tester reads these.
export const CHANGELOG = [
  {
    v: '1.7.61',
    date: '2026-12-31',
    items: [
      'Add from my notes: paste a workout from your Notes app, or open a text file. The app finds the exercises, sets, reps and weights, and you check them before saving. No AI or key needed.',
      'New phones include Marco’s workouts as examples. Use them, change them, or remove them.',
    ],
  },
  {
    v: '1.7.60',
    date: '2026-12-31',
    items: [
      'Ask Marco or suggest a feature: type a question or an idea in Settings. Marco answers in the app, and ideas show as New, Planned, In the app or Not now.',
      'Morning and night routine: tap “+ Time” to add an exercise you did but skipped in the timer, or “Edit” to fix a time. It works during a run and later from History.',
      'Change the number of sets on any routine exercise, and tap “Set done” to time each set. The app remembers your number of sets.',
    ],
  },
  {
    v: '1.7.59',
    date: '2026-12-31',
    items: ['New phones start clean: the pitching workouts no longer show up for someone who just installed the app.'],
  },
  {
    v: '1.7.58',
    date: '2026-12-29',
    items: [
      'Morning Check-In: type sleep as hours and minutes (8 h 7 min). The app does the conversion.',
      'One name per exercise: 90/90 hip switches are now “Seated hip rotations” everywhere. Ticking it on one list ticks it on the other, and the plan lists it once. Open books say how to do them.',
      'Finishing the morning plan’s must-do list now always finishes Daily PT, and Mobility too at 30 or 45 minutes.',
      'Squat holds say to rock back and forth, and thoracic twists in the squat hold come right after.',
    ],
  },
  {
    v: '1.7.57',
    date: '2026-12-28',
    items: [
      'Daily plan: the Log screen shows what you must do this morning, then optional exercises in three tiers, most due first. It uses your times, your PT ticks and yesterday’s workout, fits 15, 30 or 45 minutes, and suggests today’s lift.',
      'A night plan after 5 pm: isometrics, wrist care, flex bar, then the stretches you missed.',
      'Tap Tired or Threw yesterday and the plan adjusts. Copenhagens can be 2 or 3 rounds.',
    ],
  },
  {
    v: '1.7.56',
    date: '2026-12-28',
    items: [
      'Morning routine: a card on the Log screen that walks you through each exercise and times it. Tap “Done, next”, skip, pause, or tap any exercise to jump to it. What you finish ticks your PT and Mobility lists, and your times are saved in History.',
    ],
  },
  {
    v: '1.7.55',
    date: '2026-12-28',
    items: [
      'Share a workout: open it in History and tap Share. It makes a one-page PDF (dark, like the app) with every exercise, set and weight, and opens your phone’s share menu so you can text it. Switches let you add PT exercises, changes and PRs, or your notes; all start off.',
    ],
  },
  {
    v: '1.7.54',
    date: '2026-12-22',
    items: [
      'Machine or cable taken? Cards now show a “Taken? Swap:” row with a dumbbell or band stand-in. Tapping one swaps it for this workout only; the first button switches back.',
      'Underhand-grip lat pulldown added as the fourth grip in the pulldown rotation (close, neutral, wide, underhand).',
      'Morning Check-In: “More from Garmin sleep” holds resting HR, overnight HR, respiration, skin temp change and SpO2. All optional.',
    ],
  },
  {
    v: '1.7.53',
    date: '2026-12-18',
    items: [
      'Pitching days, listed first: Arm A (Pitching) (the old Thrower day, now with incline slow-eccentric hammer curls), Arm B (Pitching), Legs A (Pitching) and Legs B (Pitching). No machine or barbell overhead pressing. Your regular days are unchanged.',
      'Cardio: tap “+ Add cardio” under the exercises during a workout, or open the workout in History afterwards. Pick the machine, enter minutes (level, distance and calories are optional). Those minutes come off the lifting time and show on their own line.',
      "PT colors now use the app's volt green: brightest = every day, faded = when you can. Skipped items in the Due line show in red.",
      'Arm B (Pitching): incline Y-T raises, plus lateral raises as an optional 2 sets.',
    ],
  },
  {
    v: '1.7.52',
    date: '2026-12-18',
    items: [
      'Daily PT is now done or not done: every Adductor rehab item plus any 3 shoulder and arm items. When you hit it, it says PT done for today.',
      'Shoulder and arm PT is one list, colored by how often: green every day, yellow most days, red when you can (mostly gym). New: overcoming isometrics, brachioradialis holds, wall Y, bottoms-up KB Arnold press, foam roller wall slides, Swiss ball wall press, floor clocks. Pronation now uses a dumbbell with 10-sec holds.',
      'A Due line names the PT you have been skipping and for how long. The coach sees it too.',
      'PT done in the gym ticks itself: finish a workout with a PT exercise in it and its box is checked for that day.',
      "New Mobility list (morning or night): hip swivels, 90/90 switches, open books, world's greatest stretch. Done with any 3.",
      'Arm A days: bottoms-up KB Arnold press after the pulldown. Arm B opens with foam roller wall slides and the Swiss ball wall press. Stir the Pot is off Arm B (your shoulder day) and stays on Arm A. Legs B: wood chop and reverse wood chop pair after the Pallof.',
    ],
  },
  {
    v: '1.7.51',
    date: '2026-12-15',
    items: [
      'Your day now runs 4 am to 4 am. A workout or PT tick after midnight counts for the day before, so Daily PT no longer resets at midnight and late workouts land on the right day in the charts.',
      'Workouts you already logged that started between midnight and 4 am moved to the day before. Tonight\u2019s re-clicked PT went back onto Monday.',
    ],
  },
  {
    v: '1.7.50',
    date: '2026-12-11',
    items: [
      'New core exercise: Stir the Pot on the stability ball (forearms on the ball, plank, circles one way then the other).',
      'Ab finishers now take turns with it, like the lat pulldown grips: Cable Crunch on Arm A and Arm A (Thrower), Dead Bug on Arm B. Tap the other chip on the card to swap for the day.',
    ],
  },
  {
    v: '1.7.49',
    date: '2026-12-10',
    items: [
      'Daily PT updated: the three floor drills are now one “Postural foam roll” item with its 3 parts, plus Pigeon stretch (legs) and Wrist pronation on table (arm). The row to external rotation to press wording is fixed.',
      'Legs A: new Prone Banded Hip Internal Rotation, right after the hip abduction machine. Setup and cues are in its notes.',
      'Arm B: Overhead Tricep Extension and Rope Pushdowns are now a pair. Each round logs both: extensions to failure, then straight into pushdowns.',
      'Arm B: an optional forearm slot until you pick your spider-grip exercise. Choose claw-grip plate raise, fingertip roll curl or spiders on the card.',
      'Mid-workout, tap “Log” at the top to see today’s log and PT without ending the workout. The Resume bar shows the workout and how long it has been going.',
      'Add Exercise now has “Create new exercise”: name, body area, one side or both, weighted or bodyweight, reps or time. It saves to your list, marked custom.',
    ],
  },
  {
    v: '1.7.48',
    date: '2026-12-06',
    items: [
      'Coach: one check-in box instead of the Arms / Legs / Core picker. Tell it everything (sleep, being sick, how late it is, how much time you have, what you want) and it reads all your recent sessions, not just one area.',
      'After it answers, tap “Build this workout” and it builds what it recommended, mixing arms, legs and core when that fits. Or tap “Use a saved workout instead”.',
      'The coach now sees your Daily PT for the past week, so it knows about missed days.',
    ],
  },
  {
    v: '1.7.47',
    date: '2026-11-29',
    items: [
      'Daily PT checklist. A new “Daily PT” goal sits at the top of Daily Goals on the Log tab. Tap it to open the list and tick each exercise as you do it.',
      'A day counts only when every item is ticked, and the streak counts full days. Days where you did some but not all are tallied as partial, so you can see if it is becoming a habit.',
      'Tap “Edit list” to change the exercises: one per line, details after a comma, and a line ending in a colon starts a group.',
      'Any goal can now be a checklist: add items when you create or edit it.',
    ],
  },
  {
    v: '1.7.46',
    date: '2026-11-29',
    items: [
      'Progress tab reordered. Exercise Progress and Running Efficiency now sit right below This Week’s Volume.',
      'Lifts to Watch moved to just above Personal Records.',
      'Left/Right Balance moved to the bottom of the page.',
    ],
  },
  {
    v: '1.7.45',
    date: '2026-11-27',
    items: [
      'Reference photos. During a workout, tap the gear on any exercise and the top of the panel shows a start photo and a finish photo. Tap a photo to enlarge it.',
      '47 exercises have library photos. Where the library only has a close match (a different machine or grip), the panel says so.',
      'No photo, or the wrong one? Tap “Add a photo” to use your own from the camera or photo library, for example a shot of your PT handout. Your photos are included in backups.',
      '“Search for a demo” opens an image search for that exercise.',
      'Photos download once in the background, then work offline.',
    ],
  },
  {
    v: '1.7.44',
    date: '2026-11-27',
    items: [
      'Arm A (Thrower) no longer opens with Thread the Needle and Row to External Rotation to Press. They are daily PT, not a warm-up. Both stay in your exercise library.',
      'Dead Hangs stay optional in Arm A (Thrower), and the new notes on curls and the half-kneeling row stay.',
    ],
  },
  {
    v: '1.7.43',
    date: '2026-11-27',
    items: [
      'Arm A (Thrower) now opens with your two PT drills: Thread the Needle for the upper back (2 sets of 8 per side) and Row to External Rotation to Press (2 sets of 10 per side, light).',
      'Dead Hangs are optional in Arm A (Thrower) for now. While your arm nerves are irritable, keep your feet down and take only part of your weight, or skip them.',
      'New coaching notes: lower DB Bicep Curls for 3 seconds to a straight elbow, and reach long at the front of the half-kneeling cable row.',
    ],
  },
  {
    v: '1.7.42',
    date: '2026-11-14',
    items: [
      'Optional exercises are now marked. They get a purple tint, a purple ring and an OPTIONAL tag in the top-right corner.',
      'Skipped one? If you don’t check off a single set of an optional exercise, it’s left out when you finish, so it never counts as done.',
      'In Arm A (Thrower), Hammer Curls, Reverse Cable Flys and Cable Crunch are optional.',
      'Mark any exercise optional yourself: edit a template and tap the “Optional” pill on that exercise.',
    ],
  },
  {
    v: '1.7.41',
    date: '2026-11-14',
    items: [
      'Arm A (Thrower): Hammer Curls (2 sets, after your bicep curls) and Reverse Cable Flys (2 sets, after the rear delt fly machine) are back as optional extras. Do them when you have time, or tap the X to skip them.',
    ],
  },
  {
    v: '1.7.40',
    date: '2026-11-14',
    items: [
      'New optional workout: Arm A (Thrower). It sits next to your regular Arm A, which hasn’t changed. It starts with fast cable rotations, swaps in a half-kneeling single-arm cable row and a cable lift, and drops reverse cable flys and hammer curls. Cable Crunch is optional, so skip it if you’re short on time.',
      'Semi-Pronated DB Curls are now just DB Bicep Curls. Your history and PRs carry over.',
      'Arm B: the machine shoulder press is now a pick-one slot. Half-Kneeling Landmine Press is the default; tap the cable press if there’s no landmine, or the machine press to go back to the old way. Each one tracks its own weights.',
      'Arm B: Single-Arm Lateral Raises are back to 3 sets per side (they were set to 6 per side).',
    ],
  },
  {
    v: '1.7.39',
    date: '2026-11-13',
    items: [
      'Fixed: Keep Screen On could quietly stop working after the app updated itself mid-workout, or after you came back from another app. iPhone only allows it right after a tap, so the app now grabs it again on your next tap.',
      'The “Screen stays on” note under your workout now tells the truth. If your phone has turned it off, it says “Screen may sleep — tap anywhere to keep it on” until a tap gets it back.',
    ],
  },
  {
    v: '1.7.38',
    date: '2026-11-13',
    items: [
      'Fixed: the End Time you set during a workout could disappear if the app closed before your next tap. It now saves the moment you set it. Same for the start time and date.',
      'Start and end times always count on the day the workout started, even if you finish logging it later or the next day.',
      'Removing an exercise (or undoing it) keeps you where you were in the workout instead of jumping back to the top.',
      'Reorder now fills the whole screen, with Done pinned to the bottom. Hold an exercise near the top or bottom edge while dragging and the list keeps scrolling, so you can move it from the very top to the very bottom.',
    ],
  },
  {
    v: '1.7.37',
    date: '2026-10-02',
    items: [
      'One-sided exercises now take turns on which side goes first: the first one in your workout starts on the left, the next on the right, and so on. Next time you do that workout it flips, so every exercise gets its turn leading with each side.',
      'Last time’s numbers now follow the side, not the row. If your right side lifted more last week, that weight shows up on your right sets, even when you start on the other side.',
      'The “Start side” switch in an exercise’s settings still works, but now it only changes this workout.',
    ],
  },
  {
    v: '1.7.36',
    date: '2026-09-29',
    items: [
      'Fixed: the app was showing a blank screen after the last update. A typo in the update notes stopped the whole app from loading. Your workouts and history were never touched.',
    ],
  },
  {
    v: '1.7.35',
    date: '2026-09-24',
    items: [
      'This Week now shows the date under each day — "W 24" instead of just "W" — and today’s bar is highlighted, so you can tell exactly which day a bar belongs to.',
      '"Last performed" now includes the weekday: "Arm A · Fri, Sep 19" instead of "Arm A · Sep 19".',
      'Arm A: added a Single-Leg Pallof Press finisher, one set per side, right after the regular Pallof sets. It tracks its own weight and history, so it shows up on its own in Progress.',
    ],
  },
  {
    v: '1.7.34',
    date: '2026-09-21',
    items: [
      'Fixed: machine setups (and start side) no longer disappear. Saving one worked, but the exercise library refresh on every app launch was quietly overwriting it with the built-in version. Anything you save now sticks. Setups lost before this update are gone — re-enter them once and they will hold.',
      'Fixed: editing an exercise in Settings no longer wipes its machine setup, start side, or variation grouping.',
      'Legs B: the Romanian Deadlift slot is now a choice — tap the exercise name to swap the Smith machine version for Romanian Deadlift (Dumbbell) on days you want the fuller range of motion. Smith is still the default.',
    ],
  },
  {
    v: '1.7.33',
    date: '2026-09-14',
    items: [
      'Superset exercises now have the same settings gear as standalone ones. Every linked exercise gets its own machine setup, its own start side, and its own per-workout note, whether 2 or 10 exercises are linked.',
      'From a linked exercise\'s settings you can now add another exercise to the superset, take just that one exercise out (the rest stay linked), or remove it from the workout.',
    ],
  },
  {
    v: '1.7.32',
    date: '2026-09-08',
    items: [
      'Fixed reordering not sticking — dragging exercises to a new order and tapping Done now actually saves the new order (the drop wasn\'t always registering on touch).',
    ],
  },
  {
    v: '1.7.31',
    date: '2026-09-03',
    items: [
      'Adding a single-side exercise (like Pallof Press) now drops in paired L/R sets, not singles.',
      'Reorder screen: the Finish Workout button no longer floats over the list, and holding to drag no longer selects the text.',
      'Add-exercise search now stays pinned at the top so the keyboard doesn\'t cover the exercise list.',
      'Logging a set now clears any lingering "rest done" message and starts the next rest timer right away — no need to tap "Got it" first.',
    ],
  },
  {
    v: '1.7.30',
    date: '2026-08-28',
    items: [
      'New Running Efficiency section on the Progress tab — your aerobic efficiency (distance per heartbeat) and cadence trending over recent runs, so you can see fitness improving even when your pace looks the same.',
    ],
  },
  {
    v: '1.7.29',
    date: '2026-08-28',
    items: [
      'New Left / Right Balance board on the Progress tab — your side-to-side gap over time for each single-side exercise, with a trend arrow and a flag when a gap stays above 15%. Watch the gap close as you rehab.',
    ],
  },
  {
    v: '1.7.28',
    date: '2026-08-28',
    items: [
      'Training load (ACWR) is now run-aware: a hard run counts more than an easy jog, and walks count as the lighter effort they are — weighted by your effort rating or heart rate. Your Progress gauge and the Today chip both get more accurate.',
    ],
  },
  {
    v: '1.7.27',
    date: '2026-08-28',
    items: [
      'New "Today" chip on the Log tab — a green / amber / red read on whether to push or ease off, combining your readiness, training load (ACWR), and any active pain into one glance.',
      'Settings → Anthropic API Key now has Show and Copy buttons, so you can retrieve the key you saved on this device.',
    ],
  },
  {
    v: '1.7.26',
    date: '2026-08-28',
    items: [
      'Security hardening (nothing you\'ll notice): the database library is now bundled into the app instead of loaded from a third-party CDN, added a content-security policy, and retired the old Excel-import library. CSV import still works — just export your sheet as CSV.',
    ],
  },
  {
    v: '1.7.25',
    date: '2026-08-27',
    items: [
      'Morning check-in now has optional watch fields — sleep hours, HRV, and Body Battery — and they feed your Coach. Start logging them now to build up a baseline.',
      'The app now keeps a history of the pain you log (not just the most recent), so flares can be tracked against your training over time.',
    ],
  },
  {
    v: '1.7.24',
    date: '2026-08-27',
    items: [
      'The Coach can now see your runs. Your recent runs (pace, heart rate, cadence, and whether you faded) feed into the pre-workout Coach, and every run has a new "Coach debrief" button for specific feedback on that run.',
    ],
  },
  {
    v: '1.7.23',
    date: '2026-08-27',
    items: [
      'Fixed reordering exercises: dragging to reorder — both mid-workout and in the template editor — no longer glitches or jumps on touch. The list now moves smoothly under your finger.',
    ],
  },
  {
    v: '1.7.22',
    date: '2026-08-27',
    items: [
      'Better run graphs: mile splits now compare against your run\'s own range (fastest, slowest, and average called out) instead of flat zero-based bars, and the pace/heart-rate/cadence charts plot against distance with a scrub line you can drag, an average-pace line, and a zoomed-in pace scale.',
    ],
  },
  {
    v: '1.7.21',
    date: '2026-08-27',
    items: [
      'Open a Strava run to see its graphs — mile splits, heart rate, pace, and cadence over the run. They load from Strava the first time and are saved for next time.',
    ],
  },
  {
    v: '1.7.20',
    date: '2026-08-26',
    items: [
      'Redesigned the welcome screen to match the app — a proper dumbbell brand mark instead of the emoji, and cleaner styling across the whole first-run flow.',
    ],
  },
  {
    v: '1.7.19',
    date: '2026-08-26',
    items: [
      'Importing Strava history now replaces a run you logged by hand with the richer Strava version (heart rate, elevation, cadence) instead of leaving a duplicate. Matching runs are pre-checked as "replaces your manual entry" — uncheck any you\'d rather keep.',
    ],
  },
  {
    v: '1.7.18',
    date: '2026-08-26',
    items: [
      'The app now updates itself automatically — it checks for a new version on launch and each time you switch back to it, so it no longer gets stuck on an old version.',
    ],
  },
  {
    v: '1.7.17',
    date: '2026-08-25',
    items: [
      'Strava now connects on the installed iPhone app: tap Connect Strava, approve, then copy the code it shows and paste it in Settings → Strava → Paste connection code. (Connect now opens in a separate tab so the app no longer shows a "page not found" behind it.)',
    ],
  },
  {
    v: '1.7.14',
    date: '2026-08-25',
    items: [
      'Fixed the home-screen app icon — the app now installs to your phone as a real app (Share → Add to Home Screen) with a proper dumbbell icon.',
    ],
  },
  {
    v: '1.7.13',
    date: '2026-08-25',
    items: [
      'Strava sync is live: Settings → Strava → "Sync now" pulls new runs/walks, "Import history" backfills your past activities. Pick what to import; likely duplicates of hand-logged runs are flagged. Imported runs show HR, cadence, elevation, and a View on Strava link.',
    ],
  },
  {
    v: '1.7.12',
    date: '2026-08-25',
    items: [
      'Strava: you can now Connect your Strava account in Settings (read-only). Runs/walks syncing lands next — this is the connection step.',
    ],
  },
  {
    v: '1.7.11',
    date: '2026-08-14',
    items: [
      'New look: the emoji icons across the app are replaced with a sleek, cohesive line-icon set — buttons, controls, stats, run/walk, and headers. Theme-aware (light + dark).',
    ],
  },
  {
    v: '1.7.10',
    date: '2026-08-14',
    items: [
      'Adding a set mid-workout now pre-fills it with your last set\'s weight & reps (or, if you haven\'t logged one yet, the last time you did the exercise) — no more retyping.',
    ],
  },
  {
    v: '1.7.9',
    date: '2026-08-12',
    items: [
      'Fixed cross-exercise drop sets getting cut off — the drop\'s name now sits on its own line so weight/reps/✓ are always visible.',
      'The ⚙ gear on each exercise is now a full settings panel: start side (left- or right-first for per-side exercises), machine setup, this-workout note, and the superset link — all in one place, off the main card.',
      'Reorder exercises mid-workout — new ⇅ Reorder button next to Add Exercise (drag, supersets move together).',
      'Added "Cambered Bar Tricep Pushdowns" as its own exercise (separate from the rope version).',
    ],
  },
  {
    v: '1.7.8',
    date: '2026-08-12',
    items: [
      'Rest timer now runs off your phone\'s clock — it keeps counting while you\'re out of the app and shows the right time (or "Rest done") the moment you come back.',
      'New ⚙ Setup note per exercise: record seat height, pad/pin positions, etc. once and see them every time you log that exercise (separate from the per-workout 📝 note).',
      '"Drop into…" exercise picker now has a search box.',
    ],
  },
  {
    v: '1.7.7',
    date: '2026-08-10',
    items: [
      'Walks now record a start time too (log form + editable in History + shown in the list), matching runs.',
    ],
  },
  {
    v: '1.7.6',
    date: '2026-08-10',
    items: [
      'Logged workouts are now editable — tap a workout in History, hit "Edit sets," and fix any weight/reps (or seconds), add or remove sets, then Save.',
      'Runs now record a start time (editable in History and shown in the list) — helpful for two-a-day context.',
    ],
  },
  {
    v: '1.7.5',
    date: '2026-08-10',
    items: [
      'Runs are now editable from History — tap a run, then Edit under Stats to fix distance, duration, or effort (pace recalculates automatically).',
      'Walks are editable too: duration, speed, distance, and calories.',
    ],
  },
  {
    v: '1.7.4',
    date: '2026-08-10',
    items: [
      'Add Exercise (during a workout) now has a search box — type to filter by name or body part instead of scrolling the whole list.',
    ],
  },
  {
    v: '1.7.3',
    date: '2026-08-05',
    items: [
      'Build Me a Workout can now see your saved workouts — say "combine Legs A and Legs B" or "like Arm A but 30 min" and it uses them.',
      'Template editor: new Reorder button — drag exercises to reorder as name chips; supersets move as one block and can be unlinked there.',
    ],
  },
  {
    v: '1.7.2',
    date: '2026-07-30',
    items: [
      'Legs A: last slot is now a Nordic Hamstring Curl / Single-Leg Hamstring Curl choice (3×12) — tap the chip to switch to single-leg when there\'s no anchor.',
      'Legs B: added Leg Press (3×10–12) right after Hip Thrusts; everything else stays the same.',
    ],
  },
  {
    v: '1.7.1',
    date: '2026-07-30',
    items: [
      'Drop sets no longer show up in progress charts (they still appear in "Previous").',
      'Legs A: swapped Leg Press for Sumo Goblet Squat (3×12, 25 lb) to cut quad volume.',
    ],
  },
  {
    v: '1.7.0',
    date: '2026-07-30',
    items: [
      'Linked (superset) exercises now show their previous reps/weights and grip/variant switcher, and have a shared note.',
      'Cross-exercise drop sets: tap ⇄ on any drop to make it a different exercise (e.g. pushdowns as the drop for overhead extension).',
      'Link 3+ exercises into one circuit.',
    ],
  },
  {
    v: '1.6.1',
    date: '2026-07-23',
    items: [
      'Walk duration now accepts minutes or mm:ss (e.g. 47:23) — you can log seconds, same as runs.',
    ],
  },
  {
    v: '1.6.0',
    date: '2026-07-23',
    items: [
      'Walks & Runs now show as weekly miles bars — each week stacked by session and shaded by distance. Tap a bar to see that week\'s sessions.',
      'Removed the little 12-week grids under each exercise tab.',
    ],
  },
  {
    v: '1.5.0',
    date: '2026-07-23',
    items: [
      'Create exercise variations: check "Has variations" when adding an exercise, list the grips/angles, and it makes one linked exercise each.',
      'Group existing exercises: a new Settings tool links exercises that are variations of one movement.',
      'Add a whole variation group to a workout slot in one tap in the template editor.',
      'Arm B triceps now default to Overhead and swap to Pushdowns for bad-wrist days (tap to switch).',
      'Choice slots now always start on your main variant.',
    ],
  },
  {
    v: '1.4.1',
    date: '2026-07-23',
    items: [
      'Arm A seated rows now rotate close-grip → wide-grip, like the pulldowns.',
      'Renamed "MN Lat Pulldown (A18)" to "Neutral-Grip Lat Pulldown" and dropped the old machine code.',
    ],
  },
  {
    v: '1.4.0',
    date: '2026-07-23',
    items: [
      'Rotating grips: Arm A pulldowns now cycle close → machine-neutral → wide automatically, each its own chart. Tap to switch mid-workout.',
      'Any template slot can rotate through variants — auto-advance (grips) or choice (optional swaps). Set it up in the template editor.',
      'Added close-grip & wide-grip lat pulldown, plus landmine/bottoms-up KB press options for shoulder-stability swaps.',
      'The Ask-the-Coach builder now runs on a smarter model (Claude Sonnet 5) at the same speed.',
    ],
  },
  {
    v: '1.3.0',
    date: '2026-07-23',
    items: [
      'Progressive overload: when you hit all your reps, the exercise suggests a small weight bump next time.',
      'Progress tab now shows your weekly running and walking, not just lifting volume.',
      'Ask-the-Coach workout builder is more reliable and tells you why if it can\'t build one.',
      'Coach-built workouts reuse your existing exercises instead of making near-duplicates.',
      'New in Settings: merge duplicate exercises so their history and charts combine.',
    ],
  },
  {
    v: '1.2.0',
    date: '2026-07-23',
    items: [
      'Reworked leg days: Legs A (quad), Legs B (glute/hip), and a new Legs C (full PT + core + foot/ankle).',
      'Arm A and Arm B now finish with a short core block.',
      'Run duration accepts plain minutes or mm:ss.',
    ],
  },
  {
    v: '1.1.0',
    date: '2026-07-09',
    items: [
      'Ask the Coach to build you a workout: describe what you want and it designs one from your exercises, then starts it.',
      'Supersets: link exercises (in a template or mid-workout) and log them in rounds.',
      'Faster Progress tab and a tidier, collapsible Settings screen.',
    ],
  },
  {
    v: '1.0.0',
    date: '2026-07-08',
    items: [
      'Calmer confirmations everywhere, with one-tap Undo for deletes.',
      'New Privacy and About screens; clear your API key anytime.',
      'A backup reminder, and a preview of what a restore will change.',
    ],
  },
  {
    v: '0.9.0',
    date: '2026-07-08',
    items: [
      'Contextual help: tap any ⓘ or underlined term for a plain-language explainer.',
      'Progress charts restyled to match the rest of the app.',
    ],
  },
  {
    v: '0.8.0',
    date: '2026-07-07',
    items: [
      'Your screen stays awake during a workout, with a haptic buzz when you log a set.',
      'Bigger, glanceable rest timer and a one-tap "Repeat set".',
    ],
  },
];
