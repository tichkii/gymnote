export const uid = () => crypto.randomUUID();

const library = {
  Chest: ['Bench press', 'Incline dumbbell press', 'Dumbbell press', 'Chest fly', 'Cable fly', 'Push-up', 'Chest dip'],
  Back: ['Barbell row', 'Lat pulldown', 'Seated cable row', 'Pull-up', 'Chin-up', 'Dumbbell row', 'Deadlift'],
  Legs: ['Back squat', 'Front squat', 'Leg press', 'Romanian deadlift', 'Leg curl', 'Leg extension', 'Bulgarian split squat', 'Walking lunge', 'Hip thrust', 'Calf raise'],
  Shoulders: ['Shoulder press', 'Dumbbell shoulder press', 'Lateral raise', 'Rear delt fly', 'Face pull'],
  Arms: ['Barbell curl', 'Dumbbell curl', 'Hammer curl', 'Cable curl', 'Triceps pushdown', 'Overhead triceps extension', 'Skull crusher'],
  Core: ['Crunch', 'Cable crunch', 'Hanging leg raise', 'Ab wheel rollout']
};

export const exercises = Object.entries(library).flatMap(([muscle, names]) =>
  names.map(name => ({id: name.toLowerCase().replaceAll(' ', '-'), name, muscle}))
);
export const muscleGroups = Object.freeze([...Object.keys(library), 'Other']);
const builtInExerciseIds = new Set(exercises.map(exercise => exercise.id));
export const SET_TYPES = Object.freeze(['normal', 'warmup', 'drop', 'failure']);
export const isWorkingSetType = type => type === 'normal' || type === 'failure';

export const isCustomExercise = exercise =>
  Boolean(exercise && typeof exercise.id === 'string' && exercise.id.length && !builtInExerciseIds.has(exercise.id));

function cleanExerciseRecord({id, name, muscle, note, rest}) {
  const out = {id, name, muscle};
  if (typeof note === 'string' && note.trim()) out.note = note.trim();
  if (Number.isInteger(rest) && rest >= 0 && rest <= 600) out.rest = rest;
  return out;
}

export function updateCustomExercise(state, id, changes) {
  const exercise = state.exercises.find(item => item.id === id);
  if (!exercise) throw Error('This exercise could not be found.');
  if (!isCustomExercise(exercise)) throw Error('Built-in exercises cannot be edited.');
  const name = typeof changes?.name === 'string' ? changes.name.trim() : '';
  if (!name) throw Error('Give the exercise a name.');
  if (name.length > 120) throw Error('Keep the exercise name to 120 characters or fewer.');
  if (state.exercises.some(other => other.id !== id && other.name.toLowerCase() === name.toLowerCase())) {
    throw Error('An exercise with that name already exists. Choose a different name.');
  }
  const muscle = changes?.muscle;
  const existingGroup = typeof exercise.muscle === 'string' && exercise.muscle.trim() && exercise.muscle.length <= 50 && muscle === exercise.muscle;
  if (!muscleGroups.includes(muscle) && !existingGroup) throw Error('Choose a valid muscle group.');
  // Keep the ID so routines, active sets and all historical records stay linked.
  return {
    ...state,
    exercises: state.exercises.map(other => other.id === id ? cleanExerciseRecord({...other, name, muscle}) : other)
  };
}

export function updateExercisePreferences(state, id, changes) {
  const exercise = state.exercises.find(item => item.id === id);
  if (!exercise) throw Error('This exercise could not be found.');
  const rawNote = changes?.note === undefined ? (exercise.note ?? '') : changes.note;
  if (typeof rawNote !== 'string') throw Error('Exercise note must be text.');
  const note = rawNote.trim();
  if (note.length > 500) throw Error('Keep the exercise note to 500 characters or fewer.');
  const rawRest = changes?.rest === undefined ? (exercise.rest ?? null) : changes.rest;
  if (rawRest !== null && (!Number.isInteger(rawRest) || rawRest < 0 || rawRest > 600)) {
    throw Error('Choose a rest duration between 0 and 600 seconds, or use the default.');
  }
  return {
    ...state,
    exercises: state.exercises.map(other => other.id === id ? cleanExerciseRecord({
      id: other.id,
      name: other.name,
      muscle: other.muscle,
      note,
      rest: rawRest
    }) : other)
  };
}

export const newSet = (weight = null, reps = null, type = 'normal') => ({id: uid(), weight, reps, type, done: false});

export function initialState() {
  return {
    version: 2,
    exercises: structuredClone(exercises),
    workouts: [],
    draft: null,
    bodyweight: [],
    routines: [
      {
        id: uid(),
        name: 'Upper body',
        items: ['bench-press', 'barbell-row', 'shoulder-press', 'lat-pulldown', 'triceps-pushdown'].map(exerciseId => ({
          exerciseId,
          group: null,
          sets: [
            {weight: null, reps: null, type: 'normal'},
            {weight: null, reps: null, type: 'normal'},
            {weight: null, reps: null, type: 'normal'}
          ]
        }))
      },
      {
        id: uid(),
        name: 'Lower body',
        items: ['back-squat', 'romanian-deadlift', 'leg-curl', 'calf-raise'].map(exerciseId => ({
          exerciseId,
          group: null,
          sets: Array.from({length: 3}, () => ({weight: null, reps: null, type: 'normal'}))
        }))
      },
      {
        id: uid(),
        name: 'Full body',
        items: ['back-squat', 'bench-press', 'lat-pulldown', 'lateral-raise'].map(exerciseId => ({
          exerciseId,
          group: null,
          sets: Array.from({length: 3}, () => ({weight: null, reps: null, type: 'normal'}))
        }))
      }
    ],
    settings: {
      unit: 'kg',
      rest: 90,
      restEnds: null,
      lastBackup: null,
      appearance: 'amoled',
      accent: 'red',
      font: 'space',
      radius: 'sharp',
      setupComplete: false,
      weightSuggestions: true,
      schedule: [],
      scheduleHistory: [],
      trackingSince: localDay()
    }
  };
}

export const localDay = (v = new Date()) => {
  const d = new Date(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function activityDays(state, count = 112, now = new Date()) {
  const dates = new Map();
  for (const w of state.workouts) {
    const k = localDay(w.started);
    const v = dates.get(k) || {count: 0, minutes: 0};
    v.count++;
    v.minutes += Math.max(0, (Date.parse(w.ended) - Date.parse(w.started)) / 60000);
    dates.set(k, v);
  }
  const today = localDay(now);
  return Array.from({length: count}, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 7) - now.getDay() + i, 12);
    const key = localDay(d);
    const v = dates.get(key) || {count: 0, minutes: 0};
    const plans = state.settings.scheduleHistory || [];
    const plan = plans.filter(p => p.from <= key).at(-1);
    const scheduled = plan ? plan.days : (plans.length ? [] : state.settings.schedule || []);
    return {
      date: key,
      count: v.count,
      minutes: Math.round(v.minutes),
      level: v.minutes < 30 ? 1 : v.minutes < 60 ? 2 : v.minutes < 90 ? 3 : 4,
      status: key > today ? 'future' : v.count ? 'trained' : key < today && key >= (state.settings.trackingSince || today) && scheduled.includes(d.getDay()) ? 'missed' : key === today && scheduled.includes(d.getDay()) ? 'planned' : 'rest'
    };
  });
}

export const toDisplay = (kg, unit) => kg == null ? '' : Math.round(kg * (unit === 'lb' ? 2.20462262185 : 1) * 100) / 100;
export const toKg = (value, unit) => Number(value) / (unit === 'lb' ? 2.20462262185 : 1);

// A single comma or dot is a decimal separator. Grouped thousands are not accepted.
export function parseWeightInput(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : NaN;
  if (typeof raw !== 'string') return NaN;
  const value = raw.trim();
  if (!value) return null;
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(value)) return NaN;
  const weight = Number(value.replace(',', '.'));
  return Number.isFinite(weight) ? weight : NaN;
}

export function formatElapsed(started, now = Date.now()) {
  const timestamp = value => typeof value === 'number' ? value : value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN;
  const elapsed = timestamp(now) - timestamp(started);
  const seconds = Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed / 1000)) : 0;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

export const validSet = s =>
  Number.isFinite(s.weight) && s.weight >= 0 && s.weight <= 10000 &&
  Number.isInteger(s.reps) && s.reps > 0 && s.reps <= 1000;

export const estimate1RM = set =>
  validSet(set) && set.reps <= 12 ? set.weight * (set.reps === 1 ? 1 : 1 + set.reps / 30) : null;

export const workingSets = w =>
  w.entries.flatMap(e => e.sets.filter(s => s.done && s.type !== 'warmup' && validSet(s)));

export const volume = w => workingSets(w).reduce((n, s) => n + s.weight * s.reps, 0);

export function bestFor(workouts, exerciseId) {
  const sets = workouts.flatMap(w =>
    w.entries
      .filter(e => e.exerciseId === exerciseId)
      .flatMap(e => e.sets.filter(s => s.done && isWorkingSetType(s.type) && validSet(s)).map(s => ({...s, date: w.ended})))
  );
  const e1rms = sets.map(estimate1RM).filter(v => v !== null);
  return {
    weight: sets.length ? Math.max(...sets.map(s => s.weight)) : null,
    reps: sets.length ? Math.max(...sets.map(s => s.reps)) : null,
    e1rm: e1rms.length ? Math.max(...e1rms) : null
  };
}

export function isSetPR(workouts, exerciseId, set) {
  if (!set || !set.done || !isWorkingSetType(set.type) || !validSet(set)) {
    return {weight: false, e1rm: false, any: false};
  }
  const prior = bestFor(workouts, exerciseId);
  const weightPR = prior.weight !== null && set.weight > prior.weight + 1e-8;
  const current1RM = estimate1RM(set);
  const e1rmPR = prior.e1rm !== null && current1RM !== null && current1RM > prior.e1rm + 1e-8;
  return {weight: weightPR, e1rm: e1rmPR, any: weightPR || e1rmPR};
}

export function muscleGroupStats(state, cutoff = 0) {
  const map = new Map();
  const byId = new Map(state.exercises.map(item => [item.id, item]));
  for (const w of state.workouts) {
    if (Date.parse(w.started) < cutoff) continue;
    for (const e of w.entries) {
      const muscle = byId.get(e.exerciseId)?.muscle || 'Other';
      const valid = e.sets.filter(s => s.done && s.type !== 'warmup' && validSet(s));
      if (!valid.length) continue;
      const cur = map.get(muscle) || {muscle, sets: 0, volume: 0};
      cur.sets += valid.length;
      cur.volume += valid.reduce((sum, s) => sum + s.weight * s.reps, 0);
      map.set(muscle, cur);
    }
  }
  const rows = [...map.values()];
  const totalSets = rows.reduce((n, r) => n + r.sets, 0) || 1;
  const totalVol = rows.reduce((n, r) => n + r.volume, 0) || 1;
  return rows.map(r => ({
    ...r,
    setsPct: Math.round((r.sets / totalSets) * 100),
    volumePct: Math.round((r.volume / totalVol) * 100)
  }));
}

export function muscleGroupSets(state, cutoff = 0) {
  return muscleGroupStats(state, cutoff)
    .map(({muscle, sets}) => ({muscle, sets}))
    .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle));
}

function weekStartMonday(value) {
  const d = new Date(value);
  const day = d.getDay();
  const diff = (day + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff, 12);
}

export function weeklySeries(state, weeks = 12, now = new Date()) {
  const currentMonday = weekStartMonday(now);
  const buckets = new Map();
  const list = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate() - i * 7, 12);
    const key = localDay(start);
    const entry = {start: key, sessions: 0, volume: 0, sets: 0, minutes: 0};
    buckets.set(key, entry);
    list.push(entry);
  }
  for (const w of state.workouts) {
    const key = localDay(weekStartMonday(w.started));
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.sessions++;
    bucket.volume += volume(w);
    bucket.sets += workingSets(w).length;
    bucket.minutes += Math.max(0, Math.round((Date.parse(w.ended) - Date.parse(w.started)) / 60000));
  }
  return list;
}

export function trainingStreaks(state, now = new Date()) {
  if (!state.workouts.length) return {currentWeeks: 0, bestWeeks: 0};
  const trainedWeeks = [...new Set(state.workouts.map(w => localDay(weekStartMonday(w.started))))].sort();
  const weekNum = key => Math.round(Date.parse(key + 'T12:00:00Z') / (7 * 864e5));
  const nums = trainedWeeks.map(weekNum);
  let bestWeeks = 1, run = 1;
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] === nums[i - 1] + 1) run++;
    else run = 1;
    if (run > bestWeeks) bestWeeks = run;
  }
  const thisWeek = weekNum(localDay(weekStartMonday(now)));
  const lastTrained = nums.at(-1);
  let currentWeeks = 0;
  if (lastTrained === thisWeek || lastTrained === thisWeek - 1) {
    currentWeeks = 1;
    for (let i = nums.length - 2; i >= 0; i--) {
      if (nums[i] === nums[i + 1] - 1) currentWeeks++;
      else break;
    }
  }
  return {currentWeeks, bestWeeks};
}

export function periodSummary(state, periodDays = 30, now = Date.now()) {
  const summarize = list => {
    const sessions = list.length;
    const totalVolume = list.reduce((n, w) => n + volume(w), 0);
    const totalSets = list.reduce((n, w) => n + workingSets(w).length, 0);
    const totalMinutes = list.reduce((n, w) => n + Math.max(0, Math.round((Date.parse(w.ended) - Date.parse(w.started)) / 60000)), 0);
    const avgMinutes = sessions ? Math.round(totalMinutes / sessions) : 0;
    return {sessions, volume: totalVolume, sets: totalSets, minutes: totalMinutes, avgMinutes};
  };
  const cutoff = periodDays ? now - periodDays * 864e5 : 0;
  const current = summarize(state.workouts.filter(w => Date.parse(w.started) >= cutoff));
  if (!periodDays) return {current, previous: null, deltas: null};
  const prevCutoff = cutoff - periodDays * 864e5;
  const previous = summarize(state.workouts.filter(w => {
    const t = Date.parse(w.started);
    return t >= prevCutoff && t < cutoff;
  }));
  const pct = (cur, prev) => prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
  return {
    current,
    previous,
    deltas: {
      volumePct: pct(current.volume, previous.volume),
      sessionsDiff: previous.sessions > 0 || current.sessions > 0 ? current.sessions - previous.sessions : null,
      setsPct: pct(current.sets, previous.sets)
    }
  };
}

export function allRecords(state) {
  const byId = new Map(state.exercises.map(item => [item.id, item]));
  const ids = [...new Set(state.workouts.flatMap(w => w.entries.map(e => e.exerciseId)))];
  return ids.map(id => {
    const ex = byId.get(id);
    const best = bestFor(state.workouts, id);
    const sessions = previousEntries(state.workouts, id);
    const totalWorkingSets = state.workouts.reduce((sum, w) =>
      sum + w.entries.filter(e => e.exerciseId === id).reduce((n, e) => n + e.sets.filter(s => s.done && s.type !== 'warmup' && validSet(s)).length, 0)
    , 0);
    return {
      exerciseId: id,
      name: ex?.name || 'Exercise',
      muscle: ex?.muscle || 'Other',
      weight: best.weight,
      e1rm: best.e1rm,
      reps: best.reps,
      totalWorkingSets,
      lastDate: sessions[0]?.started || null
    };
  }).filter(r => r.weight !== null).sort((a, b) => Date.parse(b.lastDate || 0) - Date.parse(a.lastDate || 0) || a.name.localeCompare(b.name));
}

export const previousEntries = (workouts, id) =>
  [...workouts].sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended)).filter(w => w.entries.some(e => e.exerciseId === id));

export function startWorkout(state, routine = null) {
  return {
    id: uid(),
    name: routine?.name || 'Today’s workout',
    started: new Date().toISOString(),
    ended: null,
    notes: '',
    rating: null,
    entries: (routine?.items || []).map(item => ({
      id: uid(),
      exerciseId: item.exerciseId,
      group: item.group || null,
      sets: item.sets.map(s => newSet(s.weight, s.reps, s.type))
    }))
  };
}

export function finishWorkout(draft, ended = new Date().toISOString()) {
  const w = structuredClone(draft);
  w.ended = ended;
  w.entries = w.entries
    .map(e => ({...e, sets: e.sets.filter(s => s.done && validSet(s))}))
    .filter(e => e.sets.length);
  if (!w.entries.length) throw Error('Complete at least one set before finishing.');
  for (const e of w.entries) {
    e.sets.forEach((s, i) => {
      if (s.type === 'drop' && (!i || e.sets[i - 1].type === 'warmup')) s.type = 'normal';
    });
  }
  normalizeGroups(w.entries);
  return w;
}

export function workoutEditorFor(workout) {
  return structuredClone(workout);
}

export function workoutFromEditor(editor) {
  const name = typeof editor?.name === 'string' ? editor.name.trim() : '';
  if (!name) throw Error('Give this workout a name.');
  if (name.length > 120) throw Error('Keep the workout name to 120 characters or fewer.');
  const startedMs = Date.parse(editor?.started);
  const endedMs = Date.parse(editor?.ended);
  if (!Number.isFinite(startedMs) || !Number.isFinite(endedMs)) throw Error('Enter valid start and end times.');
  if (endedMs < startedMs) throw Error('End time cannot be earlier than start time.');
  const copy = structuredClone(editor);
  copy.name = name;
  copy.started = new Date(startedMs).toISOString();
  copy.ended = new Date(endedMs).toISOString();
  copy.notes = typeof copy.notes === 'string' ? copy.notes : '';
  copy.entries = (copy.entries || []).map(e => {
    const sets = (e.sets || []).map(s => {
      if (!validSet(s)) throw Error('Every saved set needs a weight (0 or more) and whole reps.');
      return {...s, done: true};
    });
    if (!sets.length) return null;
    sets.forEach((s, i) => {
      if (s.type === 'drop' && (!i || sets[i - 1].type === 'warmup')) s.type = 'normal';
    });
    return {...e, sets};
  }).filter(Boolean);
  if (!copy.entries.length) throw Error('Keep at least one exercise with a valid set.');
  normalizeGroups(copy.entries);
  return copy;
}

export function swapExerciseInEntries(entries, entryId, newExerciseId, previousSets = null) {
  const index = entries.findIndex(e => e.id === entryId);
  if (index < 0) throw Error('This exercise entry could not be found.');
  const current = entries[index];
  const sets = previousSets?.length
    ? previousSets.map(s => newSet(s.weight, s.reps, s.type))
    : Array.from({length: Math.max(1, current.sets.length)}, () => newSet(null, null));
  const next = entries.slice();
  next[index] = {...current, exerciseId: newExerciseId, sets};
  return next;
}

export function upsertBodyweight(state, {date, weight}) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T12:00:00Z'))) {
    throw Error('Choose a valid date.');
  }
  if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
    throw Error('Enter a valid bodyweight above 0.');
  }
  const existing = (state.bodyweight || []).find(item => item.date === date);
  const nextList = existing
    ? state.bodyweight.map(item => item.date === date ? {...item, weight} : item)
    : [...(state.bodyweight || []), {id: uid(), date, weight}];
  nextList.sort((a, b) => a.date.localeCompare(b.date));
  return {...state, bodyweight: nextList};
}

export function removeBodyweight(state, id) {
  return {...state, bodyweight: (state.bodyweight || []).filter(item => item.id !== id)};
}

export function normalizeGroups(entries) {
  for (const e of entries) {
    if (e.group && entries.filter(x => x.group === e.group).length < 2) e.group = null;
  }
}

export function validateBackup(data) {
  const fail = () => { throw Error('This is not a valid Gymnote backup. Your current data has not changed.'); };
  const string = (v, max = 200) => typeof v === 'string' && v.length <= max;
  const id = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
  const unique = a => a.length === new Set(a.map(x => x.id)).size;
  const date = v => typeof v === 'string' && Number.isFinite(Date.parse(v));

  if (!data || ![1, 2].includes(data.version) || !Array.isArray(data.exercises) || !Array.isArray(data.workouts) || !Array.isArray(data.routines) ||
      data.exercises.length > 2000 || data.workouts.length > 20000 || data.routines.length > 500) fail();
  if (!unique(data.exercises) || !unique(data.workouts) || !unique(data.routines)) fail();

  const normalizedExercises = data.exercises.map(e => {
    if (!e || !id(e.id) || !string(e.name, 120) || !e.name.trim() || !string(e.muscle, 50)) fail();
    if (e.note !== undefined && !string(e.note, 500)) fail();
    if (e.rest !== undefined && e.rest !== null && (!Number.isInteger(e.rest) || e.rest < 0 || e.rest > 600)) fail();
    return cleanExerciseRecord(e);
  });

  const ex = new Set(normalizedExercises.map(e => e.id));
  const set = (s, completed = false) => {
    if (!s || !id(s.id) || !SET_TYPES.includes(s.type) || typeof s.done !== 'boolean' ||
        (s.weight !== null && (!Number.isFinite(s.weight) || s.weight < 0 || s.weight > 10000)) ||
        (s.reps !== null && (!Number.isInteger(s.reps) || s.reps < 1 || s.reps > 1000)) ||
        ((s.done || completed) && !validSet(s)) || (completed && !s.done)) fail();
    return {id: s.id, weight: s.weight, reps: s.reps, type: s.type, done: s.done};
  };

  const workout = (w, completed) => {
    if (!w || !id(w.id) || !string(w.name, 120) || !date(w.started) ||
        (completed && (!date(w.ended) || Date.parse(w.ended) < Date.parse(w.started))) ||
        (!completed && w.ended !== null) || !string(w.notes, 10000) ||
        !Array.isArray(w.entries) || w.entries.length > 150 || !unique(w.entries)) fail();
    const entries = w.entries.map(e => {
      if (!e || !id(e.id) || !ex.has(e.exerciseId) || (e.group !== null && !id(e.group)) ||
          !Array.isArray(e.sets) || e.sets.length > 200 || !unique(e.sets)) fail();
      const sets = e.sets.map(s => set(s, completed));
      for (let i = 0; i < sets.length; i++) {
        if (sets[i].type === 'drop' && (i === 0 || sets[i - 1].type === 'warmup')) fail();
      }
      return {id: e.id, exerciseId: e.exerciseId, group: e.group, sets};
    });
    normalizeGroups(entries);
    const rating = w.rating ?? null;
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) fail();
    return {rating, id: w.id, name: w.name, started: w.started, ended: completed ? w.ended : null, notes: w.notes, entries};
  };

  const settings = data.settings;
  if (!settings || !['kg', 'lb'].includes(settings.unit) || !Number.isInteger(settings.rest) ||
      settings.rest < 0 || settings.rest > 600 ||
      (settings.restEnds !== null && !Number.isFinite(settings.restEnds)) ||
      (settings.lastBackup !== null && !date(settings.lastBackup))) fail();

  const rawBodyweight = data.bodyweight ?? [];
  if (!Array.isArray(rawBodyweight) || rawBodyweight.length > 10000 || !unique(rawBodyweight)) fail();
  const bodyweight = rawBodyweight.map(entry => {
    if (!entry || !id(entry.id) || typeof entry.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        !date(entry.date + 'T12:00:00Z') || !Number.isFinite(entry.weight) || entry.weight <= 0 || entry.weight > 1000) fail();
    return {id: entry.id, date: entry.date, weight: entry.weight};
  }).sort((a, b) => a.date.localeCompare(b.date));

  const result = {
    version: 2,
    exercises: normalizedExercises,
    workouts: data.workouts.map(w => workout(w, true)),
    draft: data.draft === null ? null : workout(data.draft, false),
    bodyweight,
    routines: data.routines.map(r => {
      if (!r || !id(r.id) || !string(r.name, 120) || !Array.isArray(r.items) || r.items.length > 150) fail();
      const items = r.items.map(e => {
        if (!ex.has(e.exerciseId) || (e.group !== null && !id(e.group)) || !Array.isArray(e.sets) || e.sets.length > 200) fail();
        const sets = e.sets.map(s => {
          const clean = set({...s, id: 'template', done: false});
          return {weight: clean.weight, reps: clean.reps, type: clean.type};
        });
        for (let i = 0; i < sets.length; i++) {
          if (sets[i].type === 'drop' && (i === 0 || sets[i - 1].type === 'warmup')) fail();
        }
        return {exerciseId: e.exerciseId, group: e.group, sets};
      });
      normalizeGroups(items);
      return {id: r.id, name: r.name, items};
    }),
    settings: {unit: settings.unit, rest: settings.rest, restEnds: settings.restEnds, lastBackup: settings.lastBackup}
  };

  const schedule = settings.schedule ?? [];
  if (!Array.isArray(schedule) || schedule.length > 7 || new Set(schedule).size !== schedule.length ||
      schedule.some(x => !Number.isInteger(x) || x < 0 || x > 6)) fail();
  if (settings.trackingSince !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(settings.trackingSince) || !date(settings.trackingSince))) fail();
  result.settings.schedule = schedule;
  result.settings.trackingSince = settings.trackingSince || localDay();

  const history = settings.scheduleHistory ?? [];
  if (!Array.isArray(history) || history.length > 10000) fail();
  result.settings.scheduleHistory = history.map(h => {
    if (!h || !/^\d{4}-\d{2}-\d{2}$/.test(h.from) || !date(h.from) || !Array.isArray(h.days) ||
        h.days.length > 7 || new Set(h.days).size !== h.days.length ||
        h.days.some(x => !Number.isInteger(x) || x < 0 || x > 6)) fail();
    return {from: h.from, days: [...h.days]};
  }).sort((a, b) => a.from.localeCompare(b.from));

  const appearanceValue = settings.appearance ?? 'amoled';
  if (!['amoled', 'dark', 'light'].includes(appearanceValue)) fail();
  result.settings.appearance = appearanceValue;

  const accentPresets = ['red', 'mono', 'orange', 'lime', 'blue', 'teal', 'rose', 'amber'];
  const accentValue = settings.accent ?? 'red';
  const validHex = typeof accentValue === 'string' && /^#[0-9a-f]{6}$/i.test(accentValue);
  if (!accentPresets.includes(accentValue) && !validHex) fail();
  result.settings.accent = validHex ? accentValue.toLowerCase() : accentValue;

  const fontValue = settings.font ?? 'space';
  if (!['space', 'manrope', 'mono'].includes(fontValue)) fail();
  result.settings.font = fontValue;

  const radiusValue = settings.radius ?? 'sharp';
  if (!['sharp', 'standard', 'rounded'].includes(radiusValue)) fail();
  result.settings.radius = radiusValue;

  const setup = settings.setupComplete ?? true;
  if (typeof setup !== 'boolean') fail();
  result.settings.setupComplete = setup;

  const suggestions = settings.weightSuggestions ?? true;
  if (typeof suggestions !== 'boolean') fail();
  result.settings.weightSuggestions = suggestions;

  if (!result.settings.scheduleHistory.length && schedule.length) {
    result.settings.scheduleHistory = [{from: result.settings.trackingSince, days: [...schedule]}];
  }
  if (result.draft && result.workouts.some(w => w.id === result.draft.id)) fail();
  return result;
}

const csvCell = x => '"' + String(x ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
const formatCsv = rows => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

export function csvExport(state, {cutoff = 0, workoutId = null} = {}) {
  const rows = [['workout_id', 'workout', 'started', 'ended', 'exercise', 'muscle', 'superset_group', 'set', 'type', 'weight', 'unit', 'reps', 'notes', 'rating']];
  for (const w of state.workouts) {
    if (workoutId && w.id !== workoutId) continue;
    if (cutoff && Date.parse(w.started) < cutoff) continue;
    for (const e of w.entries) {
      const ex = state.exercises.find(x => x.id === e.exerciseId);
      e.sets.filter(s => s.done).forEach((s, i) =>
        rows.push([w.id, w.name, w.started, w.ended, ex?.name, ex?.muscle, e.group, i + 1, s.type, toDisplay(s.weight, state.settings.unit), state.settings.unit, s.reps, w.notes, w.rating])
      );
    }
  }
  return formatCsv(rows);
}

export function recordsCsvExport(state) {
  const unit = state.settings.unit;
  const rows = [['exercise', 'muscle', 'heaviest_weight', 'estimated_1rm', 'unit', 'most_reps', 'total_working_sets', 'last_trained']];
  for (const r of allRecords(state)) {
    rows.push([
      r.name,
      r.muscle,
      toDisplay(r.weight, unit),
      r.e1rm === null ? '' : toDisplay(r.e1rm, unit),
      unit,
      r.reps ?? '',
      r.totalWorkingSets,
      r.lastDate ? localDay(r.lastDate) : ''
    ]);
  }
  return formatCsv(rows);
}

export function bodyweightCsvExport(state) {
  const unit = state.settings.unit;
  const rows = [['date', 'weight', 'unit']];
  for (const entry of [...(state.bodyweight || [])].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([entry.date, toDisplay(entry.weight, unit), unit]);
  }
  return formatCsv(rows);
}

// Editors own temporary IDs and never share set objects with active or finished workouts.
export function routineEditorFor(routine) {
  return {
    id: routine?.id || uid(),
    name: routine?.name || '',
    entries: (routine?.items || []).map(item => ({
      id: uid(),
      exerciseId: item.exerciseId,
      group: item.group || null,
      sets: item.sets.map(s => newSet(s.weight, s.reps, s.type))
    }))
  };
}

export function routineFromEditor(editor) {
  const name = editor.name.trim();
  if (!name) throw Error('Give your routine a name.');
  if (!editor.entries.length) throw Error('Add at least one exercise.');
  const entries = structuredClone(editor.entries);
  normalizeGroups(entries);
  return {
    id: editor.id,
    name,
    items: entries.map(e => {
      if (!e.sets.length) throw Error('Each exercise needs at least one set.');
      return {exerciseId: e.exerciseId, group: e.group, sets: e.sets.map(s => ({weight: s.weight, reps: s.reps, type: s.type}))};
    })
  };
}
