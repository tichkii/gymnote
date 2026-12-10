import {icon} from './icons.mjs';

export const ratingLabels = ['Rough', 'Below par', 'Solid', 'Great', 'Excellent'];

export const ACCENT_PRESETS = [
  {id: 'red', name: 'Red', dark: '#d71921', light: '#c4141c'},
  {id: 'mono', name: 'Mono', dark: '#ffffff', light: '#0a0a0a'},
  {id: 'orange', name: 'Orange', dark: '#ff6a00', light: '#c24c00'},
  {id: 'lime', name: 'Lime', dark: '#c3f078', light: '#3d6110'},
  {id: 'blue', name: 'Cobalt', dark: '#6aa6ff', light: '#1f55b0'},
  {id: 'teal', name: 'Teal', dark: '#4fd1c5', light: '#0e7470'},
  {id: 'amber', name: 'Amber', dark: '#f0bd5e', light: '#855a08'},
  {id: 'rose', name: 'Rose', dark: '#f28fb1', light: '#9e2d5c'}
];

export function resolveAccentHex(accent, appearance = 'amoled') {
  if (typeof accent === 'string' && /^#[0-9a-f]{6}$/i.test(accent)) return accent.toLowerCase();
  const preset = ACCENT_PRESETS.find(p => p.id === accent) || ACCENT_PRESETS[0];
  return appearance === 'light' ? preset.light : preset.dark;
}

function contrastInk(hex) {
  const clean = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.36 ? '#090909' : '#ffffff';
}

export function ratingControls(value, target) {
  return `<fieldset class="rating-field">
    <legend>How was your workout?</legend>
    <p class="help">Optional session rating. Editable later in history.</p>
    <div class="rating-options">${ratingLabels.map((label, i) => `<button type="button" data-rating="${i + 1}" data-rating-target="${target}" aria-label="${i + 1} out of 5 — ${label}" aria-pressed="${value === i + 1}" class="${value === i + 1 ? 'selected' : ''}"><span>${i + 1}</span><small>${label}</small></button>`).join('')}</div>
    <button class="text-link" data-rating="clear" data-rating-target="${target}">${value ? 'Clear rating' : 'Leave unrated'}</button>
  </fieldset>`;
}

export function ratingBadge(value) {
  return value ? `<span class="rating-badge" aria-label="Workout rating ${value} out of 5">${icon('star', 14)} ${value}/5 · ${ratingLabels[value - 1]}</span>` : '';
}

export function applyAppearance(p) {
  const root = document.documentElement;
  const appearance = p.appearance || 'amoled';
  const hex = resolveAccentHex(p.accent, appearance);
  root.dataset.appearance = appearance;
  root.dataset.font = p.font || 'space';
  root.dataset.radius = p.radius || 'sharp';
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--on-accent', contrastInk(hex));
  const themeColor = appearance === 'amoled' ? '#000000' : appearance === 'light' ? '#f4f4f1' : '#0e0f10';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor);
}

export function appearanceControls(p) {
  const appearance = p.appearance || 'amoled';
  const radius = p.radius || 'sharp';
  const currentHex = resolveAccentHex(p.accent, appearance);
  const isCustomHex = typeof p.accent === 'string' && /^#[0-9a-f]{6}$/i.test(p.accent);

  return `<fieldset class="preference-field">
    <legend>Theme</legend>
    <div class="segmented segmented-3">${[
      ['amoled', 'AMOLED', 'contrast'],
      ['dark', 'Dark', 'moon'],
      ['light', 'Light', 'sun']
    ].map(([id, name, glyph]) => `<button data-pref="appearance" data-value="${id}" aria-pressed="${appearance === id}" class="${appearance === id ? 'selected' : ''}">${icon(glyph, 16)} ${name}</button>`).join('')}</div>
  </fieldset>
  <fieldset class="preference-field">
    <legend>Accent color</legend>
    <div class="palette">${ACCENT_PRESETS.map(preset => {
      const swatchColor = appearance === 'light' ? preset.light : preset.dark;
      const selected = p.accent === preset.id;
      return `<button data-pref="accent" data-value="${preset.id}" aria-label="${preset.name} accent" aria-pressed="${selected}" class="swatch ${selected ? 'selected' : ''}"><i style="background:${swatchColor}" aria-hidden="true"></i><span>${preset.name}</span>${selected ? `<b aria-hidden="true">${icon('check', 12)}</b>` : ''}</button>`;
    }).join('')}</div>
    <label class="custom-accent-row" for="custom-accent-color">
      <span class="custom-accent-meta">
        <strong>Custom color</strong>
        <small class="numeric">${isCustomHex ? currentHex.toUpperCase() : 'Pick any hex'}</small>
      </span>
      <input type="color" id="custom-accent-color" data-pref="accent" value="${currentHex}" aria-label="Choose custom accent color">
    </label>
  </fieldset>
  <fieldset class="preference-field">
    <legend>Typography</legend>
    <div class="font-options font-options-3">${[
      ['space', 'Space Grotesk', 'Geometric'],
      ['manrope', 'Manrope', 'Minimal'],
      ['mono', 'Mono', 'Technical']
    ].map(([id, name, desc]) => `<button data-pref="font" data-value="${id}" aria-pressed="${p.font === id}" class="font-card ${id} ${p.font === id ? 'selected' : ''}"><span class="font-sample">01</span><strong>${name}</strong><small>${desc}</small></button>`).join('')}</div>
  </fieldset>
  <fieldset class="preference-field">
    <legend>Corner geometry</legend>
    <div class="segmented segmented-3">${[
      ['sharp', 'Sharp'],
      ['standard', 'Standard'],
      ['rounded', 'Rounded']
    ].map(([id, name]) => `<button data-pref="radius" data-value="${id}" aria-pressed="${radius === id}" class="${radius === id ? 'selected' : ''}">${name}</button>`).join('')}</div>
  </fieldset>`;
}

export function setupView(p) {
  return `<section class="onboarding">
    <p class="context-label">First-time setup</p>
    <h1>Set up Gymnote</h1>
    <p class="muted">Configure your defaults. Everything can be changed later in Settings.</p>
    <div class="setup-basics">
      <label for="setup-unit">Weight unit<select id="setup-unit" data-pref="unit"><option value="kg" ${p.unit === 'kg' ? 'selected' : ''}>Kilograms (kg)</option><option value="lb" ${p.unit === 'lb' ? 'selected' : ''}>Pounds (lb)</option></select></label>
      <label for="setup-rest">Rest between sets<select id="setup-rest" data-pref="rest">${[[0, 'Off'], [30, '30 seconds'], [60, '1 minute'], [90, '90 seconds'], [120, '2 minutes'], [180, '3 minutes'], [300, '5 minutes']].map(([n, label]) => `<option value="${n}" ${p.rest === n ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    </div>
    ${appearanceControls(p)}
    <fieldset class="preference-field">
      <legend>Usual training days <span class="muted">· optional</span></legend>
      <div class="day-options">${[1, 2, 3, 4, 5, 6, 0].map(i => `<button data-setup-day="${i}" aria-label="${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]}" aria-pressed="${p.schedule.includes(i)}" class="${p.schedule.includes(i) ? 'selected' : ''}">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][i]}</button>`).join('')}</div>
      <p class="help">Used to distinguish planned days from rest days on your activity calendar.</p>
    </fieldset>
    <button class="primary wide" data-action="complete-setup">Start using Gymnote</button>
    <button class="text-link wide" data-action="import">Already have a backup? Restore it</button>
    <input id="import-file" type="file" accept="application/json,.json" hidden>
    <p class="setup-privacy">Saved locally on this device · No account required</p>
  </section>`;
}
