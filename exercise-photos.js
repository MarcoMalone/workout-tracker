// Reference photos for exercises: a start frame and a finish frame per exercise.
//
// Library photos live in exercise-photos/<exercise id>/0.jpg and 1.jpg. They come from
// the public-domain free-exercise-db (github.com/yuhonas/free-exercise-db, Unlicense),
// resized to 640px. `src` records which entry of that dataset each one is. `similar`
// marks a closest-match photo (different machine, grip or stance) so the UI can say so.
// Exercises with no entry here have no library photo; the user can attach their own,
// stored per exercise in app_settings under userPhotoKey(id) so it rides along in backups
// without bloating the exercise records that load on every screen.
//
// The photos are NOT precached (2.6 MB). The service worker caches each one the first
// time it is fetched, in PHOTO_CACHE, which survives app updates; warmPhotoCache() pulls
// them all once in the background so they work offline at the gym. If a photo file is
// ever replaced, bump PHOTO_CACHE here AND in sw.js.
export const PHOTO_CACHE = 'workout-photos-v1';

export const EXERCISE_PHOTOS = {
  'ex-cg-lat-pulldown': { src: 'Close-Grip_Front_Lat_Pulldown' },
  'ex-wg-lat-pulldown': { src: 'Wide-Grip_Lat_Pulldown' },
  'ex-mn-lat-pulldown': { src: 'V-Bar_Pulldown', similar: true },
  'ex-semi-pronated-db-curls': { src: 'Dumbbell_Bicep_Curl' },
  'ex-hammer-curls': { src: 'Hammer_Curls' },
  'ex-rear-delt-fly-machine': { src: 'Reverse_Machine_Flyes' },
  'ex-reverse-cable-flys': { src: 'Cable_Rear_Delt_Fly' },
  'ex-seated-cable-rows': { src: 'Seated_Cable_Rows' },
  'ex-seated-shoulder-press': { src: 'Leverage_Shoulder_Press' },
  'ex-db-bench': { src: 'Dumbbell_Bench_Press' },
  'ex-push-ups': { src: 'Pushups' },
  'ex-rope-tricep-pushdowns': { src: 'Triceps_Pushdown_-_Rope_Attachment' },
  'ex-cambered-bar-pushdowns': { src: 'Triceps_Pushdown', similar: true },
  'ex-overhead-tricep-extension': { src: 'Cable_Rope_Overhead_Triceps_Extension' },
  'ex-face-pulls': { src: 'Face_Pull' },
  'ex-pec-flys-machine': { src: 'Butterfly' },
  'ex-single-arm-lateral-raises': { src: 'Side_Lateral_Raise', similar: true },
  'ex-forearm-rope-rollups': { src: 'Wrist_Roller', similar: true },
  'ex-hip-thrusts': { src: 'Barbell_Hip_Thrust' },
  'ex-rdl': { src: 'Smith_Machine_Stiff-Legged_Deadlift', similar: true },
  'ex-rdl-db': { src: 'Stiff-Legged_Dumbbell_Deadlift' },
  'ex-hamstring-curls': { src: 'Seated_Leg_Curl', similar: true },
  'ex-single-leg-hamstring-curl': { src: 'Lying_Leg_Curls', similar: true },
  'ex-nordic-hamstring-curl': { src: 'Natural_Glute_Ham_Raise', similar: true },
  'ex-leg-extensions': { src: 'Leg_Extensions' },
  'ex-bulgarian-split-squat': { src: 'Split_Squat_with_Dumbbells' },
  'ex-split-squat': { src: 'Split_Squats' },
  'ex-leg-press': { src: 'Leg_Press' },
  'ex-sumo-goblet-squat': { src: 'Goblet_Squat' },
  'ex-hip-abduction-machine': { src: 'Thigh_Abductor' },
  'ex-hip-adduction-machine': { src: 'Thigh_Adductor' },
  'ex-back-extensions': { src: 'Hyperextensions_Back_Extensions' },
  'ex-calf-raises': { src: 'Standing_Calf_Raises', similar: true },
  'ex-weighted-step-ups': { src: 'Dumbbell_Step_Ups' },
  'ex-cable-crunch': { src: 'Cable_Crunch' },
  'ex-pallof-press': { src: 'Pallof_Press' },
  'ex-dead-bug': { src: 'Dead_Bug' },
  'ex-side-plank': { src: 'Side_Bridge' },
  'ex-ab-wheel-rollout': { src: 'Ab_Roller' },
  'ex-alternating-jackknives': { src: 'Jackknife_Sit-Up', similar: true },
  'ex-stationary-bikes': { src: 'Air_Bike', similar: true },
  'ex-kneeling-hip-flexor-stretch': { src: 'Kneeling_Hip_Flexor' },
  'ex-half-kneeling-cable-lift': { src: 'Standing_Cable_Lift', similar: true },
  'ex-half-kneeling-cable-row': { src: 'Kneeling_Single-Arm_High_Pulley_Row', similar: true },
  'ex-landmine-rotation': { src: 'Landmine_180s' },
  'ex-butterfly-pf-stretch': { src: 'Groin_and_Back_Stretch', similar: true },
  'ex-curtsy-lateral-lunge': { src: 'Crossover_Reverse_Lunge', similar: true },
};

export function libraryPhotos(exerciseId) {
  const p = EXERCISE_PHOTOS[exerciseId];
  if (!p) return null;
  return { urls: [`exercise-photos/${exerciseId}/0.jpg`, `exercise-photos/${exerciseId}/1.jpg`], similar: !!p.similar };
}

export const userPhotoKey = exerciseId => `refPhoto:${exerciseId}`;

// An image search for the exercise, for the ones with no photo (or a confusing one).
export function demoSearchUrl(name) {
  const q = String(name || '').replace(/_/g, ' ').trim() + ' exercise how to';
  return 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q);
}

// Fetch every library photo into PHOTO_CACHE once, quietly. Safe to call on every launch:
// already-cached photos are skipped, and any failure (offline, no Cache API) is ignored.
export async function warmPhotoCache() {
  try {
    if (typeof caches === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 0;
    const cache = await caches.open(PHOTO_CACHE);
    let added = 0;
    for (const id of Object.keys(EXERCISE_PHOTOS)) {
      for (const url of libraryPhotos(id).urls) {
        if (await cache.match(url)) continue;
        try { await cache.add(url); added++; } catch (e) { return added; } // offline mid-way: stop, retry next launch
      }
    }
    return added;
  } catch (e) { return 0; }
}

// Shrink a picked image file to a JPEG data URL (longest side <= max). Phone photos are
// several MB; a reference photo does not need to be.
export function downscalePhoto(file, max = 1000, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}
