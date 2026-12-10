import {esc, duration} from './views.mjs';
import {toDisplay, isCustomExercise} from './core.mjs';
import {ratingControls} from './preferences.mjs';
import {icon} from './icons.mjs';

export function toLocalDateTimeInput(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const setTypeLabel = (type, index) =>
  type === 'warmup' ? 'W' : type === 'drop' ? 'D' : type === 'failure' ? 'F' : index + 1;

export function routineEditorView(editor, state) {
  const unit = state.settings.unit;
  const ex = id => state.exercises.find(e => e.id === id);
  const existing = state.routines.some(r => r.id === editor.id);

  return `<section aria-label="Routine editor">
    <div class="editor-toolbar">
      <button class="quiet" data-action="cancel-routine">Back</button>
      <button class="primary" data-action="commit-routine">Save routine</button>
    </div>
    <h1>${existing ? 'Edit routine' : 'New routine'}</h1>
    <label class="editor-name">Routine name<input aria-label="Routine name" data-routine-name maxlength="120" placeholder="e.g. Push day" value="${esc(editor.name)}" required></label>
    <p class="help">Set target reps and optional weights. Edits here do not alter active or completed workouts.</p>
    ${editor.entries.map((e, index) => {
      const exercise = ex(e.exerciseId);
      const partners = e.group ? editor.entries.filter(x => x.group === e.group && x.id !== e.id).map(x => ex(x.exerciseId)?.name).filter(Boolean) : [];
      return `<section class="exercise template-exercise">
        <div class="exercise-title">
          <div class="grow">
            <p class="exercise-muscle numeric">${String(index + 1).padStart(2, '0')} · ${esc(exercise.muscle || 'Other')}${e.group ? '<span class="superset-tag">· Superset</span>' : ''}</p>
            <h3>${esc(exercise.name)}</h3>
          </div>
          <button class="quiet icon-btn" data-entry-options="${e.id}" aria-label="Options for ${esc(exercise.name)}">${icon('more')}</button>
        </div>
        <div class="template-order">
          <button class="quiet" data-move="${e.id}" data-direction="-1" aria-label="Move ${esc(exercise.name)} up" ${index === 0 ? 'disabled' : ''}>${icon('arrowUp', 14)} Up</button>
          <button class="quiet" data-move="${e.id}" data-direction="1" aria-label="Move ${esc(exercise.name)} down" ${index === editor.entries.length - 1 ? 'disabled' : ''}>${icon('arrowDown', 14)} Down</button>
          <button class="text-link" data-pair="${e.id}">${icon('link', 14)} ${e.group ? 'Edit superset' : 'Link superset'}</button>
        </div>
        ${partners.length ? `<p class="help">Alternate sets with ${esc(partners.join(' + '))}</p>` : ''}
        <div class="set-grid template-grid set-head"><span>Type</span><span>${unit}</span><span>Reps</span><span></span></div>
        ${e.sets.map((s, i) => `<div class="set-grid template-grid set-row">
          <button class="set-type${s.type === 'failure' ? ' failure' : ''}" data-set-type="${e.id}/${s.id}" aria-label="${esc(exercise.name)} set ${i + 1} type: ${s.type}">${setTypeLabel(s.type, i)}</button>
          <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="24" aria-label="${esc(exercise.name)} set ${i + 1} weight in ${unit}" data-set="${e.id}/${s.id}/weight" value="${toDisplay(s.weight, unit)}" placeholder="—">
          <input type="number" inputmode="numeric" min="1" max="1000" step="1" aria-label="${esc(exercise.name)} set ${i + 1} reps" data-set="${e.id}/${s.id}/reps" value="${s.reps ?? ''}" placeholder="—">
          <button class="remove" data-remove-set="${e.id}/${s.id}" aria-label="Remove ${esc(exercise.name)} set ${i + 1}">${icon('x')}</button>
        </div>`).join('')}
        <div class="exercise-actions">
          <button class="text-link" data-add-set="${e.id}">${icon('plus')} Add set</button>
          <button class="text-link" data-drop="${e.id}">${icon('plus')} Drop set</button>
          <button class="quiet danger" data-remove-entry="${e.id}" aria-label="Remove ${esc(exercise.name)} exercise">Remove</button>
        </div>
      </section>`;
    }).join('')}
    ${!editor.entries.length ? '<div class="empty"><h2>No exercises added</h2><p>Browse by muscle group to add movements to this routine.</p></div>' : ''}
    <button class="secondary wide" data-action="add-exercise">${icon('plus')} Add exercises</button>
    <p class="note">Tap a set number to switch between working, failure, warmup, and drop sets. Link two exercises to alternate them as a superset.</p>
    ${existing ? `<button class="quiet danger wide" data-delete-routine="${editor.id}">Delete routine</button>` : ''}
  </section>`;
}

export function workoutEditorView(editor, state) {
  const unit = state.settings.unit;
  const ex = id => state.exercises.find(e => e.id === id);
  const mins = duration(editor);

  return `<section aria-label="Workout editor">
    <div class="editor-toolbar">
      <button class="quiet" data-action="cancel-workout-edit">Back</button>
      <button class="primary" data-action="commit-workout-edit">Save workout</button>
    </div>
    <h1>Edit workout</h1>
    <label class="editor-name">Workout name<input aria-label="Workout name" data-workout-field="name" maxlength="120" value="${esc(editor.name)}" required></label>
    <div class="time-editor-panel">
      <div class="time-editor-grid">
        <label for="edit-started">Start time<input id="edit-started" type="datetime-local" data-workout-time="started" value="${esc(toLocalDateTimeInput(editor.started))}" required></label>
        <label for="edit-ended">End time<input id="edit-ended" type="datetime-local" data-workout-time="ended" value="${esc(toLocalDateTimeInput(editor.ended))}" required></label>
      </div>
      <label for="edit-duration">Duration (minutes)<input id="edit-duration" type="number" inputmode="numeric" min="0" max="1440" step="1" data-workout-duration value="${mins}"></label>
      <p class="help">Changing start, end, or duration updates your activity calendar and session totals automatically.</p>
    </div>
    ${editor.entries.map((e, index) => {
      const exercise = ex(e.exerciseId);
      const partners = e.group ? editor.entries.filter(x => x.group === e.group && x.id !== e.id).map(x => ex(x.exerciseId)?.name).filter(Boolean) : [];
      return `<section class="exercise template-exercise">
        <div class="exercise-title">
          <div class="grow">
            <p class="exercise-muscle numeric">${String(index + 1).padStart(2, '0')} · ${esc(exercise?.muscle || 'Other')}${e.group ? '<span class="superset-tag">· Superset</span>' : ''}</p>
            <h3>${esc(exercise?.name || 'Exercise')}</h3>
          </div>
          <button class="quiet icon-btn" data-entry-options="${e.id}" aria-label="Options for ${esc(exercise?.name || 'Exercise')}">${icon('more')}</button>
        </div>
        ${partners.length ? `<p class="help">Superset with ${esc(partners.join(' + '))}</p>` : ''}
        <div class="set-grid template-grid set-head"><span>Type</span><span>${unit}</span><span>Reps</span><span></span></div>
        ${e.sets.map((s, i) => `<div class="set-grid template-grid set-row">
          <button class="set-type${s.type === 'failure' ? ' failure' : ''}" data-set-type="${e.id}/${s.id}" aria-label="${esc(exercise?.name || 'Exercise')} set ${i + 1} type: ${s.type}">${setTypeLabel(s.type, i)}</button>
          <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="24" aria-label="${esc(exercise?.name || 'Exercise')} set ${i + 1} weight in ${unit}" data-set="${e.id}/${s.id}/weight" value="${toDisplay(s.weight, unit)}" placeholder="—">
          <input type="number" inputmode="numeric" min="1" max="1000" step="1" aria-label="${esc(exercise?.name || 'Exercise')} set ${i + 1} reps" data-set="${e.id}/${s.id}/reps" value="${s.reps ?? ''}" placeholder="—">
          <button class="remove" data-remove-set="${e.id}/${s.id}" aria-label="Remove ${esc(exercise?.name || 'Exercise')} set ${i + 1}">${icon('x')}</button>
        </div>`).join('')}
        <div class="exercise-actions">
          <button class="text-link" data-add-set="${e.id}">${icon('plus')} Add set</button>
          <button class="text-link" data-drop="${e.id}">${icon('plus')} Drop set</button>
          <button class="quiet danger" data-remove-entry="${e.id}" aria-label="Remove ${esc(exercise?.name || 'Exercise')} exercise">Remove</button>
        </div>
      </section>`;
    }).join('')}
    <button class="secondary wide" data-action="add-exercise">${icon('plus')} Add exercise</button>
    <label class="session-notes-label" for="edit-workout-notes">Session notes</label>
    <textarea id="edit-workout-notes" rows="2" maxlength="10000" placeholder="Notes on form, pace, or energy" data-workout-field="notes">${esc(editor.notes)}</textarea>
    ${ratingControls(editor.rating, 'editor')}
  </section>`;
}

export function exerciseResults(state, query = '', muscle = 'All', editor = null, swapMode = false) {
  const groups = [...new Set(state.exercises.map(e => e.muscle || 'Other'))].sort((a, b) => a.localeCompare(b));
  const matches = state.exercises.filter(e =>
    (muscle === 'All' || (e.muscle || 'Other') === muscle) &&
    (e.name + ' ' + e.muscle).toLowerCase().includes(query.trim().toLowerCase())
  );

  return `<div class="chips muscle-chips" aria-label="Muscle groups">${['All', ...groups].map(g => `<button data-muscle="${esc(g)}" aria-pressed="${muscle === g}" class="${muscle === g ? 'active' : ''}">${esc(g)}</button>`).join('')}</div>${matches.length ? groups.map(g => {
    const list = matches.filter(e => (e.muscle || 'Other') === g);
    return list.length ? `<details class="muscle-group" ${query || muscle !== 'All' ? 'open' : ''}>
      <summary>${esc(g)}<span class="group-count">${list.length}</span><span class="chevron">${icon('chevronDown', 16)}</span></summary>
      ${list.map(e => {
        const count = !swapMode && editor?.entries.filter(x => x.exerciseId === e.id).length || 0;
        return `<div class="exercise-choice-row">
          <button class="choice" data-add-ex="${e.id}" aria-label="${swapMode ? 'Swap to' : 'Add'} ${esc(e.name)}">
            <span>${esc(e.name)}</span>
            <small>${swapMode ? 'Tap to swap in place' : count ? `Added ${count} · tap to add another` : 'Tap to add'}</small>
          </button>
          ${isCustomExercise(e) && !swapMode ? `<button class="quiet edit-exercise-button" data-edit-exercise="${e.id}" data-edit-from="picker" aria-label="Edit ${esc(e.name)}">Edit</button>` : ''}
        </div>`;
      }).join('')}
    </details>` : '';
  }).join('') : '<p class="empty">No exercises found. Try another muscle group or search.</p>'}`;
}
