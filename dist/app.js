import {
  uid, initialState, newSet, toDisplay, toKg, validSet, workingSets, volume, bestFor, isWorkingSetType,
  previousEntries, startWorkout, finishWorkout, normalizeGroups, validateBackup, csvExport,
  recordsCsvExport, bodyweightCsvExport, allRecords, localDay,
  activityDays, routineEditorFor, routineFromEditor, workoutEditorFor, workoutFromEditor,
  swapExerciseInEntries, parseWeightInput, formatElapsed, isCustomExercise, updateCustomExercise,
  updateExercisePreferences, upsertBodyweight, removeBodyweight, muscleGroups
} from './core.mjs';
import {createViews, esc, num, date, longdate, duration} from './views.mjs';
import {applyAppearance, setupView, ratingControls, ratingBadge} from './preferences.mjs';
import {routineEditorView, workoutEditorView, toLocalDateTimeInput, exerciseResults} from './routines.mjs';
import {createSharing} from './sharing.mjs';
import {mergeRoutineBundle} from './routine-sharing.mjs';
import {prepareOffline} from './offline.mjs';
import {createUpdates} from './updates.mjs';
import {suggestWeight, applyWeightSuggestion} from './progression.mjs';
import {icon} from './icons.mjs';

const $ = s => document.querySelector(s);
const routineInvalid = new Map(), workoutInvalid = new Map(), draftInvalid = new Map();
let savingExercise = false, customExerciseQuery = '';
let routineEditor = null, routineSnapshot = '';
let workoutEditor = null, workoutSnapshot = '';
let setupDraft = null, pickerMuscle = 'All', pickerQuery = '', swapEntryId = null;
let routineFilter = 'All', historyFilter = 'All', chartMetric = 'weight', chartLimit = 10, weeklyWindow = 12, weeklyMetric = 'volume', muscleMetric = 'sets', showAllRecords = false;

const editableWorkout = () => workoutEditor || routineEditor || state.draft;
const activeInvalidMap = () => workoutEditor ? workoutInvalid : routineEditor ? routineInvalid : draftInvalid;
const persistEdits = () => (routineEditor || workoutEditor) ? Promise.resolve(true) : persist();
const hasUnsavedRoutine = () => Boolean(routineEditor && (routineInvalid.size || JSON.stringify(routineEditor) !== routineSnapshot));
const hasUnsavedWorkout = () => Boolean(workoutEditor && (workoutInvalid.size || JSON.stringify(workoutEditor) !== workoutSnapshot));

function navigate(to) {
  const go = () => {
    routineEditor = null;
    workoutEditor = null;
    swapEntryId = null;
    view = to;
    close();
    render();
    window.scrollTo(0, 0);
  };
  if (hasUnsavedRoutine()) {
    confirmAction('Discard routine changes?', 'Your saved routine will stay as it was.', 'Discard changes', go);
  } else if (hasUnsavedWorkout()) {
    confirmAction('Discard workout edits?', 'Your saved workout in history will stay as it was.', 'Discard edits', go);
  } else {
    go();
  }
}

function editRoutine(routine) {
  routineInvalid.clear();
  workoutEditor = null;
  swapEntryId = null;
  routineEditor = routineEditorFor(routine);
  routineSnapshot = JSON.stringify(routineEditor);
  close();
  render();
  window.scrollTo(0, 0);
}

function editSavedWorkout(id) {
  const target = state.workouts.find(w => w.id === id);
  if (!target) return;
  workoutInvalid.clear();
  routineEditor = null;
  swapEntryId = null;
  workoutEditor = workoutEditorFor(target);
  workoutSnapshot = JSON.stringify(workoutEditor);
  close();
  render();
  window.scrollTo(0, 0);
}

async function saveRoutine() {
  for (const input of document.querySelectorAll('[aria-label="Routine editor"] input')) {
    if (!input.reportValidity()) return;
  }
  try {
    const routine = routineFromEditor(routineEditor);
    const candidate = structuredClone(state);
    const index = candidate.routines.findIndex(r => r.id === routine.id);
    if (index < 0) candidate.routines.push(routine);
    else candidate.routines[index] = routine;
    const clean = validateBackup(candidate);
    const before = state;
    state = clean;
    if (await persist()) {
      routineEditor = null;
      routineFilter = 'All';
      view = 'workout';
      render();
      toast('Routine saved');
      window.scrollTo(0, 0);
    } else {
      state = before;
    }
  } catch (e) {
    toast(e.message);
  }
}

async function saveWorkoutEdit() {
  for (const input of document.querySelectorAll('[aria-label="Workout editor"] input')) {
    if (!input.reportValidity()) return;
  }
  try {
    const updated = workoutFromEditor(workoutEditor);
    const candidate = structuredClone(state);
    const index = candidate.workouts.findIndex(w => w.id === updated.id);
    if (index < 0) throw Error('This workout could not be found.');
    candidate.workouts[index] = updated;
    const clean = validateBackup(candidate);
    const before = state;
    state = clean;
    if (await persist()) {
      workoutEditor = null;
      view = 'history';
      render();
      toast('Workout updated');
      window.scrollTo(0, 0);
    } else {
      state = before;
    }
  } catch (e) {
    toast(e.message);
  }
}

function updatePreference(key, value, {rerender = true, save = true} = {}) {
  const p = state.settings.setupComplete ? state.settings : (setupDraft ||= structuredClone(state.settings));
  p[key] = key === 'rest' ? Number(value) : value;
  applyAppearance(p);
  if (save && state.settings.setupComplete) persist();
  if (rerender) render();
}

function finishDialog() {
  const done = state.draft.entries.flatMap(e => e.sets).filter(s => s.done).length;
  if (!done) {
    toast('Complete at least one set first.');
    return;
  }
  openModal(
    'Finish workout',
    `<p class="help">${done} completed ${done === 1 ? 'set' : 'sets'} will be saved. Unchecked sets will be left out.</p>${ratingControls(state.draft.rating, 'draft')}<button class="primary wide" data-action="finish-confirmed">Finish and save</button>`
  );
}

let revision = 0;
let state, db, view = 'workout', period = 30, selectedExercise = '', saveQueue = Promise.resolve();
let saveError = '', foreignChange = false, finishing = false, offlineReady = false;
const sourceId = uid();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('setline') : null;
const ex = id => state.exercises.find(e => e.id === id);
const weight = n => num(toDisplay(n, state.settings.unit));

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $('#toast').classList.remove('show'), 3500);
}

function openModal(title, html) {
  const d = $('#modal');
  d.innerHTML = `<button class="close icon-btn" data-action="close" aria-label="Close dialog">${icon('x')}</button><h2>${esc(title)}</h2>${html}`;
  if (!d.open) d.showModal();
}

const close = () => {
  if (!savingExercise) {
    swapEntryId = null;
    $('#modal').close();
  }
};

function confirmAction(title, message, yes, callback) {
  openModal(title, `<p class="help">${esc(message)}</p><div class="modal-actions"><button class="secondary" data-action="close">Cancel</button><button class="primary" id="confirm">${esc(yes)}</button></div>`);
  $('#confirm').onclick = async () => {
    close();
    await callback();
  };
}

async function initialize() {
  try {
    // Keep IndexedDB name 'setline' so existing users retain their local training logs after rebranding to Gymnote.
    db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('setline', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('data');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const stored = await new Promise((resolve, reject) => {
      const t = db.transaction('data');
      const store = t.objectStore('data');
      const r = store.get('state');
      const v = store.get('revision');
      t.oncomplete = () => { revision = v.result || 0; resolve(r.result); };
      t.onerror = () => reject(t.error);
    });
    state = stored ? validateBackup(stored) : initialState();
    state.settings.schedule ??= [];
    state.settings.scheduleHistory ??= [];
    state.settings.trackingSince ??= localDay();
    render();
    if (!stored) await persist();
  } catch (e) {
    $('#app').innerHTML = '<main><h1>Storage is unavailable</h1><p class="muted">Gymnote could not open your saved data. Try a normal browser tab with private browsing off, then reload. Existing data has not been overwritten.</p></main>';
    console.error(e);
    return;
  }
  void prepareOfflineAccess();
  updates.start();
  registerTools();
}

function persist() {
  const snapshot = structuredClone(state);
  saveQueue = saveQueue.then(() => new Promise(resolve => {
    if (foreignChange) {
      saveError = 'Gymnote changed in another tab. Export a backup here, then reload before continuing.';
      showSaveError();
      resolve(false);
      return;
    }
    try {
      const t = db.transaction('data', 'readwrite');
      const store = t.objectStore('data');
      const r = store.get('revision');
      let next = revision;
      r.onsuccess = () => {
        const current = r.result || 0;
        if (current !== revision) { foreignChange = true; t.abort(); return; }
        next = current + 1;
        store.put(snapshot, 'state');
        store.put(next, 'revision');
      };
      t.oncomplete = () => {
        revision = next;
        saveError = '';
        showSaveError();
        channel?.postMessage({sourceId});
        resolve(true);
      };
      t.onerror = t.onabort = () => {
        saveError = foreignChange
          ? 'Gymnote changed in another tab. Export a backup here, then reload before continuing.'
          : 'Could not save on this device. Keep this page open and export a backup in Settings.';
        showSaveError();
        resolve(false);
      };
    } catch {
      saveError = 'Could not save on this device. Export a backup in Settings.';
      showSaveError();
      resolve(false);
    }
  }));
  return saveQueue;
}

function showSaveError() {
  let b = $('#save-error');
  if (saveError) {
    if (!b) { b = document.createElement('div'); b.id = 'save-error'; b.className = 'error-banner'; $('#app').prepend(b); }
    b.textContent = saveError;
  } else {
    b?.remove();
  }
}

channel?.addEventListener('message', e => {
  if (e.data.sourceId !== sourceId) {
    foreignChange = true;
    saveError = 'Gymnote changed in another tab. Export a backup here, then reload before continuing.';
    showSaveError();
  }
});

function render() {
  if (!state) return;
  $('#app').dataset.ready = 'true';
  const setup = !state.settings.setupComplete;
  if (setup) setupDraft ||= structuredClone(state.settings);
  applyAppearance(setup ? setupDraft : state.settings);
  const views = createViews(state, {period, selectedExercise, offlineReady, routineFilter, historyFilter, chartMetric, chartLimit, weeklyWindow, weeklyMetric, muscleMetric, showAllRecords});
  const status = setup
    ? 'First-time setup'
    : workoutEditor
      ? 'Editing history'
      : routineEditor
        ? 'Routine editor'
        : state.draft
          ? '<span class="status-dot" aria-hidden="true"></span>In progress'
          : 'Training log';
  const content = setup
    ? setupView(setupDraft)
    : workoutEditor
      ? workoutEditorView(workoutEditor, state)
      : routineEditor
        ? routineEditorView(routineEditor, state)
        : views[view]();

  $('#app').innerHTML = `<header class="topbar"><a class="brand" href="#workout"><span class="mark">${icon('brandMark', 20)}</span> Gymnote</a><span class="topbar-status">${status}</span></header><main>${content}</main>`;
  updateNavigation(setup);
  showSaveError();
  updateConnectionNotice();
  updateNotice();
  const invalidMap = activeInvalidMap();
  for (const input of document.querySelectorAll('[data-set]')) {
    const issue = invalidMap.get(input.dataset.set);
    if (issue) {
      input.value = issue.value;
      input.setCustomValidity(issue.message);
    }
  }
  tick();
}

// Keep the bottom bar mounted while page content changes, including short pages.
function updateNavigation(setup) {
  const nav = $('#app-nav');
  nav.hidden = setup;
  if (!nav.children.length) {
    nav.innerHTML = [['workout', 'Workout'], ['history', 'History'], ['progress', 'Progress'], ['settings', 'Settings']]
      .map(([id, label]) => `<button data-nav="${id}">${icon(id, 18)}<span>${label}</span></button>`).join('');
  }
  for (const button of nav.children) {
    const active = button.dataset.nav === view && !routineEditor && !workoutEditor;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function exercisePicker(reset = true, swapId = null) {
  swapEntryId = swapId;
  if (reset) { pickerMuscle = 'All'; pickerQuery = ''; }
  const title = swapEntryId ? 'Swap exercise' : routineEditor ? 'Add exercises' : 'Add exercise';
  openModal(
    title,
    `<input class="search" id="exercise-search" type="search" placeholder="Search exercises" value="${esc(pickerQuery)}" aria-label="Search exercises"><div id="exercise-results"></div><button class="secondary wide" data-action="custom-exercise">${icon('plus')} Create custom exercise</button>${routineEditor && !swapEntryId ? '<button class="primary wide" data-action="close">Done</button>' : ''}`
  );
  filterExercises(pickerQuery);
  $('#exercise-search').oninput = e => filterExercises(e.target.value);
}

function filterExercises(query) {
  pickerQuery = query;
  $('#exercise-results').innerHTML = exerciseResults(state, query, pickerMuscle, routineEditor, Boolean(swapEntryId));
}

function entryOptions(id) {
  const entry = editableWorkout()?.entries.find(e => e.id === id);
  if (!entry) return;
  const exercise = ex(entry.exerciseId);
  openModal(
    exercise.name,
    `<button class="choice" data-exercise-prefs="${exercise.id}" data-return-entry="${entry.id}">Exercise note & rest<small>${exercise.note ? esc(exercise.note.slice(0, 60)) : 'Pin equipment cues or custom rest timer'}</small></button>
     <button class="choice" data-swap-entry="${entry.id}">Swap exercise<small>Replace in place, keeping position and superset</small></button>
     ${isCustomExercise(exercise) ? `<button class="choice" data-edit-exercise="${exercise.id}" data-return-entry="${entry.id}">Edit exercise<small>Change its name or muscle group</small></button>` : ''}
     <button class="choice" data-move="${entry.id}" data-direction="-1">Move up</button>
     <button class="choice" data-move="${entry.id}" data-direction="1">Move down</button>
     <button class="choice" data-pair="${entry.id}">Set up superset</button>
     <button class="choice danger" data-remove-entry="${entry.id}">Remove exercise</button>`
  );
}

function exercisePrefsModal(exerciseId, returnEntryId) {
  const exercise = ex(exerciseId);
  if (!exercise) return;
  const restVal = exercise.rest ?? '';
  openModal(
    exercise.name,
    `<p class="help">Sticky cues and custom rest apply to this exercise across future workouts.</p>
    <form id="exercise-prefs-form">
      <label for="exercise-sticky-note">Sticky exercise note<textarea id="exercise-sticky-note" name="note" rows="3" maxlength="500" placeholder="e.g. Seat pin 4, narrow grip, pause at bottom">${esc(exercise.note || '')}</textarea></label>
      <label for="exercise-custom-rest">Custom rest timer<select id="exercise-custom-rest" name="rest">
        <option value="" ${restVal === '' ? 'selected' : ''}>Use default (${state.settings.rest ? state.settings.rest + 's' : 'Off'})</option>
        ${[[0, 'Off'], [30, '30 seconds'], [60, '1 minute'], [90, '1 min 30 sec'], [120, '2 minutes'], [150, '2 min 30 sec'], [180, '3 minutes'], [240, '4 minutes'], [300, '5 minutes']].map(([n, label]) =>
          `<option value="${n}" ${restVal === n ? 'selected' : ''}>${label}</option>`
        ).join('')}
      </select></label>
      <div class="modal-actions">
        <button type="button" class="secondary" id="cancel-exercise-prefs">Cancel</button>
        <button type="submit" class="primary">Save</button>
      </div>
    </form>`
  );
  $('#cancel-exercise-prefs').onclick = () => returnEntryId ? entryOptions(returnEntryId) : close();
  $('#exercise-prefs-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const rawRest = form.elements.rest.value;
    const rest = rawRest === '' ? null : Number(rawRest);
    const before = state;
    try {
      state = updateExercisePreferences(state, exerciseId, {note: form.elements.note.value, rest});
      if (await persist()) {
        close();
        render();
        toast('Exercise preferences saved');
      } else {
        state = before;
        toast('Could not save preferences.');
      }
    } catch (e) {
      state = before;
      toast(e.message);
    }
  };
}

function customExerciseManager() {
  openModal('Custom exercises', `<p class="help">Edit exercises you added. Built-in exercises stay fixed.</p><input class="search" id="custom-exercise-search" type="search" aria-label="Search custom exercises" placeholder="Find a custom exercise" value="${esc(customExerciseQuery)}"><div id="custom-exercise-list"></div>`);
  const search = $('#custom-exercise-search'), list = $('#custom-exercise-list');
  const show = () => {
    const custom = state.exercises.filter(isCustomExercise);
    const query = customExerciseQuery.trim().toLowerCase();
    const matches = custom.filter(e => (e.name + ' ' + e.muscle).toLowerCase().includes(query));
    list.innerHTML = matches.map(e => `<button class="choice custom-exercise-choice" data-edit-exercise="${e.id}" aria-label="Edit ${esc(e.name)}"><span><strong>${esc(e.name)}</strong><small>${esc(e.muscle || 'Other')}</small></span><span class="edit-label">Edit</span></button>`).join('') ||
      `<p class="empty">${custom.length ? 'No matching exercises. Try another search.' : 'Create a custom exercise when adding movements to a workout or routine. You can edit it here later.'}</p>`;
  };
  search.oninput = () => { customExerciseQuery = search.value; show(); };
  show();
}

function editCustomExercise(id, from = 'manager', entryId) {
  const exercise = ex(id);
  if (!isCustomExercise(exercise)) { toast('Built-in exercises cannot be edited.'); return; }
  const back = () => {
    if (from === 'picker') exercisePicker(false);
    else if (from === 'entry') entryOptions(entryId);
    else customExerciseManager();
  };
  const groups = muscleGroups.includes(exercise.muscle) ? muscleGroups : [exercise.muscle, ...muscleGroups];
  openModal('Edit exercise', `<p class="help">Updates this exercise in your routines and history. Your sets and personal records stay linked.</p><form id="exercise-edit-form"><label for="edit-exercise-name">Name</label><input id="edit-exercise-name" name="name" maxlength="120" value="${esc(exercise.name)}" required><label for="edit-exercise-muscle">Muscle group</label><select id="edit-exercise-muscle" name="muscle">${groups.map(group => `<option ${group === exercise.muscle ? 'selected' : ''}>${esc(group)}</option>`).join('')}</select><p id="exercise-edit-error" class="help" role="alert"></p><div class="modal-actions"><button type="button" class="secondary" id="cancel-exercise-edit">Cancel</button><button type="submit" class="primary">Save changes</button></div></form>`);
  const form = $('#exercise-edit-form'), error = $('#exercise-edit-error');
  $('#cancel-exercise-edit').onclick = back;
  form.onsubmit = async event => {
    event.preventDefault();
    if (savingExercise) return;
    let before;
    try {
      const candidate = updateCustomExercise(state, id, {name: form.elements.name.value, muscle: form.elements.muscle.value});
      before = state; state = candidate; savingExercise = true; error.textContent = '';
      for (const control of $('#modal').querySelectorAll('button,input,select')) control.disabled = true;
      if (!await persist()) { state = before; error.textContent = 'Could not save this change. Your exercise has not been changed.'; return; }
      routineFilter = 'All'; historyFilter = 'All';
      const saved = ex(id);
      if (from === 'picker') { pickerQuery = saved.name; pickerMuscle = saved.muscle || 'All'; }
      else if (from === 'manager') customExerciseQuery = saved.name;
      render(); back(); toast('Exercise updated');
    } catch (e) {
      if (before) state = before;
      error.textContent = e.message || 'Could not update this exercise.';
    } finally {
      savingExercise = false;
      if (form.isConnected) for (const control of $('#modal').querySelectorAll('button,input,select')) control.disabled = false;
      tick();
    }
  };
}

function addOrSwapExercise(id) {
  const target = editableWorkout();
  if (!target || !ex(id)) throw Error('Start a workout or routine and choose a valid exercise.');
  if (swapEntryId) {
    const prev = !routineEditor && !workoutEditor && previousEntries(state.workouts, id)[0]?.entries.find(e => e.exerciseId === id);
    const invalidMap = activeInvalidMap();
    for (const key of [...invalidMap.keys()]) {
      if (key.startsWith(swapEntryId + '/')) invalidMap.delete(key);
    }
    target.entries = swapExerciseInEntries(target.entries, swapEntryId, id, prev?.sets || null);
    if (workoutEditor) {
      const swapped = target.entries.find(e => e.id === swapEntryId);
      if (swapped) swapped.sets = swapped.sets.map(s => ({...s, weight: s.weight ?? 0, reps: s.reps ?? 8, done: true}));
    }
    swapEntryId = null;
    persistEdits();
    close();
    render();
    toast('Swapped to ' + ex(id).name);
    return;
  }
  const prev = !routineEditor && !workoutEditor && previousEntries(state.workouts, id)[0]?.entries.find(e => e.exerciseId === id);
  const defaultSets = prev
    ? prev.sets.map(s => newSet(s.weight, s.reps, s.type))
    : workoutEditor
      ? [{...newSet(0, 8), done: true}]
      : Array.from({length: 3}, () => newSet(null, routineEditor ? 8 : null));
  target.entries.push({id: uid(), exerciseId: id, group: null, sets: defaultSets});
  if (routineEditor) {
    render();
    if (!$('#exercise-results')) exercisePicker(false);
    else filterExercises(pickerQuery);
    toast(ex(id).name + ' added');
  } else {
    persistEdits();
    close();
    render();
  }
}

function bodyweightModal() {
  const unit = state.settings.unit;
  const latest = (state.bodyweight || []).at(-1);
  openModal(
    'Log bodyweight',
    `<form id="bw-form">
      <label for="bw-weight">Weight (${unit})<input id="bw-weight" name="weight" type="text" inputmode="decimal" autocomplete="off" placeholder="${latest ? toDisplay(latest.weight, unit) : unit === 'lb' ? '175' : '80'}" required></label>
      <label for="bw-date">Date<input id="bw-date" name="date" type="date" value="${localDay()}" required></label>
      <p id="bw-error" class="help" role="alert"></p>
      <div class="modal-actions">
        <button type="button" class="secondary" data-action="close">Cancel</button>
        <button type="submit" class="primary">Save entry</button>
      </div>
    </form>`
  );
  const form = $('#bw-form'), error = $('#bw-error');
  form.onsubmit = async event => {
    event.preventDefault();
    const raw = parseWeightInput(form.elements.weight.value);
    if (raw === null || !Number.isFinite(raw) || raw <= 0 || toKg(raw, unit) > 1000) {
      error.textContent = `Enter a weight above 0 ${unit} (dot or comma).`;
      return;
    }
    const before = state;
    try {
      state = upsertBodyweight(state, {date: form.elements.date.value, weight: toKg(raw, unit)});
      if (await persist()) {
        close();
        render();
        toast('Bodyweight logged');
      } else {
        state = before;
        error.textContent = 'Could not save bodyweight on this device.';
      }
    } catch (e) {
      state = before;
      error.textContent = e.message;
    }
  };
}

function exerciseHistory(id) {
  const ws = previousEntries(state.workouts, id), best = bestFor(state.workouts, id);
  openModal(ex(id)?.name || 'Exercise history', `<p class="help numeric">${best.weight !== null ? `Personal record: ${weight(best.weight)} ${state.settings.unit} · Estimated 1RM: ${best.e1rm !== null ? weight(best.e1rm) + ' ' + state.settings.unit : '—'}` : 'No completed working sets yet.'}</p>${ws.length ? ws.map(w => `<div class="setting"><div class="row between"><strong>${date(w.started)}</strong><span class="muted">${esc(w.name)}</span></div><p class="numeric">${w.entries.filter(e => e.exerciseId === id).flatMap(e => e.sets).map(s => `${weight(s.weight)} ${state.settings.unit} × ${s.reps}${s.type !== 'normal' ? ' (' + s.type + ')' : ''}`).join('<br>')}</p></div>`).join('') : '<p class="empty">Completed sets will appear here after your next session.</p>'}`);
}

function csvExportModal() {
  const cutoff = period ? Date.now() - period * 864e5 : 0;
  const countSets = list => list.reduce((n, w) => n + w.entries.reduce((m, e) => m + e.sets.filter(s => s.done).length, 0), 0);
  const periodWorkouts = state.workouts.filter(w => Date.parse(w.started) >= cutoff);
  const periodSets = countSets(periodWorkouts);
  const allSets = countSets(state.workouts);
  const recordCount = allRecords(state).length;
  const bwCount = (state.bodyweight || []).length;

  openModal(
    'Export data (CSV)',
    `<p class="help">Spreadsheet-ready UTF-8 CSV files formatted in your current unit (${state.settings.unit}). Works offline.</p>
    ${period ? `<button class="choice" data-action="export-period-csv" ${periodSets ? '' : 'disabled'}>Workouts & sets · Last ${period} days<small>${periodWorkouts.length} ${periodWorkouts.length === 1 ? 'session' : 'sessions'} · ${periodSets} completed sets</small></button>` : ''}
    <button class="choice" data-action="csv" ${allSets ? '' : 'disabled'}>All workouts & sets<small>${state.workouts.length} ${state.workouts.length === 1 ? 'session' : 'sessions'} · ${allSets} completed sets</small></button>
    <button class="choice" data-action="export-records-csv" ${recordCount ? '' : 'disabled'}>Personal records summary<small>${recordCount} ${recordCount === 1 ? 'exercise' : 'exercises'} with all-time PRs & est. 1RM</small></button>
    <button class="choice" data-action="export-bw-csv" ${bwCount ? '' : 'disabled'}>Bodyweight log<small>${bwCount} ${bwCount === 1 ? 'entry' : 'entries'}</small></button>`
  );
}

function inspectChartTarget(el) {
  const point = el.closest?.('[data-chart-point]');
  if (point) {
    const chartId = point.dataset.chartPoint;
    const svg = document.querySelector(`[data-chart="${chartId}"]`);
    if (!svg) return;
    for (const node of svg.querySelectorAll('[data-chart-point]')) {
      const active = node === point;
      node.classList.toggle('selected', active);
      node.querySelector('.chart-dot')?.setAttribute('r', active ? '4' : '3');
    }
    const line = svg.querySelector(`[data-crosshair="${chartId}"]`);
    if (line && point.dataset.pointX) {
      line.setAttribute('x1', point.dataset.pointX);
      line.setAttribute('x2', point.dataset.pointX);
    }
    const readout = document.querySelector(`[data-readout="${chartId}"]`);
    if (readout) {
      readout.querySelector('.chart-readout-value').textContent = point.dataset.pointValue || '';
      readout.querySelector('.chart-readout-meta').textContent = point.dataset.pointMeta || '';
    }
    return;
  }
  const bar = el.closest?.('[data-week-bar]');
  if (bar) {
    const chartId = bar.dataset.weekBar;
    const svg = document.querySelector(`[data-chart="${chartId}"]`);
    if (!svg) return;
    for (const node of svg.querySelectorAll('[data-week-bar]')) {
      node.classList.toggle('selected', node === bar);
    }
    const readout = document.querySelector(`[data-readout="${chartId}"]`);
    if (readout) {
      readout.querySelector('.chart-readout-value').textContent = bar.dataset.pointValue || '';
      readout.querySelector('.chart-readout-meta').textContent = bar.dataset.pointMeta || '';
    }
  }
}

document.addEventListener('pointerenter', e => {
  if (e.pointerType === 'mouse') inspectChartTarget(e.target);
}, true);
document.addEventListener('focusin', e => inspectChartTarget(e.target));

function showWorkout(id) {
  const w = state.workouts.find(w => w.id === id);
  if (!w) return;
  const startClock = new Date(w.started).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'});
  const endClock = new Date(w.ended).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'});
  openModal(
    w.name,
    `<p class="help numeric">${longdate(w.started)} · ${startClock}–${endClock} · ${duration(w)} min · ${weight(volume(w))} ${state.settings.unit}</p>
    ${w.entries.map(e => `<div class="setting"><h3>${esc(ex(e.exerciseId)?.name)}</h3>${e.group ? '<span class="badge">Superset</span>' : ''}<p class="numeric">${e.sets.map((s, i) => `${i + 1}. ${weight(s.weight)} ${state.settings.unit} × ${s.reps}${s.type !== 'normal' ? ' · ' + s.type : ''}`).join('<br>')}</p></div>`).join('')}
    ${w.notes ? `<p class="note">${esc(w.notes)}</p>` : ''}
    ${ratingControls(w.rating, w.id)}
    <button class="secondary wide" data-edit-workout="${w.id}">${icon('edit', 16)} Edit workout & time</button>
    <button class="secondary wide" data-share-workout="${w.id}">${icon('share', 16)} Share workout</button>
    <button class="secondary wide" data-export-workout-csv="${w.id}">${icon('download', 16)} Export workout CSV</button>
    <button class="primary wide" data-repeat="${w.id}">Repeat workout</button>
    <button class="quiet danger wide" data-delete-workout="${w.id}">Delete workout</button>`
  );
}

function begin(routine) {
  if (state.draft) {
    view = 'workout'; close(); render();
    toast('Your current workout is still in progress.');
    return;
  }
  draftInvalid.clear();
  state.draft = startWorkout(state, routine);
  state.settings.restEnds = null;
  persist();
  view = 'workout';
  close();
  render();
  window.scrollTo(0, 0);
}

function scheduleDialog() {
  openModal('Training days', `<p class="help">Choose the days you usually train. A planned day becomes “missed” after that day ends. Days without a plan are rest days. Changes apply from today; previous days keep their original plan.</p><div class="schedule-choices">${[1, 2, 3, 4, 5, 6, 0].map(i => `<label><input type="checkbox" name="day" value="${i}" ${state.settings.schedule.includes(i) ? 'checked' : ''}> ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]}</label>`).join('')}</div><button class="primary wide" id="save-schedule">Save training days</button>`);
  $('#save-schedule').onclick = () => {
    state.settings.schedule = [...$('#modal').querySelectorAll('input:checked')].map(e => Number(e.value));
    const today = localDay();
    state.settings.scheduleHistory = state.settings.scheduleHistory.filter(p => p.from !== today);
    state.settings.scheduleHistory.push({from: today, days: [...state.settings.schedule]});
    persist(); close(); render(); toast('Training days saved');
  };
}

function setRef(value) {
  const [e, s] = value.split('/');
  const entry = editableWorkout()?.entries.find(x => x.id === e);
  return {entry, set: entry?.sets.find(x => x.id === s)};
}

function syncWeightSuggestion(entry) {
  if (!entry || state.settings.weightSuggestions === false || routineEditor || workoutEditor) return;
  const button = document.querySelector(`[data-entry="${entry.id}"] [data-use-suggested-weight]`);
  if (!button) return;
  const suggestion = suggestWeight(state.workouts, ex(entry.exerciseId), state.settings.unit);
  if (!suggestion) return;
  const canApply = Boolean(applyWeightSuggestion(entry, suggestion));
  const pending = entry.sets.some(s => !s.done && isWorkingSetType(s.type));
  button.disabled = !canApply;
  button.textContent = canApply ? 'Use ' + weight(suggestion.weight) + ' ' + state.settings.unit : pending ? 'Already set' : 'Sets logged';
}

function syncWorkoutTotals(entry) {
  if (entry) syncWeightSuggestion(entry);
  if (!state.draft || routineEditor || workoutEditor) return;
  const count = $('#completed-count'), total = $('#session-volume');
  if (count) {
    const n = state.draft.entries.flatMap(e => e.sets).filter(s => s.done).length;
    count.textContent = `${n} ${n === 1 ? 'set' : 'sets'} complete`;
  }
  if (total) total.textContent = weight(volume(state.draft)) + ' ' + state.settings.unit + ' volume';
}

function tick() {
  if (!state || savingExercise) return;
  if ($('#elapsed') && state.draft) $('#elapsed').textContent = formatElapsed(state.draft.started);
  const remaining = Math.max(0, Math.ceil(((state.settings.restEnds || 0) - Date.now()) / 1000));
  if ($('#rest-timer')) {
    $('#rest-timer').classList.toggle('hidden', !remaining);
    $('#rest-count').textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  }
  if (state.settings.restEnds && remaining === 0) {
    state.settings.restEnds = null;
    persist();
    toast('Rest complete. Ready for your next set.');
    navigator.vibrate?.([100, 60, 100]);
  }
}
setInterval(tick, 1000);

async function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], {type})), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function finish() {
  if (finishing || !state.draft) return;
  finishing = true;
  try {
    const w = finishWorkout(state.draft);
    const records = w.entries.filter(e => {
      const before = bestFor(state.workouts, e.exerciseId).weight;
      const after = bestFor([w], e.exerciseId).weight;
      return before !== null && after !== null && after > before + 1e-8;
    });
    state.workouts.push(w);
    state.draft = null;
    state.settings.restEnds = null;
    const saved = await persist();
    view = 'history';
    render();
    openModal(
      saved ? 'Workout saved' : 'Workout recorded in memory',
      `<p class="help numeric">${workingSets(w).length} working sets · ${weight(volume(w))} ${state.settings.unit} volume · ${duration(w)} min</p>${records.length ? `<p class="badge accent">${records.length} new personal ${records.length === 1 ? 'record' : 'records'}</p><p>${records.map(e => esc(ex(e.exerciseId).name)).join('<br>')}</p>` : ''}${ratingBadge(w.rating)}${!saved ? '<p class="note">Device storage failed. Export a backup from Settings before closing the app.</p>' : ''}<button class="secondary wide" data-share-workout="${w.id}">${icon('share', 16)} Share workout</button><button class="primary wide" data-action="close">Done</button>`
    );
  } catch (e) {
    toast(e.message);
  } finally {
    finishing = false;
  }
}

document.addEventListener('input', e => {
  const t = e.target;
  if (t.type === 'color' && t.dataset.pref === 'accent') {
    updatePreference('accent', t.value, {rerender: false, save: false});
    const label = t.closest('.custom-accent-row')?.querySelector('small');
    if (label) label.textContent = t.value.toUpperCase();
    return;
  }
  if (t.hasAttribute('data-routine-name') && routineEditor) routineEditor.name = t.value;
  if (t.dataset.workoutField && workoutEditor) workoutEditor[t.dataset.workoutField] = t.value;
  if (t.dataset.workoutTime && workoutEditor) {
    const parsed = Date.parse(t.value);
    if (!Number.isFinite(parsed)) { t.setCustomValidity('Enter a valid date and time.'); return; }
    t.setCustomValidity('');
    const prevDuration = Math.max(0, Date.parse(workoutEditor.ended) - Date.parse(workoutEditor.started));
    workoutEditor[t.dataset.workoutTime] = new Date(parsed).toISOString();
    if (t.dataset.workoutTime === 'started' && Date.parse(workoutEditor.ended) < parsed) {
      workoutEditor.ended = new Date(parsed + prevDuration).toISOString();
      const endInput = $('#edit-ended');
      if (endInput) endInput.value = toLocalDateTimeInput(workoutEditor.ended);
    }
    const endInput = $('#edit-ended');
    if (Date.parse(workoutEditor.ended) < Date.parse(workoutEditor.started)) {
      endInput?.setCustomValidity('End time cannot be earlier than start time.');
    } else {
      endInput?.setCustomValidity('');
    }
    const durInput = $('#edit-duration');
    if (durInput) durInput.value = duration(workoutEditor);
    return;
  }
  if (t.hasAttribute('data-workout-duration') && workoutEditor) {
    const mins = Number(t.value);
    if (!Number.isInteger(mins) || mins < 0 || mins > 1440) {
      t.setCustomValidity('Enter whole minutes between 0 and 1440.');
      return;
    }
    t.setCustomValidity('');
    const startMs = Date.parse(workoutEditor.started);
    if (Number.isFinite(startMs)) {
      workoutEditor.ended = new Date(startMs + mins * 60000).toISOString();
      const endInput = $('#edit-ended');
      if (endInput) {
        endInput.value = toLocalDateTimeInput(workoutEditor.ended);
        endInput.setCustomValidity('');
      }
    }
    return;
  }
  if (t.dataset.field && state.draft && !routineEditor && !workoutEditor) {
    state.draft[t.dataset.field] = t.value;
    persistEdits();
  }
  if (t.dataset.set) {
    const {entry, set} = setRef(t.dataset.set);
    if (!set) return;
    const field = t.dataset.set.split('/')[2];
    const invalidMap = activeInvalidMap();
    let value = field === 'weight' ? parseWeightInput(t.value) : t.value === '' ? null : Number(t.value);
    if (t.validity.badInput) value = NaN;
    if (value !== null) {
      if (!Number.isFinite(value) || value < 0 || (field === 'reps' && (!Number.isInteger(value) || value < 1 || value > 1000)) || (field === 'weight' && toKg(value, state.settings.unit) > 10000)) {
        const message = field === 'reps'
          ? 'Enter 1–1000 whole reps, or leave it blank.'
          : 'Enter a weight from 0 to ' + num(toDisplay(10000, state.settings.unit)) + ' ' + state.settings.unit + ' (use a dot or comma), or leave it blank.';
        t.setCustomValidity(message);
        const row = t.closest('.set-row');
        row.classList.remove('complete');
        const check = row.querySelector('.check');
        if (check) { check.setAttribute('aria-pressed', 'false'); check.setAttribute('aria-label', check.getAttribute('aria-label').replace('Uncheck', 'Complete')); }
        invalidMap.set(t.dataset.set, {value: t.value, message});
        set[field] = (routineEditor || workoutEditor) ? NaN : null;
        if (!workoutEditor) set.done = false;
        syncWorkoutTotals(entry);
        persistEdits();
        return;
      }
      if (field === 'weight') value = toKg(value, state.settings.unit);
    }
    t.setCustomValidity('');
    invalidMap.delete(t.dataset.set);
    set[field] = value;
    if (!workoutEditor) {
      set.done = false;
      const row = t.closest('.set-row');
      row.classList.remove('complete');
      row.querySelector('.pr-row-note')?.remove();
      const b = row.querySelector('.check');
      if (b) { b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', b.getAttribute('aria-label').replace('Uncheck', 'Complete')); }
    }
    syncWorkoutTotals(entry);
    persistEdits();
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'weight-suggestions') {
    const previous = state.settings.weightSuggestions;
    state.settings.weightSuggestions = t.checked;
    t.disabled = true;
    const saved = await persist();
    if (!saved) { state.settings.weightSuggestions = previous; t.checked = previous !== false; }
    t.disabled = false;
    toast(saved ? 'Weight suggestions ' + (t.checked ? 'on' : 'off') + '.' : 'Could not save this setting. Please try again.');
    return;
  }
  if (t.dataset.pref) { updatePreference(t.dataset.pref, t.value); return; }
  if (t.id === 'unit') { state.settings.unit = t.value; await persist(); render(); }
  if (t.id === 'rest') { state.settings.rest = Number(t.value); await persist(); }
  if (t.id === 'progress-exercise') { selectedExercise = t.value; render(); }
  if (t.id === 'import-file') {
    const file = t.files[0];
    if (!file) return;
    try {
      if (file.size > 50e6) throw Error('Backup is too large (50 MB maximum).');
      const imported = validateBackup(JSON.parse(await file.text()));
      confirmAction('Restore this backup?', `This replaces ${state.workouts.length} saved workouts with ${imported.workouts.length} workouts from the backup. Export your current data first if you want to keep it.`, 'Replace and restore', async () => {
        const old = state;
        state = imported;
        state.settings.restEnds = null;
        if (await persist()) { setupDraft = null; routineEditor = null; workoutEditor = null; view = 'history'; render(); toast('Backup restored'); }
        else { state = old; render(); }
      });
    } catch (err) {
      toast(err instanceof SyntaxError ? 'That file is not valid JSON. Nothing was changed.' : err.message);
    }
    t.value = '';
  }
});

document.addEventListener('click', async ev => {
  inspectChartTarget(ev.target);
  const t = ev.target.closest('button,a');
  if (!t || !state) return;
  const d = t.dataset;
  try {
    if (t.classList.contains('brand')) { ev.preventDefault(); if (state.settings.setupComplete) navigate('workout'); }
    if (d.nav) navigate(d.nav);
    if (d.pref) updatePreference(d.pref, d.value);
    if (d.setupDay !== undefined) {
      const day = Number(d.setupDay);
      setupDraft.schedule = setupDraft.schedule.includes(day) ? setupDraft.schedule.filter(x => x !== day) : [...setupDraft.schedule, day];
      render();
    }
    if (d.muscle) { pickerMuscle = d.muscle; filterExercises(pickerQuery); }
    if (d.routineFilter) { routineFilter = d.routineFilter; render(); }
    if (d.historyFilter) { historyFilter = d.historyFilter; render(); }
    if (d.chartMetric) { chartMetric = d.chartMetric; render(); }
    if (d.chartLimit !== undefined) { chartLimit = Number(d.chartLimit); render(); }
    if (d.weeklyWindow !== undefined) { weeklyWindow = Number(d.weeklyWindow); render(); }
    if (d.weeklyMetric) { weeklyMetric = d.weeklyMetric; render(); }
    if (d.muscleMetric) { muscleMetric = d.muscleMetric; render(); }
    if (d.exportWorkoutCsv) {
      const w = state.workouts.find(item => item.id === d.exportWorkoutCsv);
      if (w) {
        const slug = String(w.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workout';
        await download(csvExport(state, {workoutId: w.id}), `gymnote-${slug}-${localDay(w.started)}.csv`, 'text/csv;charset=utf-8');
        toast('Workout CSV download started');
      }
    }
    if (d.editRoutine) editRoutine(state.routines.find(r => r.id === d.editRoutine));
    if (d.editWorkout) editSavedWorkout(d.editWorkout);
    if (d.rating) {
      const ratingValue = d.rating === 'clear' ? null : Number(d.rating);
      if (d.ratingTarget === 'editor' && workoutEditor) {
        workoutEditor.rating = ratingValue;
        render();
      } else {
        const w = d.ratingTarget === 'draft' ? state.draft : state.workouts.find(w => w.id === d.ratingTarget);
        if (w) {
          w.rating = ratingValue;
          persist();
          render();
          if (d.ratingTarget === 'draft') finishDialog();
          else showWorkout(w.id);
        }
      }
    }
    if (d.routine) begin(state.routines.find(r => r.id === d.routine));
    if (d.deleteRoutine) {
      confirmAction('Delete routine?', 'Saved workout history will stay intact.', 'Delete routine', () => {
        state.routines = state.routines.filter(r => r.id !== d.deleteRoutine);
        routineEditor = null;
        persist(); render(); toast('Routine deleted');
      });
    }
    if (d.addEx) addOrSwapExercise(d.addEx);
    if (d.swapEntry) exercisePicker(true, d.swapEntry);
    if (d.exercisePrefs) exercisePrefsModal(d.exercisePrefs, d.returnEntry);
    if (d.removeBw) {
      state = removeBodyweight(state, d.removeBw);
      persist(); render(); toast('Entry removed');
    }
    if (d.useSuggestedWeight) {
      if (routineEditor || workoutEditor || !state.draft || state.settings.weightSuggestions === false) return;
      const draft = state.draft, index = draft.entries.findIndex(e => e.id === d.useSuggestedWeight), entry = draft.entries[index];
      if (!entry) return;
      const suggestion = suggestWeight(state.workouts, ex(entry.exerciseId), state.settings.unit);
      const updated = applyWeightSuggestion(entry, suggestion);
      if (!updated) return;
      for (let i = 0; i < entry.sets.length; i++) {
        if (updated.sets[i] !== entry.sets[i]) draftInvalid.delete(`${entry.id}/${entry.sets[i].id}/weight`);
      }
      draft.entries[index] = updated;
      const saved = persist();
      render();
      document.querySelector(`[data-entry="${entry.id}"] .weight-suggestion`)?.focus({preventScroll: true});
      const count = updated.sets.filter((set, i) => set !== entry.sets[i]).length;
      toast(await saved
        ? `${weight(suggestion.weight)} ${state.settings.unit} set for ${count} unfinished working ${count === 1 ? 'set' : 'sets'}. Aim for 8–10 reps.`
        : 'Weight changed in this session, but device storage failed. Export a backup before closing.');
    }
    if (d.historyEx) exerciseHistory(d.historyEx);
    if (d.workout) showWorkout(d.workout);
    if (d.shareWorkout) await sharing.workout(d.shareWorkout);
    if (d.repeat) {
      const w = state.workouts.find(w => w.id === d.repeat);
      begin({name: w.name, items: w.entries.map(e => ({exerciseId: e.exerciseId, group: e.group, sets: e.sets}))});
    }
    if (d.deleteWorkout) {
      confirmAction('Delete this workout?', 'This removes the session and recalculates your records.', 'Delete workout', () => {
        state.workouts = state.workouts.filter(w => w.id !== d.deleteWorkout);
        persist(); render();
      });
    }
    if (d.period !== undefined) { period = Number(d.period); render(); }
    if (d.day) {
      const day = activityDays(state, 112).find(x => x.date === d.day);
      const ws = state.workouts.filter(w => localDay(w.started) === d.day);
      openModal(longdate(d.day + 'T12:00:00'), ws.length
        ? ws.map(w => `<button class="choice" data-workout="${w.id}">${esc(w.name)}<small>${workingSets(w).length} working sets · ${duration(w)} min</small></button>`).join('')
        : `<p class="help">${day?.status === 'missed' ? 'A planned training day with no completed workout.' : day?.status === 'planned' ? 'Planned for today.' : 'Rest day or no training planned.'}</p>`);
    }
    if (d.addSet || d.drop) {
      const entry = editableWorkout().entries.find(e => e.id === (d.addSet || d.drop)), last = entry.sets.at(-1);
      if (d.drop && (!last || last.type === 'warmup')) { toast('Add a working set before a drop set.'); return; }
      const added = newSet(Number.isFinite(last?.weight) ? last.weight : workoutEditor ? 0 : null, Number.isInteger(last?.reps) ? last.reps : workoutEditor ? 8 : null, d.drop ? 'drop' : 'normal');
      if (workoutEditor) added.done = true;
      entry.sets.push(added);
      persistEdits(); render();
    }
    if (d.removeSet) {
      const {entry, set} = setRef(d.removeSet);
      entry.sets = entry.sets.filter(s => s.id !== set.id);
      entry.sets.forEach((s, i) => { if (s.type === 'drop' && (!i || entry.sets[i - 1].type === 'warmup')) s.type = 'normal'; });
      persistEdits(); render();
    }
    if (d.complete) {
      const {entry, set} = setRef(d.complete);
      if (!validSet(set)) { toast('Enter a weight (0 for bodyweight) and whole reps first.'); return; }
      set.done = !set.done;
      if (set.done) {
        const pos = entry.sets.indexOf(set), next = entry.sets[pos + 1];
        const partners = editableWorkout().entries.filter(e => e.group && e.group === entry.group);
        const more = partners.length > 1 && partners.some(e => e.id !== entry.id && e.sets[pos] && !e.sets[pos].done);
        const restSeconds = ex(entry.exerciseId)?.rest ?? state.settings.rest;
        state.settings.restEnds = !more && next?.type !== 'drop' && restSeconds ? Date.now() + restSeconds * 1000 : null;
        navigator.vibrate?.(25);
      }
      persistEdits(); render();
    }
    if (d.setType) {
      openModal('Set type',
        `<button class="choice" data-type="normal" data-ref="${d.setType}">Working set<small>Counts toward records and volume</small></button>
         <button class="choice" data-type="failure" data-ref="${d.setType}">Failure set (F)<small>Taken to failure; counts toward records and volume</small></button>
         <button class="choice" data-type="warmup" data-ref="${d.setType}">Warmup (W)<small>Excluded from records and volume</small></button>
         <button class="choice" data-type="drop" data-ref="${d.setType}">Drop set (D)<small>A lighter step immediately after a working set</small></button>`
      );
    }
    if (d.type) {
      const {entry, set} = setRef(d.ref), i = entry.sets.indexOf(set);
      if (d.type === 'drop' && (!i || entry.sets[i - 1].type === 'warmup')) { toast('A drop set needs a working set before it.'); return; }
      set.type = d.type;
      if (d.type === 'warmup' && entry.sets[i + 1]?.type === 'drop') entry.sets[i + 1].type = 'normal';
      persistEdits(); close(); render();
    }
    if (d.entryOptions) entryOptions(d.entryOptions);
    if (d.editExercise) editCustomExercise(d.editExercise, d.editFrom === 'picker' ? 'picker' : d.returnEntry ? 'entry' : 'manager', d.returnEntry);
    if (d.move) {
      const a = editableWorkout().entries, i = a.findIndex(e => e.id === d.move), j = i + Number(d.direction);
      if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]];
      persistEdits(); close(); render();
    }
    if (d.removeEntry) {
      confirmAction('Remove exercise?', routineEditor ? 'This removes its sets from this routine.' : workoutEditor ? 'This removes its sets from this saved workout.' : 'This removes its sets from the current workout.', 'Remove', () => {
        editableWorkout().entries = editableWorkout().entries.filter(e => e.id !== d.removeEntry);
        normalizeGroups(editableWorkout().entries);
        persistEdits(); render();
      });
    }
    if (d.pair) {
      const a = editableWorkout().entries.find(e => e.id === d.pair);
      openModal('Superset', `<p class="help">Alternate sets between these exercises before resting.</p>${editableWorkout().entries.filter(e => e.id !== a.id).map(e => `<button class="choice" data-pair-target="${e.id}" data-source="${a.id}">${esc(ex(e.exerciseId).name)}</button>`).join('') || '<p class="empty">Add another exercise to pair with this one.</p>'}${a.group ? `<button class="quiet danger wide" data-unpair="${a.id}">Remove from superset</button>` : ''}`);
    }
    if (d.pairTarget) {
      const a = editableWorkout().entries.find(e => e.id === d.source), b = editableWorkout().entries.find(e => e.id === d.pairTarget);
      const old = b.group, g = a.group || b.group || uid();
      if (old) editableWorkout().entries.filter(e => e.group === old).forEach(e => e.group = g);
      a.group = b.group = g;
      normalizeGroups(editableWorkout().entries);
      persistEdits(); close(); render();
    }
    if (d.unpair) {
      editableWorkout().entries.find(e => e.id === d.unpair).group = null;
      normalizeGroups(editableWorkout().entries);
      persistEdits(); close(); render();
    }
    if (d.action && actions[d.action]) await actions[d.action]();
  } catch (e) {
    console.error(e);
    toast(e.message || 'Something went wrong. Your session is still here.');
  }
});

const actions = {
  close,
  start: () => begin(),
  'add-exercise': () => exercisePicker(),
  schedule: scheduleDialog,
  'log-bodyweight': bodyweightModal,
  'share-routines': () => sharing.routines(),
  'import-routines': () => sharing.importRoutines(),
  'share-stats': () => sharing.stats(period),
  'prepare-offline': () => prepareOfflineAccess(true),
  'check-updates': () => updates.check({force: true}),
  'apply-update': () => updates.apply(),
  'manage-exercises': () => { customExerciseQuery = ''; customExerciseManager(); },
  'new-routine': () => editRoutine(),
  'cancel-routine': () => navigate('workout'),
  'commit-routine': saveRoutine,
  'cancel-workout-edit': () => navigate('history'),
  'commit-workout-edit': saveWorkoutEdit,
  'complete-setup': async () => {
    const previous = state.settings;
    state.settings = {...setupDraft, setupComplete: true, scheduleHistory: setupDraft.schedule.length ? [{from: localDay(), days: [...setupDraft.schedule]}] : []};
    if (await persist()) { setupDraft = null; render(); window.scrollTo(0, 0); }
    else { state.settings = previous; render(); }
  },
  'finish-confirmed': () => { close(); return finish(); },
  finish: finishDialog,
  discard: () => confirmAction('Discard this workout?', 'All sets in this unfinished session will be removed.', 'Discard', () => {
    state.draft = null; state.settings.restEnds = null; persist(); render();
  }),
  'rest-plus': () => { state.settings.restEnds = (state.settings.restEnds || Date.now()) + 30000; persist(); tick(); },
  'rest-skip': () => { state.settings.restEnds = null; persist(); tick(); },
  'custom-exercise': () => {
    openModal('Create an exercise', '<label>Name<input id="custom-name" maxlength="120" placeholder="e.g. Cable lateral raise"></label><label>Muscle group<select id="custom-muscle">' + muscleGroups.map(x => '<option>' + x + '</option>').join('') + '</select></label><button class="primary wide" id="create-exercise">Create and add</button>');
    $('#create-exercise').onclick = () => {
      const name = $('#custom-name').value.trim();
      if (!name) { toast('Give the exercise a name.'); return; }
      if (state.exercises.some(e => e.name.toLowerCase() === name.toLowerCase())) { toast('That exercise already exists. Search for it instead.'); return; }
      const exercise = {id: uid(), name, muscle: $('#custom-muscle').value};
      state.exercises.push(exercise);
      persist();
      addOrSwapExercise(exercise.id);
    };
  },
  'save-routine': () => {
    if (!state.draft?.entries.length) { toast('Add an exercise first.'); return; }
    editRoutine({id: uid(), name: state.draft.name, items: state.draft.entries.map(e => ({exerciseId: e.exerciseId, group: e.group, sets: e.sets}))});
  },
  backup: async () => {
    const copy = structuredClone(state);
    copy.settings.lastBackup = new Date().toISOString();
    await download(JSON.stringify(copy), 'gymnote-backup-' + localDay() + '.json', 'application/json');
    state.settings.lastBackup = copy.settings.lastBackup;
    persist(); render(); toast('Backup download started');
  },
  'export-csv-modal': csvExportModal,
  'toggle-records': () => { showAllRecords = !showAllRecords; render(); },
  'export-period-csv': async () => {
    const cutoff = period ? Date.now() - period * 864e5 : 0;
    await download(csvExport(state, {cutoff}), `gymnote-workouts-${period}d-${localDay()}.csv`, 'text/csv;charset=utf-8');
    toast(`Last ${period} days CSV download started`);
  },
  'export-records-csv': async () => {
    await download(recordsCsvExport(state), `gymnote-records-${localDay()}.csv`, 'text/csv;charset=utf-8');
    toast('Personal records CSV download started');
  },
  'export-bw-csv': async () => {
    await download(bodyweightCsvExport(state), `gymnote-bodyweight-${localDay()}.csv`, 'text/csv;charset=utf-8');
    toast('Bodyweight CSV download started');
  },
  csv: async () => {
    await download(csvExport(state), 'gymnote-workouts-' + localDay() + '.csv', 'text/csv;charset=utf-8');
    toast('Workouts CSV download started');
  },
  import: () => $('#import-file').click(),
  install: () => openModal('Add Gymnote to your iPhone', '<ol class="help"><li>Open the app link in Safari.</li><li>Tap the Share button.</li><li>Choose Add to Home Screen.</li><li>If shown, enable Open as Web App, then tap Add.</li></ol><p class="note">Install before you start logging. Safari and the installed app may use separate storage. Use backup and restore to move your history.</p>'),
  share: async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({title: 'Gymnote — training log', text: 'Track workouts and personal records. Your data stays on your device.', url});
      else { await navigator.clipboard.writeText(url); toast('App link copied'); }
    } catch (e) {
      if (e.name !== 'AbortError') openModal('Share Gymnote', `<p class="help">Copy this link to share:</p><input class="wide" readonly aria-label="App link" value="${esc(url)}">`);
    }
  },
  'persist-storage': async () => {
    const granted = await navigator.storage?.persist?.();
    toast(granted ? 'Persistent storage is enabled. Keep making backups too.' : 'Your browser manages storage automatically. Regular backups are still best.');
  }
};

const sharing = createSharing({
  getState: () => state,
  openModal,
  toast,
  importBundle: async (bundle, isCurrent = () => true) => {
    const before = state;
    const {state: merged, added} = mergeRoutineBundle(state, bundle);
    state = merged;
    if (await persist()) {
      routineFilter = 'All';
      if (isCurrent()) close();
      render();
      toast(`${added} ${added === 1 ? 'routine added' : 'routines added'}`);
    } else {
      state = before;
      throw Error('Could not save these routines. Your existing data has not changed.');
    }
  }
});

function pruneInvalidInputs(issues, workout) {
  for (const key of issues.keys()) {
    const [entryId, setId] = key.split('/');
    if (!workout?.entries.some(e => e.id === entryId && e.sets.some(s => s.id === setId))) issues.delete(key);
  }
}

let updateDialog = false;
const updates = createUpdates({
  onChange: () => {
    if (updateDialog && !updates.getState().busy) { updateDialog = false; close(); }
    updateNotice();
  },
  beforeApply: async () => {
    pruneInvalidInputs(routineInvalid, routineEditor);
    pruneInvalidInputs(workoutInvalid, workoutEditor);
    pruneInvalidInputs(draftInvalid, state.draft);
    if (!state.settings.setupComplete) { toast('Finish your setup before updating.'); return false; }
    if (hasUnsavedRoutine()) { toast('Save your routine changes before updating.'); return false; }
    if (hasUnsavedWorkout()) { toast('Save your workout edits before updating.'); return false; }
    if (draftInvalid.size) {
      routineEditor = null; workoutEditor = null; view = 'workout'; render();
      document.querySelector('[data-set]:invalid')?.reportValidity();
      toast('Fix the highlighted set before updating.');
      return false;
    }
    updateDialog = true;
    openModal('Updating Gymnote', '<p class="help" role="status">Saving your log before reopening the app…</p>');
    $('#modal .close')?.remove();
    return await persist();
  },
  reload: () => { location.hash = view; location.reload(); }
});

$('#modal').addEventListener('cancel', e => {
  if (updateDialog || savingExercise) e.preventDefault();
});

function updateNotice() {
  if (!state) return;
  const info = updates.getState();
  let notice = $('#update-notice');
  if (!notice) {
    notice = document.createElement('section');
    notice.id = 'update-notice';
    notice.className = 'update-notice';
    notice.setAttribute('aria-label', 'App update');
    notice.innerHTML = '<div><strong>Update ready</strong><p>Reopen with the latest Gymnote. Your log stays on this device.</p></div><button class="primary" data-action="apply-update">Update now</button>';
    $('#app').prepend(notice);
  }
  notice.hidden = !info.ready;
  notice.querySelector('button').disabled = info.busy;
  const label = $('#update-status');
  if (label) label.textContent = info.message;
  const check = $('[data-action="check-updates"]');
  if (check) check.disabled = info.busy || info.status === 'checking';
}

let preparingOffline = false;
async function prepareOfflineAccess(notify = false) {
  if (preparingOffline) return;
  preparingOffline = true;
  try {
    offlineReady = await prepareOffline();
    updateConnectionNotice();
    const label = $('#offline-readiness');
    if (label) {
      label.textContent = offlineReady
        ? 'Ready on this device. Workouts, timers, history, share images and routine files work offline.'
        : 'Offline files are not ready. Connect to the internet and try again. If an update is ready, tap Update now first.';
    }
    if (notify) toast(offlineReady ? 'Offline access is ready.' : 'Could not prepare offline access yet. Connect and try again.');
  } finally {
    preparingOffline = false;
  }
}

function updateConnectionNotice() {
  let notice = $('#connection-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'connection-notice';
    notice.className = 'connection-notice';
    notice.setAttribute('role', 'status');
    $('#app').prepend(notice);
  }
  notice.hidden = navigator.onLine !== false;
  notice.textContent = offlineReady
    ? 'Offline · Keep training. Save share images and files to send later.'
    : 'Offline · Your log saves on this device. Reconnect before closing to prepare offline access.';
}

window.addEventListener('offline', updateConnectionNotice);
window.addEventListener('online', () => { updateConnectionNotice(); void prepareOfflineAccess(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); updateConnectionNotice(); } });
window.addEventListener('hashchange', () => {
  if (['workout', 'history', 'progress', 'settings'].includes(location.hash.slice(1))) {
    if (state?.settings.setupComplete) navigate(location.hash.slice(1));
  }
});

function registerTools() {
  const context = document.modelContext;
  if (!context?.registerTool) return;
  const life = new AbortController();
  window.addEventListener('pagehide', () => life.abort(), {once: true});
  const tool = t => { try { Promise.resolve(context.registerTool(t, {signal: life.signal})).catch(() => {}); } catch {} };
  tool({
    name: 'get_workout_summary',
    title: 'Read workout summary',
    description: 'Read counts and the current draft on this device.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false},
    annotations: {readOnlyHint: true, untrustedContentHint: true},
    execute: input => {
      if (!input || Object.keys(input).length) throw Error('No arguments expected');
      return {
        workouts: state.workouts.length,
        draft: state.draft ? {name: state.draft.name, exercises: state.draft.entries.map(e => ex(e.exerciseId).name)} : null,
        unit: state.settings.unit
      };
    }
  });
  tool({
    name: 'open_exercise_history',
    title: 'Open exercise history',
    description: 'Display saved history for an existing exercise. Does not modify workouts.',
    inputSchema: {type: 'object', properties: {exerciseName: {type: 'string'}}, required: ['exerciseName'], additionalProperties: false},
    annotations: {readOnlyHint: true, untrustedContentHint: true},
    execute: input => {
      if (!input || typeof input.exerciseName !== 'string' || Object.keys(input).some(k => k !== 'exerciseName')) throw Error('Provide exerciseName only');
      const exercise = state.exercises.find(e => e.name.toLowerCase() === input.exerciseName.toLowerCase());
      if (!exercise) throw Error('Unknown exercise');
      exerciseHistory(exercise.id);
      return {exercise: exercise.name, sessions: previousEntries(state.workouts, exercise.id).length};
    }
  });
}

window.addEventListener('beforeunload', e => {
  if (hasUnsavedRoutine() || hasUnsavedWorkout()) { e.preventDefault(); e.returnValue = ''; }
});

initialize();
