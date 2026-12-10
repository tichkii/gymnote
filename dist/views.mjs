import {
  workingSets, volume, bestFor, estimate1RM, isSetPR, isWorkingSetType,
  muscleGroupStats, weeklySeries, trainingStreaks, periodSummary, allRecords,
  previousEntries, toDisplay, activityDays, formatElapsed
} from './core.mjs';
import {appearanceControls, ratingBadge} from './preferences.mjs';
import {suggestWeight, applyWeightSuggestion} from './progression.mjs';
import {icon} from './icons.mjs';

export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const num = n => new Intl.NumberFormat(undefined, {maximumFractionDigits: 2}).format(n);
export const date = v => new Date(v).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
export const longdate = v => new Date(v).toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'});
export const duration = w => Math.max(0, Math.round((Date.parse(w.ended || new Date().toISOString()) - Date.parse(w.started)) / 60000));

const metric = (value, label, {lead = false, delta = '', tone = ''} = {}) =>
  `<div class="metric${lead ? ' lead' : ''}"><strong>${value}</strong><span>${label}</span>${delta ? `<span class="metric-delta${tone ? ' ' + tone : ''}">${esc(delta)}</span>` : ''}</div>`;

const setTypeLabel = (type, index) =>
  type === 'warmup' ? 'W' : type === 'drop' ? 'D' : type === 'failure' ? 'F' : index + 1;

const formatRestLabel = seconds => {
  if (seconds === 0) return 'Rest off';
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m && s ? `${m}m ${s}s rest` : m ? `${m}m rest` : `${s}s rest`;
};

const formatMinutesTotal = mins => {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

function interactiveLineChart({chartId, points, formatAxis, ariaLabel, compact = false}) {
  const rawMin = Math.min(...points.map(p => p.v));
  const rawMax = Math.max(...points.map(p => p.v));
  const pad = rawMax === rawMin ? Math.max(rawMax * 0.12, 1) : (rawMax - rawMin) * 0.18;
  const min = Math.max(0, rawMin - pad);
  const max = Math.max(rawMax + pad, min + 1);
  const mid = (min + max) / 2;

  const height = compact ? 152 : 192;
  const left = 54;
  const right = 544;
  const top = 16;
  const bottom = height - 36;
  const spanX = right - left;
  const spanY = bottom - top;

  const coords = points.map((p, i) => ({
    x: points.length === 1 ? left + spanX / 2 : left + (i / (points.length - 1)) * spanX,
    y: bottom - ((p.v - min) / (max - min)) * spanY,
    ...p
  }));
  const linePoints = coords.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPoints = points.length > 1
    ? `M${coords[0].x.toFixed(1)},${bottom} L${coords.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L')} L${coords.at(-1).x.toFixed(1)},${bottom} Z`
    : '';
  const last = coords.at(-1);

  const ticks = [
    {y: top, val: max},
    {y: top + spanY / 2, val: mid},
    {y: bottom, val: min}
  ];

  return `<div class="chart-readout" data-readout="${chartId}" aria-live="polite">
    <span class="chart-readout-value">${esc(last.valueText)}</span>
    <span class="chart-readout-meta">${esc(last.metaText)}</span>
  </div>
  <svg class="chart${compact ? ' chart-compact' : ''}" data-chart="${chartId}" viewBox="0 0 560 ${height}" role="img" aria-label="${esc(ariaLabel)}">
    <defs>
      <linearGradient id="${chartId}-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${ticks.map(t => `<line class="chart-grid" x1="${left}" y1="${t.y}" x2="${right}" y2="${t.y}"/><text x="${left - 10}" y="${t.y + 4}" text-anchor="end" class="chart-label">${formatAxis(t.val)}</text>`).join('')}
    <line class="chart-crosshair" data-crosshair="${chartId}" x1="${last.x.toFixed(1)}" x2="${last.x.toFixed(1)}" y1="${top}" y2="${bottom}"/>
    ${areaPoints ? `<path d="${areaPoints}" fill="url(#${chartId}-fill)"/>` : ''}
    ${points.length > 1 ? `<polyline points="${linePoints}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${coords.map((p, idx) => {
      const selected = idx === coords.length - 1;
      const cx = p.x.toFixed(1), cy = p.y.toFixed(1);
      return `<g class="chart-point${selected ? ' selected' : ''}" data-chart-point="${chartId}" data-point-x="${cx}" data-point-value="${esc(p.valueText)}" data-point-meta="${esc(p.metaText)}">
        <circle class="chart-hit" cx="${cx}" cy="${cy}" r="14" fill="transparent" tabindex="0" role="button" aria-label="${esc(p.valueText + ' · ' + p.metaText)}"/>
        <circle class="chart-ring" cx="${cx}" cy="${cy}" r="8"/>
        <circle class="chart-dot" cx="${cx}" cy="${cy}" r="${selected ? '4' : '3'}"/>
      </g>`;
    }).join('')}
    <text x="${left}" y="${height - 10}" class="chart-label">${date(points[0].date)}</text>
    ${points.length > 1 ? `<text x="${right}" y="${height - 10}" text-anchor="end" class="chart-label">${date(last.date)}</text>` : ''}
  </svg>`;
}

export function createViews(state, ui = {}) {
  const {
    period = 30,
    selectedExercise = '',
    offlineReady = false,
    routineFilter = 'All',
    historyFilter = 'All',
    chartMetric = 'weight',
    chartLimit = 10,
    weeklyWindow = 12,
    weeklyMetric = 'volume',
    muscleMetric = 'sets',
    showAllRecords = false
  } = ui;

  const unit = state.settings.unit;
  const weight = n => num(toDisplay(n, unit));
  const ex = id => state.exercises.find(e => e.id === id);

  function calendar(count = 112) {
    const days = activityDays(state, count);
    const trained = days.filter(d => d.status === 'trained').length;
    const missed = days.filter(d => d.status === 'missed').length;

    return `<div class="section-heading"><h2>Activity</h2><span>Last ${count / 7} weeks</span></div>
    <div class="calendar-panel">
      <div class="calendar-months">
        <span>${date(days[0].date + 'T12:00:00')}</span>
        <span>${date(days.at(-1).date + 'T12:00:00')}</span>
      </div>
      <div class="calendar" role="group" aria-label="Training activity for the last ${count / 7} weeks">${days.map(d =>
        `<button class="day ${d.status} intensity-${d.level}" data-day="${d.date}" aria-label="${d.date}: ${d.status === 'trained' ? d.count + ' workout' + (d.count === 1 ? '' : 's') + ', ' + d.minutes + ' minutes' : d.status === 'missed' ? 'Missed planned session' : d.status === 'planned' ? 'Planned for today' : 'Rest or unplanned day'}" title="${d.date}: ${d.status}${d.count ? ` · ${d.minutes} min` : ''}" ${d.status === 'future' ? 'disabled' : ''}></button>`
      ).join('')}</div>
      <div class="calendar-legend">
        <span><i class="intensity-1"></i> &lt;30m</span>
        <span><i class="intensity-2"></i> 30–59m</span>
        <span><i class="intensity-3"></i> 60–89m</span>
        <span><i class="intensity-4"></i> 90m+</span>
        <span><i class="missed"></i> Missed</span>
        <span><i class="rest"></i> Rest</span>
        <span><i class="planned"></i> Today</span>
      </div>
      <div class="calendar-footer">
        <p class="calendar-summary">${trained} ${trained === 1 ? 'day' : 'days'} trained${state.settings.schedule.length ? ` · ${missed} missed` : ''}</p>
        <button class="text-link" data-action="schedule">${state.settings.schedule.length ? 'Edit training days' : 'Set training days'}</button>
      </div>
    </div>`;
  }

  function home() {
    const week = state.workouts.filter(w => Date.parse(w.started) > Date.now() - 7 * 864e5);
    const weekSets = week.reduce((n, w) => n + workingSets(w).length, 0);
    const weekMinutes = week.reduce((n, w) => n + duration(w), 0);
    const routineGroups = ['All', ...new Set(state.routines.flatMap(r => r.items.map(e => ex(e.exerciseId)?.muscle || 'Other')))];
    const filteredRoutines = state.routines.filter(r =>
      routineFilter === 'All' || r.items.some(e => (ex(e.exerciseId)?.muscle || 'Other') === routineFilter)
    );

    return `<p class="context-label">${esc(longdate(new Date()))}</p>
    <h1>Workout</h1>
    <button class="primary wide" data-action="start">${icon('plus')} Start empty workout</button>
    <div class="metrics-panel">
      <p class="metrics-caption">Last 7 days</p>
      <div class="metrics">
        ${metric(week.length, week.length === 1 ? 'Session' : 'Sessions', {lead: true})}
        ${metric(weekSets, 'Working sets')}
        ${metric(num(weekMinutes), 'Minutes')}
      </div>
    </div>
    <div class="section-heading">
      <h2>Routines</h2>
      <button class="text-link" data-action="new-routine">${icon('plus')} New routine</button>
    </div>
    <div class="routine-sharing-actions">
      <button data-action="share-routines" ${state.routines.length ? '' : 'disabled'}>Share routines</button>
      <button data-action="import-routines">Import routines</button>
    </div>
    <div class="chips routine-filters" aria-label="Filter routines by muscle group">${routineGroups.map(g =>
      `<button data-routine-filter="${esc(g)}" aria-pressed="${routineFilter === g}" class="${routineFilter === g ? 'active' : ''}">${esc(g)}</button>`
    ).join('')}</div>
    <div class="routine-cards">${filteredRoutines.map(r => `<article class="routine-card">
      <div class="row between">
        <h3>${esc(r.name)}</h3>
        <button class="quiet" data-edit-routine="${r.id}" aria-label="Edit ${esc(r.name)} routine">Edit</button>
      </div>
      <div class="muscle-tags">${[...new Set(r.items.map(e => ex(e.exerciseId)?.muscle || 'Other'))].map(g => `<span>${esc(g)}</span>`).join('')}</div>
      <p class="routine-meta">${r.items.length} ${r.items.length === 1 ? 'exercise' : 'exercises'} · ${r.items.reduce((n, e) => n + e.sets.length, 0)} sets</p>
      <button class="secondary wide" data-routine="${r.id}" aria-label="Start ${esc(r.name)} routine">Start routine</button>
    </article>`).join('') || '<p class="empty">No routines yet. Create one with your preferred exercises.</p>'}</div>
    ${calendar()}
    <div class="install-tip">
      <p class="muted">Keep Gymnote on your Home Screen</p>
      <button class="text-link" data-action="install">Install guide</button>
    </div>`;
  }

  function weightSuggestion(entry, exercise) {
    if (state.settings.weightSuggestions === false) return '';
    const suggestion = suggestWeight(state.workouts, exercise, unit);
    if (!suggestion) return '';
    const {direction, reason, referenceWeight, referenceReps, setCount, sourceDate} = suggestion;
    const pending = entry.sets.some(s => !s.done && isWorkingSetType(s.type));
    const canApply = Boolean(applyWeightSuggestion(entry, suggestion));
    const reasons = {
      'above-range': 'Your working sets were above 10 reps. This estimates a small increase toward a 9-rep target, capped at 10%.',
      'below-range': 'Your hardest working sets fell below 8 reps. This estimates a small reduction toward a 9-rep target, capped at 10%.',
      'in-range': 'Your hardest working sets are already in the target range. Keep this weight and build consistency.',
      'mixed-performance': 'Your working sets had mixed results. Keep this weight and aim for consistent reps before increasing.',
      'small-step': 'The calculated change is smaller than a practical step within the 10% limit. Keep this weight for now.'
    };
    const amount = weight(suggestion.weight) + ' ' + unit;

    return `<div class="weight-suggestion" tabindex="-1" role="group" aria-label="Weight suggestion for ${esc(exercise.name)}">
      <div class="suggestion-row">
        <div>
          <span class="suggestion-label">Suggested · 8–10 reps</span>
          <strong>${direction === 'hold' ? 'Keep' : 'Try'} ${amount}</strong>
        </div>
        <button class="secondary" data-use-suggested-weight="${entry.id}" aria-label="Use ${amount} for unfinished ${esc(exercise.name)} working sets" ${canApply ? '' : 'disabled'}>${canApply ? 'Use ' + amount : pending ? 'Already set' : 'Sets logged'}</button>
      </div>
      <details class="suggestion-explanation">
        <summary>Why this weight</summary>
        <p>${date(sourceDate)}: ${weight(referenceWeight)} ${unit} × ${referenceReps} reps${setCount > 1 ? ' (lowest reps at your heaviest working weight)' : ''}. ${reasons[reason]}</p>
        <p>A starting estimate, not a guaranteed rep count. Choose the closest available weight you can control. Applies only to unfinished working-set weights; log the reps you actually do.</p>
      </details>
    </div>`;
  }

  function exercise(e) {
    const exerciseObj = ex(e.exerciseId);
    const prev = previousEntries(state.workouts, e.exerciseId)[0];
    const last = prev?.entries.filter(x => x.exerciseId === e.exerciseId).flatMap(x => x.sets).filter(s => s.done && isWorkingSetType(s.type));
    const group = e.group ? state.draft.entries.filter(x => x.group === e.group && x.id !== e.id).map(x => ex(x.exerciseId).name) : [];

    return `<section class="exercise" data-entry="${e.id}">
      <div class="exercise-title">
        <div class="grow">
          <p class="exercise-muscle">${esc(exerciseObj.muscle)}${exerciseObj.rest !== undefined ? `<span class="rest-pill">· ${formatRestLabel(exerciseObj.rest)}</span>` : ''}${e.group ? '<span class="superset-tag">· Superset</span>' : ''}</p>
          <h3>${esc(exerciseObj.name)}</h3>
          <button class="exercise-history-link numeric" data-history-ex="${exerciseObj.id}">${last?.length ? 'Last: ' + last.map(s => `${weight(s.weight)} × ${s.reps}`).join(' / ') : 'Exercise history'}</button>
        </div>
        <button class="quiet icon-btn" data-entry-options="${e.id}" aria-label="Options for ${esc(exerciseObj.name)}">${icon('more')}</button>
      </div>
      ${exerciseObj.note ? `<p class="exercise-note-banner">${icon('note', 14)}<span>${esc(exerciseObj.note)}</span></p>` : ''}
      ${group.length ? `<p class="note superset-note">Superset with ${esc(group.join(' + '))}</p>` : ''}
      ${weightSuggestion(e, exerciseObj)}
      <div class="set-grid set-head"><span>Set</span><span>${unit}</span><span>Reps</span><span>Done</span><span></span></div>
      ${e.sets.map((s, j) => {
        const pr = isSetPR(state.workouts, e.exerciseId, s);
        const prLabel = pr.weight && pr.e1rm ? 'New weight & est. 1RM record' : pr.weight ? 'New weight record' : pr.e1rm ? 'New est. 1RM record' : '';
        return `<div class="set-grid set-row ${s.done ? 'complete' : ''}">
          <button class="set-type${s.type === 'failure' ? ' failure' : ''}" data-set-type="${e.id}/${s.id}" aria-label="Set ${j + 1} type: ${s.type}">${setTypeLabel(s.type, j)}</button>
          <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="24" aria-label="${esc(exerciseObj.name)} set ${j + 1} weight in ${unit}" data-set="${e.id}/${s.id}/weight" value="${toDisplay(s.weight, unit)}" placeholder="—">
          <input type="number" inputmode="numeric" min="1" max="1000" step="1" aria-label="${esc(exerciseObj.name)} set ${j + 1} reps" data-set="${e.id}/${s.id}/reps" value="${s.reps ?? ''}" placeholder="—">
          <button class="check" data-complete="${e.id}/${s.id}" aria-label="${s.done ? 'Uncheck' : 'Complete'} ${esc(exerciseObj.name)} set ${j + 1}" aria-pressed="${s.done}">${icon('check')}</button>
          <button class="remove" data-remove-set="${e.id}/${s.id}" aria-label="Remove ${esc(exerciseObj.name)} set ${j + 1}">${icon('x')}</button>
          ${pr.any ? `<span class="pr-row-note">${icon('star', 12)} ${prLabel}</span>` : ''}
        </div>`;
      }).join('')}
      <div class="exercise-actions">
        <button class="text-link" data-add-set="${e.id}">${icon('plus')} Add set</button>
        <button class="text-link" data-drop="${e.id}">${icon('plus')} Drop set</button>
        <button class="quiet" data-pair="${e.id}">${icon('link', 14)} ${e.group ? 'Edit superset' : 'Superset'}</button>
      </div>
    </section>`;
  }

  function workout() {
    const w = state.draft;
    if (!w) return home();
    const completed = w.entries.flatMap(e => e.sets).filter(s => s.done).length;

    return `<div id="rest-timer" class="timer hidden">
      <span class="timer-meta">${icon('clock', 16)} Rest <strong id="rest-count"></strong></span>
      <div class="row"><button data-action="rest-plus">+30s</button><button data-action="rest-skip">Skip</button></div>
    </div>
    <div class="session-header">
      <p class="context-label">Active session</p>
      <span class="badge">${icon('clock', 14)} <span id="elapsed" aria-label="Workout elapsed time">${formatElapsed(w.started)}</span></span>
    </div>
    <input class="session-name" aria-label="Workout name" value="${esc(w.name)}" maxlength="120" data-field="name">
    <div class="session-stats">
      <span id="completed-count">${completed} ${completed === 1 ? 'set' : 'sets'} complete</span>
      <span>·</span>
      <span id="session-volume">${weight(volume(w))} ${unit} volume</span>
    </div>
    ${w.entries.map(exercise).join('')}
    ${!w.entries.length ? '<div class="empty"><h2>No exercises yet</h2><p>Add an exercise to begin logging sets.</p></div>' : ''}
    <button class="secondary wide" data-action="add-exercise">${icon('plus')} Add exercise</button>
    <label class="session-notes-label" for="session-notes">Session notes</label>
    <textarea id="session-notes" rows="2" maxlength="10000" placeholder="Notes on form, pace, or energy" data-field="notes">${esc(w.notes)}</textarea>
    <div class="session-footer">
      <button class="secondary" data-action="save-routine">Save as routine</button>
      <button class="primary" data-action="finish">Finish workout</button>
    </div>
    <details class="in-session-routines">
      <summary>Manage routines</summary>
      <button class="text-link" data-action="new-routine">${icon('plus')} New routine</button>
      ${state.routines.map(r => `<button class="routine-edit-row" data-edit-routine="${r.id}">${esc(r.name)} <span>Edit</span></button>`).join('')}
    </details>
    <button class="quiet danger wide" data-action="discard">Discard workout</button>`;
  }

  function history() {
    const ws = [...state.workouts]
      .filter(w => historyFilter === 'All' || w.entries.some(e => (ex(e.exerciseId)?.muscle || 'Other') === historyFilter))
      .sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
    const groups = ['All', ...new Set(state.workouts.flatMap(w => w.entries.map(e => ex(e.exerciseId)?.muscle || 'Other')))];

    return `<div class="page-header">
      <div>
        <h1>History</h1>
        <p class="page-subtitle numeric">${ws.length} ${historyFilter === 'All' ? 'saved' : 'matching'} ${ws.length === 1 ? 'session' : 'sessions'}</p>
      </div>
    </div>
    ${state.workouts.length ? `<div class="chips routine-filters" aria-label="Filter history by muscle group">${groups.map(g =>
      `<button data-history-filter="${esc(g)}" aria-pressed="${historyFilter === g}" class="${historyFilter === g ? 'active' : ''}">${esc(g)}</button>`
    ).join('')}</div>` : ''}
    ${!ws.length && state.workouts.length ? '<div class="empty"><p>No sessions for this muscle group yet. Choose another group above.</p></div>' : ws.length ? `<div class="history-list">${ws.map(w => `<button class="history-item" data-workout="${w.id}">
      <div class="history-date">${esc(longdate(w.started))}</div>
      <div class="row between">
        <div class="grow">
          <h3>${esc(w.name)}</h3>
          <small>${w.entries.length} ${w.entries.length === 1 ? 'exercise' : 'exercises'} · ${workingSets(w).length} sets · ${duration(w)} min</small>
          ${ratingBadge(w.rating)}
        </div>
        <span class="history-volume">${weight(volume(w))}<small> ${unit}</small></span>
      </div>
    </button>`).join('')}</div>` : '<div class="empty"><h2>No saved workouts yet</h2><p>Finish a workout to start building your history.</p><button class="secondary" data-nav="workout">Go to Workout</button></div>'}`;
  }

  function weeklyChartSection() {
    if (!state.workouts.length) return '';
    const weeks = weeklySeries(state, weeklyWindow);
    const values = weeks.map(w => weeklyMetric === 'sessions' ? w.sessions : w.volume);
    const maxVal = Math.max(...values, 1);
    const midVal = maxVal / 2;
    const height = 176, left = 54, right = 544, top = 16, bottom = 140;
    const spanX = right - left, spanY = bottom - top;
    const slot = spanX / weeks.length;
    const barW = Math.max(6, Math.min(28, slot * 0.64));

    let defaultIndex = weeks.length - 1;
    for (let i = weeks.length - 1; i >= 0; i--) {
      if (weeks[i].sessions > 0) { defaultIndex = i; break; }
    }

    const fmtWeek = w => {
      const valText = weeklyMetric === 'sessions'
        ? `${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}`
        : `${weight(w.volume)} ${unit}`;
      const metaText = `Week of ${date(w.start + 'T12:00:00')} · ${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'} · ${w.sets} sets · ${formatMinutesTotal(w.minutes)}`;
      return {valText, metaText};
    };

    const initial = fmtWeek(weeks[defaultIndex]);
    const formatTick = v => weeklyMetric === 'sessions' ? String(Math.round(v)) : weight(v);

    return `<div class="section-heading">
      <h2>Weekly trend</h2>
      <div class="mini-tabs" role="group" aria-label="Weekly window">${[6, 12, 24].map(n =>
        `<button data-weekly-window="${n}" aria-pressed="${weeklyWindow === n}" class="${weeklyWindow === n ? 'active' : ''}">${n}w</button>`
      ).join('')}</div>
    </div>
    <div class="panel">
      <div class="chart-controls">
        <span class="chart-title">${weeklyMetric === 'sessions' ? 'Sessions per week' : `Volume per week (${unit})`}</span>
        <div class="mini-tabs" role="group" aria-label="Weekly metric">${[
          ['volume', 'Volume'],
          ['sessions', 'Sessions']
        ].map(([k, l]) => `<button data-weekly-metric="${k}" aria-pressed="${weeklyMetric === k}" class="${weeklyMetric === k ? 'active' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="chart-readout" data-readout="weekly" aria-live="polite">
        <span class="chart-readout-value">${esc(initial.valText)}</span>
        <span class="chart-readout-meta">${esc(initial.metaText)}</span>
      </div>
      <svg class="chart chart-compact" data-chart="weekly" viewBox="0 0 560 ${height}" role="img" aria-label="Weekly ${weeklyMetric} over the last ${weeklyWindow} weeks">
        <line class="chart-grid" x1="${left}" y1="${top}" x2="${right}" y2="${top}"/>
        <text x="${left - 10}" y="${top + 4}" text-anchor="end" class="chart-label">${formatTick(maxVal)}</text>
        <line class="chart-grid" x1="${left}" y1="${top + spanY / 2}" x2="${right}" y2="${top + spanY / 2}"/>
        <text x="${left - 10}" y="${top + spanY / 2 + 4}" text-anchor="end" class="chart-label">${formatTick(midVal)}</text>
        <line class="chart-grid" x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}"/>
        <text x="${left - 10}" y="${bottom + 4}" text-anchor="end" class="chart-label">0</text>
        ${weeks.map((w, i) => {
          const val = values[i];
          const barH = val > 0 ? Math.max(4, (val / maxVal) * spanY) : 2;
          const slotX = left + i * slot;
          const x = slotX + (slot - barW) / 2;
          const y = bottom - barH;
          const info = fmtWeek(w);
          const selected = i === defaultIndex;
          return `<g class="week-bar-group${selected ? ' selected' : ''}" tabindex="0" role="button" data-week-bar="weekly" data-point-value="${esc(info.valText)}" data-point-meta="${esc(info.metaText)}" aria-label="${esc(info.valText + ' · ' + info.metaText)}">
            <rect x="${slotX.toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${spanY}" fill="transparent"/>
            <rect class="week-bar-rect" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2"/>
          </g>`;
        }).join('')}
        <text x="${left}" y="${height - 10}" class="chart-label">${date(weeks[0].start + 'T12:00:00')}</text>
        <text x="${right}" y="${height - 10}" text-anchor="end" class="chart-label">${date(weeks.at(-1).start + 'T12:00:00')}</text>
      </svg>
    </div>`;
  }

  function exerciseChart(id, cutoff, metricKey, limit) {
    const allSessions = [...state.workouts]
      .sort((a, b) => Date.parse(a.started) - Date.parse(b.started))
      .filter(w => limit > 0 || Date.parse(w.started) >= cutoff)
      .map(w => {
        const sets = w.entries.filter(e => e.exerciseId === id).flatMap(e => e.sets);
        if (metricKey === 'volume') {
          const valid = sets.filter(s => s.done && s.type !== 'warmup');
          if (!valid.length) return null;
          const vol = valid.reduce((sum, s) => sum + s.weight * s.reps, 0);
          return {v: vol, date: w.started, workoutName: w.name, detail: `${valid.length} working ${valid.length === 1 ? 'set' : 'sets'}`};
        }
        const working = sets.filter(s => s.done && isWorkingSetType(s.type));
        if (!working.length) return null;
        if (metricKey === 'e1rm') {
          const scored = working.map(s => ({s, e1rm: estimate1RM(s)})).filter(x => x.e1rm !== null);
          if (!scored.length) return null;
          const best = scored.reduce((a, b) => b.e1rm > a.e1rm ? b : a);
          return {v: best.e1rm, date: w.started, workoutName: w.name, detail: `${weight(best.s.weight)} × ${best.s.reps}`};
        }
        const best = working.reduce((a, b) => b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a);
        return {v: best.weight, date: w.started, workoutName: w.name, detail: `${weight(best.weight)} × ${best.reps}`};
      })
      .filter(Boolean);

    const sliced = limit > 0 ? allSessions.slice(-limit) : allSessions;

    if (!sliced.length) {
      const emptyMsg = metricKey === 'e1rm'
        ? 'No 1–12 rep working sets in this range.'
        : 'No working sets in this range.';
      return {svg: `<p class="empty">${emptyMsg}</p>`, peak: null, count: 0, total: allSessions.length};
    }

    const points = sliced.map((item, idx) => {
      const prev = idx > 0 ? sliced[idx - 1] : null;
      const diffDisplay = prev ? Math.round((toDisplay(item.v, unit) - toDisplay(prev.v, unit)) * 100) / 100 : null;
      const deltaStr = diffDisplay !== null && diffDisplay !== 0
        ? ` · ${diffDisplay > 0 ? '+' : ''}${num(diffDisplay)} ${unit}`
        : '';
      return {
        ...item,
        valueText: `${weight(item.v)} ${unit}`,
        metaText: `${date(item.date)} · ${item.workoutName} · ${item.detail}${deltaStr}`
      };
    });

    const peak = Math.max(...points.map(p => p.v));
    const labelMap = {weight: 'Heaviest working set', e1rm: 'Estimated 1RM', volume: 'Session volume'};
    const svg = interactiveLineChart({
      chartId: 'exercise',
      points,
      formatAxis: v => weight(v),
      ariaLabel: `${labelMap[metricKey]} over ${points.length} ${points.length === 1 ? 'session' : 'sessions'}. First ${weight(points[0].v)}, latest ${weight(points.at(-1).v)} ${unit}.`
    });
    return {svg, peak, count: points.length, total: allSessions.length};
  }

  function muscleBreakdown(cutoff) {
    const rows = muscleGroupStats(state, cutoff)
      .sort((a, b) => (muscleMetric === 'volume' ? b.volume - a.volume : b.sets - a.sets) || a.muscle.localeCompare(b.muscle));
    if (!rows.length) return '';
    const top = (muscleMetric === 'volume' ? rows[0].volume : rows[0].sets) || 1;
    return `<div class="section-heading">
      <h2>Muscle breakdown</h2>
      <div class="mini-tabs" role="group" aria-label="Muscle breakdown metric">${[
        ['sets', 'Sets'],
        ['volume', 'Volume']
      ].map(([k, l]) => `<button data-muscle-metric="${k}" aria-pressed="${muscleMetric === k}" class="${muscleMetric === k ? 'active' : ''}">${l}</button>`).join('')}</div>
    </div>
    <div class="panel">
      <div class="muscle-bars">${rows.map((row, index) => {
        const val = muscleMetric === 'volume' ? row.volume : row.sets;
        const pct = muscleMetric === 'volume' ? row.volumePct : row.setsPct;
        const readout = muscleMetric === 'volume'
          ? `<strong>${weight(row.volume)}</strong> ${unit}`
          : `<strong>${row.sets}</strong> · ${pct}%`;
        return `<div class="muscle-bar-row${index === 0 ? ' top' : ''}">
          <span class="muscle-bar-name">${esc(row.muscle)}</span>
          <div class="muscle-bar-track"><div class="muscle-bar-fill" style="width:${Math.max(4, Math.round((val / top) * 100))}%"></div></div>
          <span class="muscle-bar-count">${readout}</span>
        </div>`;
      }).join('')}</div>
    </div>`;
  }

  function recordsLedger() {
    const records = allRecords(state);
    if (!records.length) return '';
    const visible = showAllRecords ? records : records.slice(0, 6);
    return `<div class="section-heading">
      <h2>Personal records</h2>
      <span>${records.length} ${records.length === 1 ? 'exercise' : 'exercises'}</span>
    </div>
    <div class="panel">
      <div class="pr-ledger">${visible.map(r => `<button class="pr-row" data-history-ex="${r.exerciseId}">
        <span class="grow">
          <span class="pr-row-name">${esc(r.name)}</span>
          <span class="pr-row-sub">${esc(r.muscle)} · ${r.totalWorkingSets} sets${r.lastDate ? ' · ' + date(r.lastDate) : ''}</span>
        </span>
        <span class="pr-row-stats">
          <strong>${weight(r.weight)} ${unit}</strong>
          <small>${r.e1rm !== null ? `1RM ${weight(r.e1rm)} ${unit}` : `${r.reps} reps max`}</small>
        </span>
      </button>`).join('')}</div>
      ${records.length > 6 ? `<button class="text-link" data-action="toggle-records">${showAllRecords ? 'Show fewer' : `Show all ${records.length} exercises`}</button>` : ''}
    </div>`;
  }

  function bodyweightSection() {
    const entries = [...(state.bodyweight || [])].sort((a, b) => a.date.localeCompare(b.date));
    const latest = entries.at(-1);
    const prior = entries.length > 1 ? entries.at(-2) : null;
    const delta = latest && prior ? toDisplay(latest.weight, unit) - toDisplay(prior.weight, unit) : null;
    const deltaText = delta !== null
      ? `${delta > 0 ? '+' : ''}${num(Math.round(delta * 100) / 100)} ${unit} vs ${date(prior.date + 'T12:00:00')}`
      : latest ? `Logged ${date(latest.date + 'T12:00:00')}` : '';

    const bwPoints = entries.map((item, idx) => {
      const prev = idx > 0 ? entries[idx - 1] : null;
      const diff = prev ? Math.round((toDisplay(item.weight, unit) - toDisplay(prev.weight, unit)) * 100) / 100 : null;
      const diffStr = diff !== null && diff !== 0 ? ` · ${diff > 0 ? '+' : ''}${num(diff)} ${unit}` : '';
      return {
        v: item.weight,
        date: item.date + 'T12:00:00',
        valueText: `${weight(item.weight)} ${unit}`,
        metaText: `${date(item.date + 'T12:00:00')}${diffStr}`
      };
    });

    const bwChart = bwPoints.length >= 2
      ? interactiveLineChart({
          chartId: 'bodyweight',
          points: bwPoints,
          formatAxis: v => weight(v),
          ariaLabel: `Bodyweight trend over ${entries.length} entries. Latest ${weight(latest.weight)} ${unit}.`,
          compact: true
        })
      : '';

    return `<div class="section-heading">
      <h2>Bodyweight</h2>
      <div class="bw-actions">
        ${entries.length ? `<button class="text-link" data-action="export-bw-csv">${icon('download', 14)} CSV</button>` : ''}
        <button class="text-link" data-action="log-bodyweight">${icon('plus')} Log weight</button>
      </div>
    </div>
    <div class="panel">
      ${latest ? `<div class="bw-summary">
        <span class="bw-latest">${weight(latest.weight)} ${unit}</span>
        <span class="bw-delta">${esc(deltaText)}</span>
      </div>
      ${bwChart}
      <div class="bw-list">${[...entries].reverse().slice(0, 5).map(item => `<div class="bw-entry">
        <strong>${weight(item.weight)} ${unit}</strong>
        <span>${date(item.date + 'T12:00:00')}</span>
        <button class="remove" data-remove-bw="${item.id}" aria-label="Remove bodyweight entry on ${item.date}">${icon('x')}</button>
      </div>`).join('')}</div>` : '<p class="muted" style="margin:0">Track weigh-ins locally to see bodyweight trends alongside your lifts.</p>'}
    </div>`;
  }

  function progress() {
    const cutoff = period ? Date.now() - period * 864e5 : 0;
    const summary = periodSummary(state, period);
    const streaks = trainingStreaks(state);
    const ids = [...new Set(state.workouts.flatMap(w => w.entries.map(e => e.exerciseId)))];
    const activeEx = ids.includes(selectedExercise) ? selectedExercise : (ids[0] || '');
    const best = activeEx ? bestFor(state.workouts, activeEx) : null;
    const chartData = activeEx ? exerciseChart(activeEx, cutoff, chartMetric, chartLimit) : null;
    const metricTitles = {weight: `Heaviest working set (${unit})`, e1rm: `Estimated 1RM (${unit})`, volume: `Session volume (${unit})`};

    const pLabel = `vs prior ${period}d`;
    const volDelta = summary.deltas?.volumePct != null
      ? {delta: `${summary.deltas.volumePct > 0 ? '+' : ''}${summary.deltas.volumePct}% ${pLabel}`, tone: summary.deltas.volumePct > 0 ? 'up' : summary.deltas.volumePct < 0 ? 'down' : ''}
      : {};
    const sessDelta = summary.deltas?.sessionsDiff != null && summary.previous?.sessions > 0
      ? {delta: `${summary.deltas.sessionsDiff > 0 ? '+' : ''}${summary.deltas.sessionsDiff} ${pLabel}`, tone: summary.deltas.sessionsDiff > 0 ? 'up' : summary.deltas.sessionsDiff < 0 ? 'down' : ''}
      : {};
    const setsDelta = summary.deltas?.setsPct != null
      ? {delta: `${summary.deltas.setsPct > 0 ? '+' : ''}${summary.deltas.setsPct}% ${pLabel}`, tone: summary.deltas.setsPct > 0 ? 'up' : summary.deltas.setsPct < 0 ? 'down' : ''}
      : {};

    return `<div class="page-header">
      <h1>Progress</h1>
      <div class="header-actions">
        <button class="secondary" data-action="export-csv-modal">${icon('download', 16)} Export CSV</button>
        <button class="secondary" data-action="share-stats">${icon('share', 16)} Share</button>
      </div>
    </div>
    <div class="chips" aria-label="Statistics period">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All time']].map(([v, l]) =>
      `<button data-period="${v}" class="${period === v ? 'active' : ''}">${l}</button>`
    ).join('')}</div>
    <div class="metrics-panel">
      <div class="metrics">
        ${metric(weight(summary.current.volume), `Total volume (${unit})`, {lead: true, ...volDelta})}
        ${metric(summary.current.sessions, summary.current.sessions === 1 ? 'Session' : 'Sessions', sessDelta)}
        ${metric(summary.current.sets, 'Working sets', setsDelta)}
      </div>
      <div class="metrics-sub">
        <div class="metric-sub-item"><strong>${summary.current.avgMinutes ? `${summary.current.avgMinutes} min` : '—'}</strong><span>Avg session</span></div>
        <div class="metric-sub-item"><strong>${streaks.currentWeeks}w${streaks.bestWeeks > streaks.currentWeeks ? ` · best ${streaks.bestWeeks}w` : ''}</strong><span>Weekly streak</span></div>
        <div class="metric-sub-item"><strong>${summary.current.minutes ? formatMinutesTotal(summary.current.minutes) : '—'}</strong><span>Total time</span></div>
      </div>
    </div>
    ${weeklyChartSection()}
    ${muscleBreakdown(cutoff)}
    ${calendar()}
    <div class="section-heading"><h2>Exercise trends</h2><span>Tap any point to inspect</span></div>
    ${ids.length ? `<select aria-label="Exercise for progress" id="progress-exercise" class="progress-select">${ids.map(id =>
      `<option value="${id}" ${id === activeEx ? 'selected' : ''}>${esc(ex(id)?.name)}</option>`
    ).join('')}</select>
    <div class="panel">
      <div class="chart-tabs" role="tablist" aria-label="Chart metric">${[
        ['weight', 'Heaviest'],
        ['e1rm', 'Est. 1RM'],
        ['volume', 'Volume']
      ].map(([key, label]) => `<button role="tab" aria-selected="${chartMetric === key}" data-chart-metric="${key}" class="${chartMetric === key ? 'active' : ''}">${label}</button>`).join('')}</div>
      <div class="chart-controls">
        <p class="chart-title">${metricTitles[chartMetric]}${chartData.peak !== null ? ` · <span class="chart-peak">Peak ${weight(chartData.peak)}</span>` : ''}</p>
        <div class="mini-tabs" role="group" aria-label="Datapoints shown">${[
          [5, '5'],
          [10, '10'],
          [20, '20'],
          [0, 'Period']
        ].map(([n, l]) => `<button data-chart-limit="${n}" aria-pressed="${chartLimit === n}" class="${chartLimit === n ? 'active' : ''}">${l}</button>`).join('')}</div>
      </div>
      ${chartData.svg}
      <div class="metrics">
        ${metric(best.weight === null ? '—' : weight(best.weight), `Heaviest (${unit})`)}
        ${metric(best.e1rm === null ? '—' : weight(best.e1rm), `Est. 1RM (${unit})`)}
        ${metric(best.reps ?? '—', 'Most reps')}
      </div>
    </div>
    <button class="text-link" data-history-ex="${activeEx}">Full exercise history</button>
    <p class="note">Records use normal and failure working sets. Estimated 1RM uses the Epley formula for sets of 1–12 reps. Volume includes drop sets and excludes warmups; bodyweight counts as 0 added weight.</p>` : '<div class="empty"><h2>No workout data yet</h2><p>Finish a workout to see exercise trends and personal records.</p></div>'}
    ${recordsLedger()}
    ${bodyweightSection()}`;
  }

  function settings() {
    return `<h1>Settings</h1>
    <div class="appearance-settings">${appearanceControls(state.settings)}</div>
    <div class="setting">
      <label for="unit">Weight unit</label>
      <select id="unit">
        <option value="kg" ${unit === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
        <option value="lb" ${unit === 'lb' ? 'selected' : ''}>Pounds (lb)</option>
      </select>
      <p>Existing weights convert automatically.</p>
    </div>
    <div class="setting">
      <label class="suggestions-toggle" for="weight-suggestions"><span>Weight suggestions</span><input type="checkbox" id="weight-suggestions" ${state.settings.weightSuggestions !== false ? 'checked' : ''} aria-describedby="suggestions-help"></label>
      <p id="suggestions-help">Suggest a starting weight for 8–10 reps using your recent working sets. You choose whether to apply it. Calculated on this device, including offline.</p>
    </div>
    <div class="setting">
      <label for="rest">Default rest timer</label>
      <select id="rest">${[[0, 'Off'], [30, '30 seconds'], [60, '1 minute'], [90, '1 min 30 sec'], [120, '2 minutes'], [180, '3 minutes'], [300, '5 minutes']].map(([n, l]) =>
        `<option value="${n}" ${state.settings.rest === n ? 'selected' : ''}>${l}</option>`
      ).join('')}</select>
      <p>Starts when you complete a set unless overridden per exercise. Drop sets and alternating superset exercises keep you moving. The countdown resumes after screen lock; background alerts aren’t supported.</p>
    </div>
    <div class="setting">
      <label>Training days</label>
      <p>${state.settings.schedule.length ? state.settings.schedule.map(i => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]).join(', ') : 'No weekly schedule set.'} Missed days are counted from ${date(state.settings.trackingSince + 'T12:00:00')}. Changing your schedule applies from today.</p>
      <button class="secondary" data-action="schedule">Choose training days</button>
    </div>
    <div class="setting">
      <label>Local data & backups</label>
      <p>Workouts stay in this browser or installed app with no account or cloud database. Export a backup regularly—clearing website data or losing your phone can erase your history.</p>
      <div class="row">
        <button class="primary" data-action="backup">Export full backup</button>
        <button class="secondary" data-action="export-csv-modal">${icon('download', 16)} Export CSV</button>
        <button class="secondary" data-action="import">Restore backup</button>
      </div>
      <input id="import-file" type="file" accept="application/json,.json" hidden>
      <p class="numeric">${state.settings.lastBackup ? 'Last backup downloaded: ' + longdate(state.settings.lastBackup) : 'No backup exported yet.'} · ${num(new Blob([JSON.stringify(state)]).size / 1024)} KB stored</p>
      <button class="text-link" data-action="persist-storage">Request persistent storage</button>
    </div>
    <div class="setting">
      <label>Custom exercises</label>
      <p>Edit names or muscle groups while keeping existing sets, history, and records linked.</p>
      <button class="secondary" data-action="manage-exercises">Manage custom exercises</button>
    </div>
    <div class="setting">
      <label>Routines with friends</label>
      <p>Choose one, several, or all routines to share. Import adds routines alongside your own.</p>
      <div class="row">
        <button class="secondary" data-action="share-routines" ${state.routines.length ? '' : 'disabled'}>Share routines</button>
        <button class="secondary" data-action="import-routines">Import routines</button>
      </div>
    </div>
    <div class="setting">
      <label>App updates</label>
      <p>Gymnote checks for new versions when you open it or return online. Tap Update now when a version is ready. Your current workout is saved before the app reopens.</p>
      <p id="update-status" role="status">Checking for updates…</p>
      <button class="secondary" data-action="check-updates">Check for updates</button>
    </div>
    <div class="setting">
      <label>Offline access</label>
      <p id="offline-readiness">${offlineReady ? 'Ready on this device. Log workouts, use timers, view history, create share images, and import routines without a connection.' : 'Offline files are not ready yet. Connect once and tap Prepare offline access. Your workouts still save on this device.'}</p>
      <button class="secondary" data-action="prepare-offline">Prepare offline access</button>
      <p>Without a connection, save share images and routine files to send later. Sending through other apps may need internet.</p>
    </div>
    <div class="setting">
      <label>Install on iPhone</label>
      <p>Open this link in Safari, tap Share, then Add to Home Screen. If shown, keep Open as Web App enabled. ${offlineReady ? 'The app is ready for offline use on this device.' : 'Open once online and wait for the offline cache before using it without a connection.'}</p>
      <button class="secondary" data-action="share">${icon('share', 16)} Share app link</button>
    </div>
    <div class="setting">
      <label>Apple Health</label>
      <p>This web version cannot connect to Apple Health. HealthKit integration requires a native iPhone app.</p>
    </div>
    <p class="version-footer">Gymnote 3.0 · Local-only training log</p>`;
  }

  return {workout, history, progress, settings};
}
