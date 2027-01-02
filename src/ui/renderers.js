// Modular DOM renderers for Bake Planner and Configuration views.

import {
  buildEditableTrayPlanFromIngredients,
  computeFermentationFactors,
  formatClock,
  formatDateTimeShort,
  formatDuration,
  formatWeight,
  getDayOffsetLabel,
  parseLocalDateTime,
} from '../engine/calculator.js';
import {
  formatPacificDateTimeWithTz,
  formatPacificPrettyDateKey,
  formatPacificShortDate,
  getPacificDateKey,
  getPacificTzLabel,
  splitDateTimeForSmartInput,
} from '../engine/time.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const SCALING_LABELS = {
  fixed: 'Fixed duration',
  linear_total: 'Linear (total breads)',
  linear_filled: 'Linear (filled breads)',
  linear_cream: 'Linear (cream breads)',
  per_oven_round: 'Per oven round',
  per_mixer_batch: 'Per mixer batch',
};

const ANCHOR_LABELS = {
  dough_chain: 'Main Sequential Chain',
  before_bake: 'Parallel · During Final Proof (end at Bake)',
  before_fill: 'Parallel · End at Filling',
};

const TRACK_LABELS = {
  dough: 'Dough & Proof',
  oven: 'Oven',
  filling: 'Cream & Filling',
  packing: 'Packing',
};

export function renderPlannerView(state, ing, schedule, uiLocal, context = {}) {
  const { daysList = [], viewingDay = null, masterState = state } = context;
  const isReadOnly = Boolean(viewingDay);

  return `
    ${renderBakeDayBar(state, masterState, daysList, viewingDay, uiLocal)}
    ${viewingDay ? renderHistoricalBanner(viewingDay, masterState, state.ui.showRecipeRef) : ''}
    ${renderNotesCard(state, masterState, isReadOnly)}
    ${renderControlsCard(state, ing, schedule, isReadOnly)}
    ${renderFlavorMenuCard(state, isReadOnly)}
    ${renderBoxesPlannerCard(state, ing, schedule, isReadOnly, uiLocal)}
    ${
      ing.totalBreads <= 0
        ? `<section class="card empty-state">
             <h3>Add boxes to plan your bake</h3>
             <p>Pick today's flavors above, then tap <strong>+ Box of 4</strong> or <strong>+ Box of 6</strong> to calculate ingredients and a parallel baking timeline.</p>
           </section>`
        : `<div class="workspace-grid">
             ${renderScheduleCard(state, ing, schedule, isReadOnly)}
             ${renderIngredientsCard(state, ing, uiLocal, isReadOnly)}
           </div>`
    }
  `;
}

function formatDayDatePretty(dateKey) {
  return formatPacificPrettyDateKey(dateKey);
}

function renderBakeDayBar(effectiveState, masterState, daysList, viewingDay, uiLocal) {
  const currentSelectedDate = viewingDay ? viewingDay.date : masterState.bakeDate;

  // Ensure active day always appears in the switcher options
  const mergedDays = [...daysList];
  if (!mergedDays.some((d) => d.date === masterState.bakeDate)) {
    mergedDays.unshift({
      date: masterState.bakeDate,
      label: masterState.dayLabel || '',
      boxCount: (masterState.boxes || []).length,
      totalBreads: 0,
      locked: Boolean(masterState.dayLocked),
    });
  }

  const dayOptions = mergedDays
    .map((d) => {
      const isActive = d.date === masterState.bakeDate;
      const lbl = d.label ? ` · ${d.label}` : '';
      const status = isActive ? ' (Active)' : d.locked ? ' (Archived)' : ' (Saved)';
      const stats = `${d.totalBreads} breads · ${d.boxCount} ${d.boxCount === 1 ? 'box' : 'boxes'}`;
      return `<option value="${escapeHtml(d.date)}" ${d.date === currentSelectedDate ? 'selected' : ''}>${escapeHtml(d.date)}${escapeHtml(lbl)} — ${stats}${status}</option>`;
    })
    .join('');

  const todayKey = getPacificDateKey(0);
  const todayExists =
    masterState.bakeDate === todayKey || mergedDays.some((d) => d.date === todayKey);
  const defaultNewDate = todayExists ? getPacificDateKey(1) : todayKey;

  const newDayFormHtml = uiLocal.showNewDayForm
    ? `<div class="new-day-form">
         <span class="control-label">New Bake Day:</span>
         <label class="mini-field" title="Choose the date for the new bake day">
           Date
           <input type="date" id="new-day-date" class="input input-sm" style="border:none; padding:2px 4px; background:transparent;" value="${escapeHtml(uiLocal.newDayDate || defaultNewDate)}" />
         </label>
         <input type="text" id="new-day-label" class="input input-sm" style="min-width:190px;" placeholder="Label (e.g. Saturday Drop)" value="${escapeHtml(uiLocal.newDayLabel || '')}" />
         <button class="btn btn-primary btn-xs" data-action="confirm-new-day">${uiLocal.cloneSourceDate ? 'Clone to Day' : 'Start New Day'}</button>
         <button class="btn btn-ghost btn-xs" data-action="cancel-new-day">Cancel</button>
       </div>`
    : '';

  return `
    <section class="card day-bar no-print" style="display:block;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
        <div class="day-bar-left">
          <span class="control-label">Bake Day</span>
          <select class="select input-sm" data-action="select-bake-day" aria-label="Select bake day">
            ${dayOptions}
          </select>
          ${
            !viewingDay
              ? `<label class="mini-field" title="Change this active bake day's date">
                   Date
                   <input
                     type="date"
                     class="input input-sm"
                     style="border:none; padding:2px 4px; background:transparent;"
                     data-action="change-bake-date"
                     value="${escapeHtml(masterState.bakeDate)}"
                     aria-label="Change active bake day date"
                   />
                 </label>
                 <input
                   type="text"
                   class="input input-sm"
                   style="width:180px;"
                   data-action="set-day-label"
                   value="${escapeHtml(masterState.dayLabel || '')}"
                   placeholder="Day label (optional)"
                   aria-label="Bake day label"
                 />`
              : `<span class="pill pill-purple">Historical View</span>`
          }
        </div>

        <div class="day-bar-right">
          ${
            !viewingDay
              ? `<button class="btn btn-secondary btn-xs" data-action="save-day-snapshot" title="Save this day and snapshot its current recipes to disk">
                   Save Day Snapshot
                 </button>`
              : `<button class="btn btn-secondary btn-xs" data-action="return-active-day">
                   ← Back to Active Day (${escapeHtml(masterState.bakeDate)})
                 </button>`
          }
          <button class="btn btn-primary btn-xs" data-action="open-new-day-form">+ New Bake Day</button>
        </div>
      </div>
      ${newDayFormHtml}
    </section>
  `;
}

function renderHistoricalBanner(viewingDay, masterState, showRecipeRef) {
  const prettyDate = formatDayDatePretty(viewingDay.date);
  const savedTime = viewingDay.savedAt ? formatPacificDateTimeWithTz(viewingDay.savedAt) : '';

  return `
    <section class="history-banner">
      <div class="history-banner-top">
        <div>
          <div class="history-banner-title">
            Historical Bake Day · ${escapeHtml(prettyDate)}${viewingDay.label ? ` — ${escapeHtml(viewingDay.label)}` : ''}
          </div>
          <div class="history-banner-sub">
            Read-only snapshot${savedTime ? ` (saved ${escapeHtml(savedTime)})` : ''}. Ingredients and schedule below use the exact recipes &amp; timings from this day, even if your master recipes have since changed.
          </div>
        </div>
        <div class="inline-fields no-print" style="margin-top:0;">
          <button class="btn btn-secondary btn-xs" data-action="toggle-recipe-ref">
            ${showRecipeRef ? 'Hide Day\'s Recipe Reference' : 'View Day\'s Recipe Reference'}
          </button>
          <button class="btn btn-secondary btn-xs" data-action="clone-historical-day" data-date="${escapeHtml(viewingDay.date)}">
            Clone to New Day
          </button>
          <button class="btn btn-secondary btn-xs" data-action="activate-historical-day">
            Re-open &amp; Edit
          </button>
          <button class="btn btn-danger btn-xs" data-action="delete-historical-day" data-date="${escapeHtml(viewingDay.date)}">
            Delete Day
          </button>
        </div>
      </div>

      ${showRecipeRef ? renderHistoricalRecipeReference(viewingDay, masterState) : ''}
    </section>
  `;
}

function renderHistoricalRecipeReference(viewingDay, masterState) {
  const snap = viewingDay.recipeSnapshot;
  if (!snap) {
    return `<div class="recipe-ref-card"><span class="field-help">No recipe snapshot was attached to this record.</span></div>`;
  }

  const snapDough = snap.doughRecipe || {};
  const curDough = masterState.doughRecipe || {};
  const curDoughMap = new Map((curDough.ingredients || []).map((i) => [i.id, i]));

  const doughListHtml = (snapDough.ingredients || [])
    .map((ing) => {
      const cur = curDoughMap.get(ing.id);
      const changed = cur && Number(cur.gramsPerBase) !== Number(ing.gramsPerBase);
      return `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 0; border-bottom:1px dashed #e9dfd2;">
        <span>${escapeHtml(ing.name)}</span>
        <span style="font-family:var(--font-mono); font-weight:600;">
          ${ing.gramsPerBase}g${changed ? `<span class="diff-badge">now ${cur.gramsPerBase}g</span>` : ''}
        </span>
      </div>`;
    })
    .join('');

  const butterChanged = Number(curDough.saltedButterPerBread) !== Number(snapDough.saltedButterPerBread);

  // Flavors used on this day (plus all snap flavors)
  const usedIds = new Set();
  for (const b of viewingDay.boxes || []) {
    for (const [fid, qty] of Object.entries(b.items || {})) {
      if ((Number(qty) || 0) > 0) usedIds.add(fid);
    }
  }
  const curFlavMap = new Map((masterState.flavors || []).map((f) => [f.id, f]));

  const flavorListHtml = (snap.flavors || [])
    .filter((f) => usedIds.has(f.id) || (viewingDay.enabledFlavorIds || []).includes(f.id))
    .map((f) => {
      const curF = curFlavMap.get(f.id);
      const ingParts = (f.ingredients || [])
        .filter((i) => (Number(i.gramsPerBread) || 0) > 0)
        .map((i) => {
          const curIng = curF?.ingredients?.find((ci) => ci.name.toLowerCase() === i.name.toLowerCase());
          const changed = curIng && Number(curIng.gramsPerBread) !== Number(i.gramsPerBread);
          return `${escapeHtml(i.name)}: <strong>${i.gramsPerBread}${escapeHtml(i.unit || 'g')}</strong>${
            changed ? `<span class="diff-badge">now ${curIng.gramsPerBread}g</span>` : ''
          }`;
        });
      return `<div style="padding:5px 0; border-bottom:1px dashed #e9dfd2;">
        <div style="font-weight:700; display:flex; align-items:center; gap:6px;">
          <span class="flavor-dot" style="background:${escapeHtml(f.accent)}; width:8px; height:8px;"></span>
          ${escapeHtml(f.name)}
          ${!curF ? `<span class="diff-badge">removed from master</span>` : ''}
        </div>
        <div style="font-size:12px; color:var(--ink-secondary); margin-top:2px;">
          ${ingParts.length > 0 ? ingParts.join(' · ') : 'Plain (no filling)'}
        </div>
      </div>`;
    })
    .join('');

  const snapSteps = snap.steps || [];
  const curStepMap = new Map((masterState.steps || []).map((s) => [s.id, s]));
  const stepListHtml = snapSteps
    .map((s) => {
      const curS = curStepMap.get(s.id);
      const changed = curS && Number(curS.baseMinutes) !== Number(s.baseMinutes);
      return `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 0; border-bottom:1px dashed #e9dfd2;">
        <span>${escapeHtml(s.name)}</span>
        <span style="font-family:var(--font-mono); font-weight:600;">
          ${s.baseMinutes}m${changed ? `<span class="diff-badge">now ${curS.baseMinutes}m</span>` : ''}
        </span>
      </div>`;
    })
    .join('');

  return `
    <div class="recipe-ref-card">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <strong style="font-size:14px; color:#3d2466;">Recipe &amp; Timing Snapshot for ${escapeHtml(viewingDay.date)}</strong>
        <span class="field-help">Amber badges highlight anything changed in your current master recipes since this bake.</span>
      </div>
      <div class="recipe-ref-grid">
        <div class="recipe-ref-box">
          <h4>Base Dough (per ${snapDough.baseBatchSize || 8} breads)</h4>
          ${doughListHtml}
          <div style="display:flex; justify-content:space-between; gap:8px; padding-top:6px; font-weight:700;">
            <span>Salted Butter Core / bread</span>
            <span style="font-family:var(--font-mono);">
              ${snapDough.saltedButterPerBread}g${butterChanged ? `<span class="diff-badge">now ${curDough.saltedButterPerBread}g</span>` : ''}
            </span>
          </div>
        </div>

        <div class="recipe-ref-box">
          <h4>Day's Flavors (per bread)</h4>
          ${flavorListHtml || '<span class="field-help">No flavors recorded.</span>'}
        </div>

        <div class="recipe-ref-box">
          <h4>Step Timings &amp; Equipment</h4>
          <div style="font-size:12px; color:var(--ink-secondary); margin-bottom:6px;">
            Trays: <strong>${(snap.equipment?.traySizes || [9, 12]).join(', ')}</strong> · Bake: <strong>${snap.equipment?.bakeTempF || 400}°F</strong> · Baseline: <strong>${snap.equipment?.referenceTempF || 73}°F / ${snap.equipment?.referenceHumidityPct ?? 73}% RH</strong>
          </div>
          ${stepListHtml}
        </div>
      </div>
    </div>
  `;
}

function renderFlavorMenuCard(state, isReadOnly) {
  const enabledSet = new Set(Array.isArray(state.enabledFlavorIds) ? state.enabledFlavorIds : state.flavors.map((f) => f.id));
  const enabledCount = state.flavors.filter((f) => enabledSet.has(f.id)).length;

  const chipsHtml = state.flavors
    .map((f) => {
      const on = enabledSet.has(f.id);
      return `
        <button
          class="menu-flavor-chip ${on ? 'is-enabled' : ''}"
          data-action="toggle-day-flavor"
          data-flavor-id="${escapeHtml(f.id)}"
          aria-pressed="${on}"
          ${isReadOnly ? 'disabled' : ''}
        >
          <span class="flavor-dot" style="background:${escapeHtml(f.accent)}; width:9px; height:9px;"></span>
          ${on ? '✓ ' : ''}${escapeHtml(f.name)}
        </button>
      `;
    })
    .join('');

  const collapsed = Boolean(state.ui?.menuCollapsed);

  return `
    <section class="card no-print" style="padding:15px 20px;">
      <div class="card-header" style="${collapsed ? 'margin-bottom:0;' : 'margin-bottom:10px;'}">
        <div>
          <h2 class="card-title" style="font-size:16.5px;">Day's Flavor Menu <span class="pill" style="margin-left:6px;">${enabledCount} of ${state.flavors.length} shown</span></h2>
          ${
            collapsed
              ? ''
              : `<p class="card-subtitle">Pick the flavors offered for this bake day — unselected flavors stay hidden inside order boxes.</p>`
          }
        </div>
        <div class="preset-row">
          <button
            type="button"
            class="btn btn-secondary btn-xs"
            data-action="toggle-section-collapse"
            data-section="menuCollapsed"
            aria-expanded="${!collapsed}"
          >${collapsed ? '▸ Show menu' : '▾ Fold menu'}</button>
          ${
            !isReadOnly && !collapsed
              ? `<button class="btn btn-ghost btn-xs" data-action="menu-select-all">Show All</button>
                 <button class="btn btn-ghost btn-xs" data-action="menu-select-configured">Configured Only</button>`
              : ''
          }
        </div>
      </div>
      ${collapsed ? '' : `<div class="menu-picker-bar">${chipsHtml}</div>`}
    </section>
  `;
}

function renderSmartDateTimeControl({ dateTimeValue, targetKind, boxId = '', disabled = false }) {
  const parts = splitDateTimeForSmartInput(dateTimeValue);
  const dis = disabled ? 'disabled' : '';
  const dataId = boxId ? `data-box-id="${escapeHtml(boxId)}"` : '';
  return `
    <div class="smart-dt-group">
      <input
        type="date"
        class="smart-date-input"
        data-action="smart-date-change"
        data-kind="${escapeHtml(targetKind)}"
        ${dataId}
        value="${escapeHtml(parts.date)}"
        aria-label="Pickup date"
        ${dis}
      />
      <div class="smart-time-wrap" title="Type 4 digits like 0730 or 1730, or 730a / 530p">
        <input
          type="text"
          inputmode="text"
          maxlength="10"
          class="smart-time-input"
          data-action="smart-time-change"
          data-smart-time="true"
          data-kind="${escapeHtml(targetKind)}"
          data-meridiem="${parts.meridiem}"
          ${dataId}
          value="${escapeHtml(parts.time12)}"
          placeholder="05:00"
          aria-label="Pickup time (e.g. 0730)"
          ${dis}
        />
        <div class="ampm-toggle" role="group" aria-label="AM or PM">
          <button type="button" class="ampm-btn ${parts.meridiem === 'AM' ? 'is-active' : ''}" data-action="smart-ampm-toggle" data-kind="${escapeHtml(targetKind)}" data-meridiem="AM" ${dataId} ${dis}>AM</button>
          <button type="button" class="ampm-btn ${parts.meridiem === 'PM' ? 'is-active' : ''}" data-action="smart-ampm-toggle" data-kind="${escapeHtml(targetKind)}" data-meridiem="PM" ${dataId} ${dis}>PM</button>
        </div>
      </div>
    </div>
  `;
}

function renderControlsCard(state, ing, schedule, isReadOnly) {
  const { fermentation, equipment, targetFinish } = state;
  const isOvernight = fermentation.mode === 'overnight';
  const activeSizes = Array.isArray(equipment.traySizes) ? equipment.traySizes : [9, 12];
  const displaySizes = Array.from(new Set([9, 12, ...activeSizes])).sort((a, b) => a - b);
  const autoFill = equipment.autoFillTrays !== false;
  const tp = ing.trayPlan;
  const dis = isReadOnly ? 'disabled' : '';

  const traySummaryText = schedule.empty
    ? 'Add boxes to optimize tray spacing'
    : tp.bufferBreads > 0
    ? `${tp.trayCount} full ${tp.trayCount === 1 ? 'tray' : 'trays'} (${tp.layoutLabel}) · +${tp.bufferBreads} buffer → ${tp.totalBakedBreads} baked`
    : `${tp.trayCount} ${tp.allTraysFull ? 'full ' : ''}${tp.trayCount === 1 ? 'tray' : 'trays'} (${tp.layoutLabel}) · ${schedule.ovenRounds} oven ${schedule.ovenRounds === 1 ? 'round' : 'rounds'}`;

  const collapsed = Boolean(state.ui?.controlsCollapsed);
  const defaultPickupClock = formatClock(parseLocalDateTime(targetFinish).getTime());
  const sealedBox = fermentation.sealedProofBox !== false;
  const modeLabel =
    fermentation.mode === 'overnight'
      ? 'Overnight (Room Temp)'
      : fermentation.mode === 'custom'
      ? 'Custom'
      : 'Same-Day';
  const fermentSummary = `${modeLabel} · ${fermentation.yeastPercent}% yeast · ${fermentation.ambientTempF}°F · ${sealedBox ? 'Sealed box' : `${fermentation.ambientHumidityPct ?? 73}% RH open`}`;

  const bulkDef = state.steps.find((s) => s.id === 'bulk_rise');
  const proofDef = state.steps.find((s) => s.id === 'final_proof');
  const baseBulkMins = Math.max(0, Number(bulkDef?.baseMinutes) || 60);
  const baseProofMins = Math.max(0, Number(proofDef?.baseMinutes) || 150);
  let computedProofMins = baseProofMins;
  let fermentPreviewHtml = '';
  if (fermentation.autoAdjustProof) {
    const fProof = computeFermentationFactors({
      ambientTempF: fermentation.ambientTempF,
      refTempF: equipment.referenceTempF || 73,
      ambientHumidityPct: fermentation.ambientHumidityPct ?? 73,
      refHumidityPct: equipment.referenceHumidityPct ?? 73,
      yeastPercent: fermentation.yeastPercent,
      isCovered: false,
      sealedProofBox: sealedBox,
    });
    const fBulk = computeFermentationFactors({
      ambientTempF: fermentation.ambientTempF,
      refTempF: equipment.referenceTempF || 73,
      ambientHumidityPct: fermentation.ambientHumidityPct ?? 73,
      refHumidityPct: equipment.referenceHumidityPct ?? 73,
      yeastPercent: fermentation.yeastPercent,
      isCovered: true,
      sealedProofBox: sealedBox,
    });
    const adjProof = Math.max(Number(proofDef?.minMinutes) || 30, Math.round(baseProofMins * fProof.timeMultiplier));
    computedProofMins = adjProof;
    const adjBulk = isOvernight
      ? baseBulkMins
      : Math.max(Number(bulkDef?.minMinutes) || 15, Math.round(baseBulkMins * fBulk.timeMultiplier));
    const modeHint = sealedBox
      ? `Sealed box (~${fProof.effectiveHumidityPct}% RH, no skinning)`
      : `Open air (${fermentation.ambientHumidityPct ?? 73}% RH → ${fProof.effectiveTempF.toFixed(1)}°F eff.)`;
    const proofLabel = isOvernight ? 'Overnight Proof' : 'Final Proof';
    fermentPreviewHtml = `<span class="field-help">${modeHint} · Q10=2.2: Bulk <strong>${formatDuration(adjBulk)}</strong> · ${proofLabel} <strong>${formatDuration(adjProof)}</strong></span>`;
  } else {
    computedProofMins = isOvernight
      ? Math.max(60, Math.round((Number(fermentation.overnightChillHours) || 10) * 60))
      : baseProofMins;
    const fixedProofStr = isOvernight
      ? `${fermentation.overnightChillHours || 10}h manual overnight`
      : `Final Proof ${formatDuration(baseProofMins)}`;
    fermentPreviewHtml = `<span class="field-help" style="color:var(--warning);">Auto-scale is off (fixed Bulk ${formatDuration(baseBulkMins)} · ${fixedProofStr}) — check <strong>Auto-scale proof</strong> or edit temp/humidity/yeast to scale.</span>`;
  }

  const yeastIng = ing.doughIngredients.find((i) => i.role === 'yeast');
  const yeastTooltip = yeastIng
    ? `Currently ${fermentation.yeastPercent}% of standard yeast (${formatWeight(yeastIng.grams, state.ui.rounding)} g vs ${formatWeight(yeastIng.standardGrams, state.ui.rounding)} g std)`
    : `Currently ${fermentation.yeastPercent}% of standard yeast recipe`;
  const roomTooltip = `Kitchen / proofing box temperature (currently ${fermentation.ambientTempF}°F with ${fermentation.yeastPercent}% yeast → ${formatDuration(computedProofMins)} ${isOvernight ? 'overnight' : 'final'} proof)`;

  return `
    <section class="card no-print">
      <div class="card-header" style="${collapsed ? 'margin-bottom:0;' : 'margin-bottom:14px;'}">
        <div>
          <h2 class="card-title" style="font-size:16.5px;">Bake Settings</h2>
          ${
            collapsed
              ? `<div class="batch-summary-pills" style="margin-top:6px;">
                   <span class="pill pill-accent">Default: ${escapeHtml(defaultPickupClock)} PST</span>
                   <span class="pill">${escapeHtml(fermentSummary)}</span>
                   <span class="pill">${escapeHtml(traySummaryText)}</span>
                 </div>`
              : ''
          }
        </div>
        <div class="preset-row">
          <button
            type="button"
            class="btn btn-secondary btn-xs"
            data-action="toggle-section-collapse"
            data-section="controlsCollapsed"
            aria-expanded="${!collapsed}"
          >${collapsed ? '▸ Show settings' : '▾ Fold settings'}</button>
        </div>
      </div>
      ${
        collapsed
          ? ''
          : `<div class="controls-grid">
        <div class="control-group">
          <span class="control-label">Default Pickup Time (PST)</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${renderSmartDateTimeControl({
              dateTimeValue: targetFinish,
              targetKind: 'default',
              disabled: isReadOnly,
            })}
            ${
              !isReadOnly
                ? `<button
                     class="btn btn-secondary btn-xs"
                     data-action="apply-default-time-all"
                     title="Set every box's pickup time to this date & time"
                   >Apply to all</button>`
                : ''
            }
          </div>
          <span class="field-help">Type straight through like <code>0730</code> → <code>07:30</code> (or <code>1730</code> / <code>730a</code>).</span>
        </div>

        <div class="control-group">
          <span class="control-label">Fermentation &amp; Yeast</span>
          <div class="segmented" role="group" aria-label="Fermentation mode">
            <button class="seg-btn ${fermentation.mode === 'same_day' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="same_day" title="Preset: Same-day bake with 100% yeast" ${dis}>
              Same-Day (100%)
            </button>
            <button class="seg-btn ${fermentation.mode === 'overnight' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="overnight" title="Preset: Overnight room-temp proof (25% yeast default)" ${dis}>
              Overnight (${isOvernight ? fermentation.yeastPercent : 25}%)
            </button>
            <button class="seg-btn ${fermentation.mode === 'custom' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="custom" title="Custom same-day fermentation settings" ${dis}>
              Custom${fermentation.mode === 'custom' ? ` (${fermentation.yeastPercent}%)` : ''}
            </button>
          </div>

          <div class="inline-fields">
            <label class="mini-field" title="${escapeHtml(yeastTooltip)}">
              Yeast
              <input type="number" min="5" max="200" step="1" data-action="set-ferment-field" data-field="yeastPercent" value="${fermentation.yeastPercent}" ${dis} />%
            </label>
            <label class="mini-field" title="${escapeHtml(roomTooltip)}">
              Room
              <input type="number" min="55" max="95" step="1" data-action="set-ferment-field" data-field="ambientTempF" value="${fermentation.ambientTempF}" ${dis} />°F
            </label>
            <label class="mini-field" title="Kitchen or proofer relative humidity (% RH — Seattle default 73%)">
              Humidity
              <input type="number" min="10" max="100" step="1" data-action="set-ferment-field" data-field="ambientHumidityPct" value="${fermentation.ambientHumidityPct ?? 73}" ${dis} />%
            </label>
            ${
              isOvernight && !fermentation.autoAdjustProof
                ? `<label class="mini-field" title="Manual overnight room-temp proof hours when Auto-scale is off">
                     Overnight
                     <input type="number" min="2" max="24" step="0.5" data-action="set-ferment-field" data-field="overnightChillHours" value="${fermentation.overnightChillHours}" ${dis} />h
                   </label>`
                : ''
            }
            <label class="checkbox-pill" title="Proof inside a sealed proofing box (~85%+ internal RH — prevents evaporative cooling & dough skinning from dry room air)">
              <input type="checkbox" data-action="toggle-sealed-proof-box" ${sealedBox ? 'checked' : ''} ${dis} />
              Sealed proofing box
            </label>
            <label class="checkbox-pill" title="Automatically adjust proof duration from temperature (Q10=2.2), humidity, and yeast %">
              <input type="checkbox" data-action="toggle-auto-proof" ${fermentation.autoAdjustProof ? 'checked' : ''} ${dis} />
              Auto-scale proof
            </label>
          </div>
          ${fermentPreviewHtml}
        </div>

        <div class="control-group">
          <span class="control-label">Oven &amp; Full-Tray Spacing</span>
          <div class="inline-fields" style="margin-top:0;">
            ${displaySizes
              .map((sz) => {
                const isOn = activeSizes.includes(sz);
                return `<button
                  class="tray-pill-toggle ${isOn ? 'is-active' : ''}"
                  data-action="toggle-tray-size"
                  data-size="${sz}"
                  aria-pressed="${isOn}"
                  title="Allow ${sz}-bread trays in spacing optimization"
                  ${dis}
                >${isOn ? '✓ ' : ''}${sz}/tray</button>`;
              })
              .join('')}
            <label class="mini-field" title="How many trays bake at the same time in your oven">
              Trays/load
              <input type="number" min="1" max="8" step="1" data-action="set-equip-field" data-field="traysPerOvenLoad" value="${equipment.traysPerOvenLoad}" ${dis} />
            </label>
          </div>
          <label class="checkbox-pill" title="Automatically buffer extra breads so every tray is completely full while minimizing total trays">
            <input type="checkbox" data-action="toggle-auto-fill-trays" ${autoFill ? 'checked' : ''} ${dis} />
            Buffer to full trays (fewest trays, no partial trays)
          </label>
          <label class="checkbox-pill" title="Delay Original breads for full pure-Original trays at 5:00 PM & pooled late pickups; early pickups & mixed trays bake early">
            <input type="checkbox" data-action="toggle-bake-original-last" ${equipment.bakeOriginalLast !== false ? 'checked' : ''} ${dis} />
            Delay full Original trays (${equipment.delayOriginalAt5pmOnly !== false ? '5 PM+ only' : 'all pickups'})
          </label>
          <span class="field-help">${escapeHtml(traySummaryText)}</span>
        </div>
      </div>`
      }
    </section>
  `;
}

function renderBoxesPlannerCard(state, ing, schedule, isReadOnly, uiLocal = {}) {
  const tp = ing.trayPlan;
  const boxes = Array.isArray(state.boxes) ? state.boxes : [];
  const collapsed = Boolean(state.ui.boxesCollapsed);
  const dis = isReadOnly ? 'disabled' : '';
  const pendingCsv = uiLocal.pendingCsvImport || null;

  const enabledSet = new Set(
    Array.isArray(state.enabledFlavorIds) ? state.enabledFlavorIds : state.flavors.map((f) => f.id)
  );
  const menuFlavors = state.flavors.filter((f) => enabledSet.has(f.id));

  const pickupTimesSummary =
    ing.activePickups.length === 0
      ? 'No active pickups'
      : ing.activePickups.length === 1
      ? `1 pickup · ${formatClock(ing.activePickups[0].finishMs)}`
      : `${ing.activePickups.length} pickups · ${ing.activePickups.map((p) => formatClock(p.finishMs)).join(', ')}`;

  const bufferFlavorOptions = state.flavors
    .map(
      (f) =>
        `<option value="${escapeHtml(f.id)}" ${f.id === ing.bufferFlavorId ? 'selected' : ''}>${escapeHtml(f.name)}</option>`
    )
    .join('');

  const bufferBannerHtml = renderTrayPlanBanner(
    state,
    ing,
    schedule,
    bufferFlavorOptions,
    isReadOnly,
    uiLocal
  );

  const csvPreviewHtml =
    pendingCsv && !isReadOnly
      ? `<div class="csv-preview-banner no-print">
           <div>
             <strong>Orders ready to import (${escapeHtml(pendingCsv.fileName)}):</strong>
             <strong>${pendingCsv.boxes.length} boxes</strong> (${pendingCsv.sixPackTotal > 0 ? `${pendingCsv.sixPackTotal}×6-pk` : ''}${pendingCsv.sixPackTotal > 0 && pendingCsv.fourPackTotal > 0 ? ' + ' : ''}${pendingCsv.fourPackTotal > 0 ? `${pendingCsv.fourPackTotal}×4-pk` : ''} = <strong>${pendingCsv.totalBreads} breads</strong>) from ${pendingCsv.ordersProcessed} orders${pendingCsv.primaryDate ? ` for <strong>${escapeHtml(pendingCsv.primaryDate)}</strong>` : ''}${pendingCsv.skippedRefunded > 0 ? ` (${pendingCsv.skippedRefunded} refunded skipped)` : ''}.
             ${
               pendingCsv.unmatchedFlavors?.length > 0
                 ? `<div style="margin-top:4px; color:#8f4a0d;"><strong>Unmatched flavors:</strong> ${escapeHtml(pendingCsv.unmatchedFlavors.join(', '))} (add them in Configure Recipes &amp; Timings to auto-match).</div>`
                 : ''
             }
           </div>
           <div style="display:flex; gap:6px; flex-wrap:wrap;">
             <button class="btn btn-primary btn-xs" data-action="confirm-csv-import" data-mode="replace">Replace Current Boxes</button>
             <button class="btn btn-secondary btn-xs" data-action="confirm-csv-import" data-mode="append">Append to Boxes</button>
             <button class="btn btn-ghost btn-xs" data-action="cancel-csv-import">Cancel</button>
           </div>
         </div>`
      : '';

  const boxCardsHtml = collapsed
    ? ''
    : boxes
        .map((box) => {
          const items = box.items || {};
          const assigned = state.flavors.reduce(
            (sum, f) => sum + Math.max(0, Math.floor(Number(items[f.id]) || 0)),
            0
          );
          const sz = Number(box.size) === 4 ? 4 : 6;
          const fillState = assigned === sz ? 'is-ok' : assigned > sz ? 'is-over' : 'is-under';
          const cardClass = assigned === sz ? 'is-complete' : assigned > sz ? 'is-over' : '';
          const fillLabel =
            assigned === sz
              ? `${assigned}/${sz} ✓`
              : assigned > sz
              ? `${assigned}/${sz} over`
              : `${assigned}/${sz}`;

          // Show all flavors currently in this box (even if unchecked from menu, so nothing disappears silently!)
          const selectedChipsHtml = state.flavors
            .map((f) => {
              const qty = Math.max(0, Math.floor(Number(items[f.id]) || 0));
              if (qty <= 0) return '';
              return `
                <span class="box-bread-chip">
                  <span class="flavor-dot" style="background:${escapeHtml(f.accent)}"></span>
                  <span>${escapeHtml(f.name)}</span>
                  ${
                    !isReadOnly
                      ? `<button class="box-bread-chip-btn no-print" data-action="delta-box-item" data-box-id="${escapeHtml(box.id)}" data-flavor-id="${escapeHtml(f.id)}" data-delta="-1" aria-label="Remove 1 ${escapeHtml(f.name)}">−</button>`
                      : ''
                  }
                  <span class="box-bread-count">${qty}</span>
                  ${
                    !isReadOnly
                      ? `<button class="box-bread-chip-btn no-print" data-action="delta-box-item" data-box-id="${escapeHtml(box.id)}" data-flavor-id="${escapeHtml(f.id)}" data-delta="1" aria-label="Add 1 ${escapeHtml(f.name)}">+</button>`
                      : ''
                  }
                </span>
              `;
            })
            .join('');

          // Quick-add palette ONLY shows flavors chosen in Day's Flavor Menu!
          const addPaletteHtml =
            isReadOnly
              ? ''
              : menuFlavors.length > 0
              ? menuFlavors
                  .map(
                    (f) => `
                    <button
                      class="flavor-add-pill"
                      data-action="delta-box-item"
                      data-box-id="${escapeHtml(box.id)}"
                      data-flavor-id="${escapeHtml(f.id)}"
                      data-delta="1"
                      title="Add 1 ${escapeHtml(f.name)} to ${escapeHtml(box.name)}"
                    >
                      <span class="flavor-dot" style="background:${escapeHtml(f.accent)}; width:8px; height:8px;"></span>
                      +${escapeHtml(f.name)}
                    </button>`
                  )
                  .join('')
              : `<span class="field-help">Select flavors in Day's Flavor Menu above to add breads.</span>`;

          return `
            <div class="box-card ${cardClass}">
              <div class="box-card-head">
                <input
                  type="text"
                  class="box-name-input"
                  data-action="set-box-name"
                  data-box-id="${escapeHtml(box.id)}"
                  value="${escapeHtml(box.name)}"
                  placeholder="Customer / Box name"
                  aria-label="Box name"
                  ${dis}
                />
                <div class="box-size-toggle no-print" role="group" aria-label="Box size">
                  <button class="box-size-btn ${sz === 4 ? 'is-active' : ''}" data-action="set-box-size" data-box-id="${escapeHtml(box.id)}" data-size="4" ${dis}>4-pk</button>
                  <button class="box-size-btn ${sz === 6 ? 'is-active' : ''}" data-action="set-box-size" data-box-id="${escapeHtml(box.id)}" data-size="6" ${dis}>6-pk</button>
                </div>
                <span class="box-fill-badge ${fillState}">${fillLabel}</span>
              </div>

              ${
                box.orderNumber || box.notes
                  ? `<div class="box-meta-row">
                       ${box.orderNumber ? `<span class="box-order-num">${escapeHtml(box.orderNumber)}</span>` : ''}
                       ${box.notes ? `<span class="box-order-note">Note: ${escapeHtml(box.notes)}</span>` : ''}
                     </div>`
                  : ''
              }

              <div class="box-time-row">
                ${renderSmartDateTimeControl({
                  dateTimeValue: box.pickupTime || state.targetFinish,
                  targetKind: 'box',
                  boxId: box.id,
                  disabled: isReadOnly,
                })}
                ${
                  !isReadOnly
                    ? `<div class="time-chip-group no-print" title="Quick pickup time on same date">
                         <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="13">1p</button>
                         <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="14">2p</button>
                         <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="15">3p</button>
                         <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="17">5p</button>
                         <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="18">6p</button>
                       </div>`
                    : ''
                }
              </div>

              <div class="box-items-list">
                ${
                  selectedChipsHtml ||
                  `<span class="field-help">No breads yet — tap flavors below to fill this ${sz}-pack.</span>`
                }
              </div>

              ${!isReadOnly ? `<div class="box-add-palette no-print">${addPaletteHtml}</div>` : ''}

              ${
                !isReadOnly
                  ? `<div class="box-card-foot no-print">
                       <div style="display:flex; gap:4px;">
                         <button class="btn btn-secondary btn-xs" data-action="duplicate-box" data-box-id="${escapeHtml(box.id)}" title="Duplicate this box">Duplicate</button>
                         <button class="btn btn-ghost btn-xs" data-action="clear-box-items" data-box-id="${escapeHtml(box.id)}">Empty</button>
                       </div>
                       <button class="btn btn-ghost btn-xs" style="color:var(--danger);" data-action="delete-box" data-box-id="${escapeHtml(box.id)}">Remove</button>
                     </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('');

  const flavorTotalsHtml = ing.activeFlavors
    .map((f) => {
      const nonOpt = f.ingredients.filter((i) => !i.optional);
      const isUnconfigured = f.needsFilling && nonOpt.every((i) => (Number(i.gramsPerBread) || 0) <= 0);
      return `
        <span class="pill">
          <span class="flavor-dot" style="background:${escapeHtml(f.accent)}; width:8px; height:8px;"></span>
          ${escapeHtml(f.name)}: <strong>${f.count}</strong>${f.bufferCount > 0 ? ` <span style="color:var(--warning);">(+${f.bufferCount} buf)</span>` : ''}
          ${
            isUnconfigured && !isReadOnly
              ? `<button class="flavor-placeholder-link no-print" style="margin-left:4px;" data-action="jump-config-flavor" data-flavor-id="${escapeHtml(f.id)}">Set g →</button>`
              : ''
          }
        </span>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header" style="${collapsed && !bufferBannerHtml && !flavorTotalsHtml ? 'margin-bottom:0;' : ''}">
        <div>
          <h2 class="card-title">Order Boxes &amp; Individual Breads</h2>
          <div class="batch-summary-pills" style="margin-top:6px;">
            ${
              ing.bufferBreads > 0
                ? `<span class="pill">Ordered: ${ing.targetBreads}</span>
                   <span class="pill pill-warn">+${ing.bufferBreads} buffer (${escapeHtml(ing.bufferFlavorName)})</span>
                   <span class="pill pill-accent">Baked: ${ing.totalBreads} breads</span>`
                : `<span class="pill pill-accent">Total: ${ing.totalBreads} breads</span>`
            }
            <span class="pill pill-green">${escapeHtml(ing.boxTotals.label)}</span>
            <span class="pill pill-purple">Filled: ${ing.filledBreads} (${ing.creamBreads} cream)</span>
            <span class="pill">Plain: ${ing.plainBreads}</span>
            ${
              ing.unassignedBreads > 0
                ? `<span class="pill pill-warn" title="Breads inside boxes that still need flavors picked">Unassigned: ${ing.unassignedBreads}</span>`
                : ''
            }
            <span class="pill">${escapeHtml(pickupTimesSummary)}</span>
            ${
              !schedule.empty
                ? `<span class="pill">Trays: ${escapeHtml(tp.layoutLabel)} (${tp.trayCount})</span>`
                : ''
            }
          </div>
        </div>

        <div class="preset-row no-print">
          <button
            class="btn btn-secondary btn-xs"
            data-action="toggle-boxes-collapse"
            aria-expanded="${!collapsed}"
          >${collapsed ? `▸ Show boxes (${boxes.length})` : `▾ Fold boxes (${boxes.length})`}</button>
          ${
            !isReadOnly
              ? `<label class="btn btn-secondary btn-xs" style="cursor:pointer;" title="Upload a Hotplate Order Tickets PDF (with flavors) or CSV">
                   Import PDF / CSV
                   <input type="file" accept=".pdf,.csv,application/pdf,text/csv" data-action="import-orders-file" style="display:none;" />
                 </label>
                 <button class="btn btn-primary btn-xs" data-action="add-box" data-size="4">+ Box of 4</button>
                 <button class="btn btn-primary btn-xs" data-action="add-box" data-size="6">+ Box of 6</button>
                 <button class="btn btn-secondary btn-xs" data-action="load-sample-boxes" title="Load default 48-bread drop (6×6-pk + 3×4-pk)">Sample 48</button>
                 <button class="btn btn-ghost btn-xs" data-action="clear-all-boxes">Clear All</button>`
              : ''
          }
        </div>
      </div>

      ${csvPreviewHtml}
      ${bufferBannerHtml}

      ${
        collapsed
          ? ''
          : boxes.length > 0
          ? `<div class="box-grid">${boxCardsHtml}</div>`
          : `<div class="empty-state" style="padding:24px 12px;">
               <p style="margin:0;">No boxes added yet. Click <strong>+ Box of 4</strong> or <strong>+ Box of 6</strong> to add customer orders.</p>
             </div>`
      }

      ${
        flavorTotalsHtml || ing.unassignedBreads > 0
          ? `<div class="flavor-totals-bar" style="${collapsed ? 'margin-top:8px;' : ''}">
               <span class="control-label" style="margin-right:4px;">Totals by flavor:</span>
               ${flavorTotalsHtml}
               ${
                 ing.unassignedBreads > 0
                   ? `<span class="pill pill-warn">Unassigned slots: <strong>${ing.unassignedBreads}</strong> (dough &amp; butter included — tap flavors in boxes to assign fillings)</span>`
                   : ''
               }
             </div>`
          : ''
      }
    </section>
  `;
}

function renderTrayPlanBanner(state, ing, schedule, bufferFlavorOptions, isReadOnly, uiLocal) {
  if (ing.targetBreads <= 0) return '';

  const tp = ing.trayPlan;
  const dis = isReadOnly ? 'disabled' : '';
  const isCustom = Boolean(tp.isCustom);
  const shortfall = Number(tp.shortfallBreads) || 0;
  const showEditor = Boolean(uiLocal.showTrayEditor) && !isReadOnly;

  const bannerCls =
    shortfall > 0
      ? 'buffer-banner is-shortfall'
      : isCustom
      ? 'buffer-banner is-custom'
      : ing.bufferBreads > 0
      ? 'buffer-banner'
      : 'buffer-banner is-neutral';

  let headlineHtml;
  if (shortfall > 0) {
    headlineHtml = `
      <strong>Custom tray plan (short by ${shortfall}):</strong>
      Trays hold <strong>${tp.customCapacity}</strong> breads, but <strong>${ing.targetBreads}</strong> are ordered — add a tray or increase tray sizes.
    `;
  } else if (isCustom) {
    const bufPart =
      ing.bufferBreads > 0
        ? ` + <strong>${ing.bufferBreads} buffer</strong>`
        : '';
    headlineHtml = `
      <span class="custom-plan-badge">Custom</span>
      <strong>Tray plan override:</strong> Ordered <strong>${ing.targetBreads}</strong>${bufPart} = <strong>${ing.totalBreads} total baked</strong> across <strong>${tp.trayCount} ${tp.trayCount === 1 ? 'tray' : 'trays'} (${escapeHtml(tp.orderLabel || tp.layoutLabel)})</strong>.
    `;
  } else if (ing.bufferBreads > 0) {
    headlineHtml = `
      <strong>Full-tray buffer active:</strong> Ordered <strong>${ing.targetBreads}</strong> + <strong>${ing.bufferBreads} buffer</strong> = <strong>${ing.totalBreads} total baked</strong> across <strong>${tp.trayCount} full ${tp.trayCount === 1 ? 'tray' : 'trays'} (${escapeHtml(tp.layoutLabel)})</strong> — zero unfilled trays.
    `;
  } else {
    const fullWord = tp.allTraysFull ? 'full ' : '';
    const suffix = tp.allTraysFull ? ' — zero unfilled trays.' : '.';
    headlineHtml = `
      <strong>Tray plan:</strong> Ordered <strong>${ing.targetBreads}</strong> = <strong>${ing.totalBreads} total baked</strong> across <strong>${tp.trayCount} ${fullWord}${tp.trayCount === 1 ? 'tray' : 'trays'} (${escapeHtml(tp.layoutLabel)})</strong>${suffix}
    `;
  }

  let editorHtml = '';
  if (showEditor) {
    const editableTrays =
      Array.isArray(state.customTrayPlan) && state.customTrayPlan.length > 0
        ? state.customTrayPlan
        : buildEditableTrayPlanFromIngredients(ing, state.targetFinish);

    const allowedSizes =
      Array.isArray(state.equipment.traySizes) && state.equipment.traySizes.length > 0
        ? [...state.equipment.traySizes].sort((a, b) => a - b)
        : [9, 12];
    const quickSizes = Array.from(new Set([9, 12, ...allowedSizes])).sort((a, b) => a - b);

    // Distinct pickup times across boxes, active pickups, and custom trays
    const pickupSet = new Set();
    for (const b of state.boxes || []) {
      if (b.pickupTime) pickupSet.add(b.pickupTime);
    }
    for (const p of ing.activePickups || []) {
      if (p.finishTime) pickupSet.add(p.finishTime);
    }
    for (const t of editableTrays) {
      if (t.pickupTime) pickupSet.add(t.pickupTime);
    }
    if (pickupSet.size === 0 && state.targetFinish) pickupSet.add(state.targetFinish);
    const pickupOptions = Array.from(pickupSet).sort(
      (a, b) => parseLocalDateTime(a).getTime() - parseLocalDateTime(b).getTime()
    );
    const showPickupSelect = pickupOptions.length > 1;

    // Build per-(pickupTime|wave) live scheduled bake slot metadata
    const slotsByWaveKey = new Map();
    const roundsMap = schedule.roundsByStepId || {};
    const expandRounds = (rounds) => {
      const out = [];
      for (const rd of rounds || []) {
        for (let k = 0; k < (rd.trays?.length || 1); k++) {
          out.push({
            label: rd.trays?.length === 1 ? rd.label : `${rd.label} (#${k + 1})`,
            window: `${formatClock(rd.startMs)}–${formatClock(rd.endMs)}`,
          });
        }
      }
      return out;
    };

    if (schedule.multiPickup) {
      for (const p of ing.activePickups || []) {
        slotsByWaveKey.set(`${p.finishTime}|flavored`, expandRounds(roundsMap[`baking_flav_${p.id}`]));
        slotsByWaveKey.set(`${p.finishTime}|original`, expandRounds(roundsMap[`baking_orig_${p.id}`]));
      }
    } else if (ing.activePickups.length === 1) {
      const pTime = ing.activePickups[0].finishTime;
      if (schedule.splitWaves) {
        slotsByWaveKey.set(`${pTime}|flavored`, expandRounds(roundsMap.baking_flavored));
        slotsByWaveKey.set(`${pTime}|original`, expandRounds(roundsMap.baking_original));
      } else {
        const singleRounds = expandRounds(roundsMap.baking);
        const wave = ing.activePickups[0].trayPlan.flavoredTrays.length > 0 ? 'flavored' : 'original';
        slotsByWaveKey.set(`${pTime}|${wave}`, singleRounds);
      }
    }

    // Group editableTrays by (pickupTime, wave) in chronological pickup order (Early then Fresh)
    const groups = [];
    for (const tk of pickupOptions) {
      for (const wv of ['flavored', 'original']) {
        const key = `${tk}|${wv}`;
        const list = editableTrays.filter(
          (t) =>
            (t.pickupTime || state.targetFinish) === tk &&
            (t.wave === 'original' ? 'original' : 'flavored') === wv
        );
        if (list.length > 0) {
          groups.push({ key, pickupTime: tk, wave: wv, trays: list });
        }
      }
    }

    const totalCap = editableTrays.reduce((s, t) => s + (Number(t.size) || 0), 0);
    const totalCount = editableTrays.length;

    const groupsHtml = groups
      .map((grp) => {
        const grpBreads = grp.trays.reduce((s, t) => s + (Number(t.size) || 0), 0);
        const pClock = formatClock(parseLocalDateTime(grp.pickupTime).getTime());
        const waveTitle =
          grp.wave === 'original'
            ? 'Fresh (Original · Pre-Pack)'
            : 'Early (Flavored · Cool + Fill)';
        const slots = slotsByWaveKey.get(grp.key) || [];

        const rowsHtml = grp.trays
          .map((t, idxInGroup) => {
            const slot = slots[idxInGroup];
            const trayLabel = slot?.label || `Tray ${idxInGroup + 1}`;
            const timeBadge = slot?.window ? `<span class="tray-row-time">${escapeHtml(slot.window)}</span>` : '';
            const isFirst = idxInGroup === 0;
            const isLast = idxInGroup === grp.trays.length - 1;

            const sizeBtnsHtml = quickSizes
              .map(
                (sz) => `
                <button
                  type="button"
                  class="tray-sz-btn ${Number(t.size) === sz ? 'is-active' : ''}"
                  data-action="tray-set-size"
                  data-tray-id="${escapeHtml(t.id)}"
                  data-size="${sz}"
                >${sz}</button>`
              )
              .join('');

            const pickupSelectHtml = showPickupSelect
              ? `<select
                   class="select input-sm tray-select"
                   data-action="tray-set-pickup"
                   data-tray-id="${escapeHtml(t.id)}"
                   aria-label="Pickup time for ${escapeHtml(trayLabel)}"
                 >
                   ${pickupOptions
                     .map((pk) => {
                       const lbl = formatClock(parseLocalDateTime(pk).getTime());
                       return `<option value="${escapeHtml(pk)}" ${pk === t.pickupTime ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
                     })
                     .join('')}
                 </select>`
              : '';

            return `
              <div class="tray-editor-row">
                <div class="tray-row-id">
                  <span class="tray-row-label">${escapeHtml(trayLabel)}</span>
                  ${timeBadge}
                </div>

                <div class="tray-size-controls" role="group" aria-label="Tray size">
                  ${sizeBtnsHtml}
                  <input
                    type="number"
                    min="1"
                    max="36"
                    step="1"
                    class="input input-sm tray-custom-num"
                    data-action="tray-input-size"
                    data-tray-id="${escapeHtml(t.id)}"
                    value="${Number(t.size)}"
                    title="Custom breads on this tray"
                    aria-label="Breads on ${escapeHtml(trayLabel)}"
                  />
                </div>

                <div class="tray-row-assign">
                  <select
                    class="select input-sm tray-select"
                    data-action="tray-set-wave"
                    data-tray-id="${escapeHtml(t.id)}"
                    aria-label="Bake wave for ${escapeHtml(trayLabel)}"
                  >
                    <option value="flavored" ${t.wave !== 'original' ? 'selected' : ''}>Early (Cool + Fill)</option>
                    <option value="original" ${t.wave === 'original' ? 'selected' : ''}>Fresh (Pre-Pack)</option>
                  </select>
                  ${pickupSelectHtml}
                </div>

                <div class="tray-row-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs tray-icon-btn"
                    data-action="tray-move"
                    data-tray-id="${escapeHtml(t.id)}"
                    data-dir="-1"
                    ${isFirst ? 'disabled' : ''}
                    title="${isFirst ? 'Already first in this wave' : 'Move earlier in wave'}"
                    aria-label="Move tray earlier"
                  >↑</button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs tray-icon-btn"
                    data-action="tray-move"
                    data-tray-id="${escapeHtml(t.id)}"
                    data-dir="1"
                    ${isLast ? 'disabled' : ''}
                    title="${isLast ? 'Already last in this wave' : 'Move later in wave'}"
                    aria-label="Move tray later"
                  >↓</button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs tray-icon-btn"
                    style="color:var(--danger);"
                    data-action="tray-remove"
                    data-tray-id="${escapeHtml(t.id)}"
                    ${totalCount <= 1 ? 'disabled' : ''}
                    title="Remove tray"
                    aria-label="Remove tray"
                  >✕</button>
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div class="tray-wave-group">
            ${
              groups.length > 1 || showPickupSelect
                ? `<div class="tray-wave-head">
                     <span><strong>${escapeHtml(pClock)}</strong> · ${escapeHtml(waveTitle)}</span>
                     <span class="tray-wave-meta">${grp.trays.length} ${grp.trays.length === 1 ? 'tray' : 'trays'} · ${grpBreads} breads</span>
                   </div>`
                : ''
            }
            <div class="tray-editor-list">${rowsHtml}</div>
          </div>
        `;
      })
      .join('');

    const addBtnsHtml = quickSizes
      .map(
        (sz) =>
          `<button type="button" class="btn btn-secondary btn-xs" data-action="tray-add" data-size="${sz}">+ ${sz}-tray</button>`
      )
      .join('');

    editorHtml = `
      <div class="tray-editor-panel no-print">
        <div class="tray-editor-top">
          <div class="tray-editor-hint">
            Adjust tray sizes, baking wave (Early vs. Fresh), pickup wave, or oven order. Changes update dough, buffer, and the timeline live.
          </div>
          <div class="tray-editor-toolbar">
            ${addBtnsHtml}
            ${
              isCustom
                ? `<button type="button" class="btn btn-ghost btn-xs" data-action="reset-custom-trays">Reset to Auto</button>`
                : ''
            }
          </div>
        </div>

        ${groupsHtml}

        <div class="tray-editor-foot">
          <span>
            Custom total: <strong>${totalCap} breads</strong> across <strong>${totalCount} ${totalCount === 1 ? 'tray' : 'trays'}</strong>
            · Ordered: <strong>${ing.targetBreads}</strong>
            ${
              totalCap >= ing.targetBreads
                ? `· Buffer: <strong>+${totalCap - ing.targetBreads}</strong>`
                : `· <strong style="color:var(--danger);">Short by ${ing.targetBreads - totalCap} breads</strong>`
            }
          </span>
        </div>
      </div>
    `;
  }

  return `
    <div class="${bannerCls}">
      <div class="buffer-banner-row">
        <div class="buffer-banner-text">${headlineHtml}</div>
        <div class="buffer-banner-actions no-print">
          ${
            ing.bufferBreads > 0
              ? `<label class="buffer-flavor-select">
                   Buffer flavor:
                   <select class="select input-sm" data-action="set-buffer-flavor" ${dis}>${bufferFlavorOptions}</select>
                 </label>`
              : ''
          }
          ${
            !isReadOnly && isCustom && !showEditor
              ? `<button type="button" class="btn btn-ghost btn-xs" data-action="reset-custom-trays">Reset Auto</button>`
              : ''
          }
          ${
            !isReadOnly
              ? `<button type="button" class="btn btn-secondary btn-xs" data-action="toggle-tray-editor" aria-expanded="${showEditor}">
                   ${showEditor ? 'Done Adjusting' : 'Adjust Trays'}
                 </button>`
              : ''
          }
        </div>
      </div>
      ${editorHtml}
    </div>
  `;
}

function renderScheduleCard(state, ing, schedule, isReadOnly = false) {
  const startMixLabel = formatDateTimeShort(schedule.scheduleStartMs, schedule.targetFinishMs);
  const startDay = getDayOffsetLabel(schedule.scheduleStartMs, schedule.targetFinishMs);
  const bakeStartLabel = schedule.milestones.bakeStartMs
    ? formatDateTimeShort(schedule.milestones.bakeStartMs, schedule.targetFinishMs)
    : '—';
  const finishClock = formatClock(schedule.targetFinishMs);
  const finishDate = formatPacificShortDate(schedule.targetFinishMs);
  const tzLabel = getPacificTzLabel(schedule.targetFinishMs);

  const ganttHtml = renderGanttChart(schedule);

  const roundsByStepId = schedule.roundsByStepId || {
    baking: schedule.bakeRounds,
    baking_flavored: schedule.flavoredBakeRounds,
    baking_original: schedule.originalBakeRounds,
  };

  const stepsHtml = schedule.steps
    .map((step) => {
      const done = !!state.ui.checkedSteps[step.id];
      const dayLbl = getDayOffsetLabel(step.startMs, schedule.targetFinishMs);
      const startClock = formatClock(step.startMs);
      const endClock = formatClock(step.endMs);

      const stepRounds = roundsByStepId[step.id] || [];
      const bakeRoundsHtml =
        stepRounds.length > 0
          ? `<div class="bake-rounds-strip">
               ${stepRounds
                 .map((rd) => {
                   const detail = rd.trays.length > 1 ? `${rd.trayBreakdown}=${rd.breads}` : `${rd.breads}`;
                   return `<span class="round-chip">${escapeHtml(rd.label)} (${detail}): ${formatClock(rd.startMs)}–${formatClock(rd.endMs)}</span>`;
                 })
                 .join('')}
             </div>`
          : '';

      return `
        <div class="step-row ${done ? 'is-done' : ''}" data-track="${escapeHtml(step.track)}">
          <input
            type="checkbox"
            class="step-check no-print"
            data-action="toggle-step-check"
            data-step-id="${escapeHtml(step.id)}"
            ${done ? 'checked' : ''}
            ${isReadOnly ? 'disabled' : ''}
            aria-label="Mark ${escapeHtml(step.name)} complete"
          />
          <div class="step-time">
            ${dayLbl !== 'Bake day' ? `<span class="step-day">${escapeHtml(dayLbl)}</span>` : ''}
            ${startClock} → ${endClock}
          </div>
          <div class="step-body">
            <div class="step-title">
              ${escapeHtml(step.name)}
              ${step.pickupBadge ? `<span class="step-pickup-badge">${escapeHtml(step.pickupBadge)}</span>` : ''}
            </div>
            <div class="step-meta">
              <span class="step-formula">${escapeHtml(step.formulaNote)}</span>
              ${
                step.isParallel
                  ? `<span class="step-parallel-badge">Parallel${
                      step.overlapsWith.length > 0 ? ` · during ${escapeHtml(step.overlapsWith.join(' & '))}` : ''
                    }</span>`
                  : ''
              }
            </div>
            ${step.notes ? `<div class="field-help" style="margin-top:4px;">${escapeHtml(step.notes)}</div>` : ''}
            ${bakeRoundsHtml}
          </div>
          <div class="step-duration">${formatDuration(step.duration)}</div>
        </div>
      `;
    })
    .join('');

  const collapsed = Boolean(state.ui?.scheduleCollapsed);
  const doneCount = schedule.steps.filter((s) => state.ui.checkedSteps[s.id]).length;

  return `
    <section class="card">
      <div class="card-header" style="${collapsed ? 'margin-bottom:0;' : ''}">
        <div>
          <h2 class="card-title">Baking Schedule</h2>
          <p class="card-subtitle">${
            schedule.multiPickup
              ? `Multi-pickup schedule (${schedule.pickupCount} pickup times · ${formatClock(schedule.earliestFinishMs)} to ${finishClock} ${escapeHtml(tzLabel)}) with parallel tracks`
              : `Backward-scheduled from ${escapeHtml(finishDate)} at ${finishClock} ${escapeHtml(tzLabel)} with parallel tracks`
          }</p>
          ${
            collapsed
              ? `<div class="batch-summary-pills" style="margin-top:6px;">
                   <span class="pill pill-accent">Start: ${formatClock(schedule.scheduleStartMs)}</span>
                   <span class="pill">First bake: ${escapeHtml(bakeStartLabel)}</span>
                   <span class="pill">${doneCount}/${schedule.steps.length} done</span>
                 </div>`
              : ''
          }
        </div>
        <div class="preset-row no-print">
          <button
            type="button"
            class="btn btn-secondary btn-xs"
            data-action="toggle-section-collapse"
            data-section="scheduleCollapsed"
            aria-expanded="${!collapsed}"
          >${collapsed ? `▸ Show schedule (${schedule.steps.length})` : '▾ Fold schedule'}</button>
          ${!isReadOnly && !collapsed ? `<button class="btn btn-ghost btn-xs" data-action="clear-step-checks">Reset checks</button>` : ''}
        </div>
      </div>

      ${
        collapsed
          ? ''
          : `<div class="kpi-grid">
        <div class="kpi-card kpi-highlight">
          <div class="kpi-label">Start Mixing</div>
          <div class="kpi-value">${formatClock(schedule.scheduleStartMs)}</div>
          <div class="kpi-sub">${escapeHtml(startDay)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${schedule.multiPickup ? 'First Bake Starts' : schedule.splitWaves ? 'Bake Flavored / Orig' : 'Oven Bake Starts'}</div>
          <div class="kpi-value">${bakeStartLabel}</div>
          <div class="kpi-sub">${
            schedule.multiPickup
              ? `${schedule.ovenRounds} oven rounds · ${escapeHtml(ing.trayPlan.layoutLabel)}`
              : schedule.splitWaves && schedule.milestones.originalBakeStartMs
              ? `Fresh Orig: ${formatClock(schedule.milestones.originalBakeStartMs)} · ${escapeHtml(ing.trayPlan.layoutLabel)}`
              : `${escapeHtml(ing.trayPlan.layoutLabel)} · ${schedule.ovenRounds} ${schedule.ovenRounds === 1 ? 'round' : 'rounds'} · ${state.equipment.bakeTempF}°F`
          }</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${schedule.multiPickup ? `Pickups (${escapeHtml(tzLabel)})` : `Target Finish (${escapeHtml(tzLabel)})`}</div>
          <div class="kpi-value">${schedule.multiPickup ? formatClock(schedule.earliestFinishMs) : finishClock}</div>
          <div class="kpi-sub">${
            schedule.multiPickup
              ? `Final: ${finishClock} · ${schedule.pickupCount} pickups`
              : escapeHtml(finishDate)
          }</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Elapsed</div>
          <div class="kpi-value">${formatDuration(schedule.wallClockMinutes)}</div>
          <div class="kpi-sub">${
            schedule.timeSavedMinutes > 0
              ? `Parallel saves ${formatDuration(schedule.timeSavedMinutes)}`
              : 'All sequential'
          }</div>
        </div>
      </div>

      ${ganttHtml}

      <div class="step-list">${stepsHtml}</div>`
      }
    </section>
  `;
}

const SHORT_BAR_LABELS = {
  mixing: 'Mix',
  bulk_rise: 'Bulk',
  shaping: 'Shape',
  final_proof: 'Proof',
  overnight_proof: 'Overnight Proof',
  overnight_chill: 'Overnight Chill',
  morning_warmup: 'Warm',
  preheat: 'Heat',
  baking: 'Bake',
  baking_flavored: 'Bake Flav',
  baking_original: 'Bake Orig',
  cooling: 'Cool',
  whip_cream: 'Whip',
  filling: 'Fill',
  packing: 'Pack',
  packing_flavored: 'Pack',
  packing_original: 'Pack',
  pickup_buffer: 'Buffer',
  pickup_window: 'Pickups',
};

function renderGanttChart(schedule) {
  const spanMs = Math.max(60_000, schedule.targetFinishMs - schedule.scheduleStartMs);
  const pct = (ms) => ((ms - schedule.scheduleStartMs) / spanMs) * 100;

  // Build 5 clean evenly-spaced time axis ticks (first left-aligned, last right-aligned)
  const tickCount = 5;
  const ticks = Array.from({ length: tickCount }, (_, i) => {
    const ratio = i / (tickCount - 1);
    const ms = schedule.scheduleStartMs + ratio * spanMs;
    return {
      left: ratio * 100,
      label: formatClock(ms),
      cls: i === 0 ? 'is-first' : i === tickCount - 1 ? 'is-last' : '',
    };
  });

  const tracks = ['dough', 'oven', 'filling', 'packing'];
  const lanesHtml = tracks
    .map((trackId) => {
      const items = schedule.steps.filter((s) => s.track === trackId);
      if (items.length === 0) return '';

      const barsHtml = items
        .map((s) => {
          const left = Math.max(0, pct(s.startMs));
          const width = Math.max(1.2, Math.min(100 - left, pct(s.endMs) - left));
          const tooltip = `${s.name}: ${formatDateTimeShort(s.startMs, schedule.targetFinishMs)} → ${formatDateTimeShort(s.endMs, schedule.targetFinishMs)} (${formatDuration(s.duration)}) · ${s.formulaNote}`;

          // Add subtle vertical dividers for individual bake rounds
          let roundDividers = '';
          const waveRounds = schedule.roundsByStepId?.[s.id] || [];
          if (waveRounds.length > 1) {
            const n = waveRounds.length;
            roundDividers = Array.from({ length: n - 1 }, (_, idx) => {
              const divLeft = ((idx + 1) / n) * 100;
              return `<span class="gantt-round-divider" style="left:${divLeft}%"></span>`;
            }).join('');
          }

          const shortKey = s.id.startsWith('baking_flav')
            ? 'baking_flavored'
            : s.id.startsWith('baking_orig')
            ? 'baking_original'
            : s.id.startsWith('cooling_')
            ? 'cooling'
            : s.id.startsWith('filling_')
            ? 'filling'
            : s.id.startsWith('pickup_buffer')
            ? 'pickup_buffer'
            : s.id.startsWith('pickup_window')
            ? 'pickup_window'
            : s.id.startsWith('packing_')
            ? 'packing'
            : s.id;

          const displayLabel =
            width >= 16
              ? s.name
              : width >= 5.5
              ? SHORT_BAR_LABELS[shortKey] || s.name
              : '';

          return `
            <div
              class="gantt-bar ${s.isParallel ? 'is-parallel' : ''} ${s.isBuffer ? 'is-buffer' : ''} ${s.isPickupWindow ? 'is-pickup-window' : ''}"
              data-track="${trackId}"
              style="left:${left.toFixed(2)}%; width:${width.toFixed(2)}%; ${displayLabel ? '' : 'padding:0;'}"
              title="${escapeHtml(tooltip)}"
            >
              ${roundDividers}
              ${displayLabel ? `<span>${escapeHtml(displayLabel)}</span>` : ''}
            </div>
          `;
        })
        .join('');

      return `
        <div class="gantt-lane">
          <div class="gantt-lane-label">${TRACK_LABELS[trackId]}</div>
          <div class="gantt-lane-track">${barsHtml}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="gantt-wrap">
      <div class="gantt-header">
        <span class="control-label">Parallel Timeline Overview</span>
        <div class="gantt-legend">
          <span class="legend-item"><span class="legend-swatch" style="background:var(--track-dough)"></span>Dough</span>
          <span class="legend-item"><span class="legend-swatch" style="background:var(--track-oven)"></span>Oven</span>
          <span class="legend-item"><span class="legend-swatch" style="background:var(--track-filling)"></span>Cream &amp; Filling</span>
          <span class="legend-item"><span class="legend-swatch" style="background:var(--track-packing)"></span>Packing</span>
        </div>
      </div>
      <div class="gantt-board">
        <div class="gantt-axis">
          ${ticks
            .map((t) => `<span class="gantt-tick ${t.cls}" style="left:${t.left.toFixed(1)}%">${t.label}</span>`)
            .join('')}
        </div>
        ${lanesHtml}
      </div>
    </div>
  `;
}

function renderIngredientsCard(state, ing, uiLocal, isReadOnly = false) {
  const r = state.ui.rounding;
  const showBP = state.ui.showBakersPercent;
  const hasMixerSplit = ing.mixerSplit.batchCount > 1;
  const viewPerMixer = hasMixerSplit && uiLocal.viewPerMixerBatch;
  const firstBatchCount = ing.mixerSplit.sizes[0] || ing.totalBreads;

  const doughRowsHtml = ing.doughIngredients
    .map((item) => {
      const checked = !!state.ui.checkedIngredients[`dough_${item.id}`];
      const displayGrams = viewPerMixer ? item.perMixerBatchGrams[0] : item.grams;
      const yeastBadge = item.isAdjusted
        ? `<span class="yeast-callout">${item.yeastPercent}% yeast (std ${formatWeight(
            viewPerMixer ? (item.standardGrams * firstBatchCount) / ing.totalBreads : item.standardGrams,
            r
          )}g)</span>`
        : '';

      return `
        <tr class="${checked ? 'is-checked' : ''}">
          <td class="no-print" style="width:26px;">
            <input type="checkbox" class="ing-check" data-action="toggle-ing-check" data-ing-key="dough_${escapeHtml(item.id)}" ${checked ? 'checked' : ''} ${isReadOnly ? 'disabled' : ''} />
          </td>
          <td>${escapeHtml(item.name)}${yeastBadge}</td>
          ${showBP ? `<td class="num">${item.bakersPercent.toFixed(1)}%</td>` : ''}
          <td class="num">${formatWeight(displayGrams, r)} g</td>
        </tr>
      `;
    })
    .join('');

  const displayTotalDough = viewPerMixer
    ? (ing.totalDoughGrams * firstBatchCount) / ing.totalBreads
    : ing.totalDoughGrams;

  const mixerBannerHtml = hasMixerSplit
    ? `<div class="mixer-split-box">
         <div>
           <strong>Mixer Split:</strong> ${ing.mixerSplit.batchCount} batches (${ing.mixerSplit.sizes.join(' + ')} breads)
         </div>
         <div class="segmented no-print">
           <button class="seg-btn ${!viewPerMixer ? 'is-active' : ''}" data-action="set-mixer-view" data-per-batch="false">Full Total</button>
           <button class="seg-btn ${viewPerMixer ? 'is-active' : ''}" data-action="set-mixer-view" data-per-batch="true">Per Bowl (${firstBatchCount})</button>
         </div>
       </div>`
    : '';

  const creamSectionHtml =
    ing.combinedCreamBase.length > 0
      ? `<div class="cream-bowl-box">
           <div class="cream-bowl-title">
             <span>Combined Whipped Cream Base (${ing.creamBreads} cream breads)</span>
             <span class="pill pill-purple">${formatWeight(ing.totalCreamBaseGrams, r)} g total</span>
           </div>
           <p class="field-help" style="margin:0 0 10px;">Whip all cream base ingredients together at once, then divide by weight below and fold in each flavoring.</p>
           <div class="cream-totals-row">
             ${ing.combinedCreamBase
               .map(
                 (c) => `
                 <div class="cream-stat">
                   <div class="cream-stat-label">${escapeHtml(c.name)}</div>
                   <div class="cream-stat-val">${formatWeight(c.total, r)} ${escapeHtml(c.unit)}</div>
                 </div>`
               )
               .join('')}
           </div>

           <div class="flavor-breakdown-list">
             ${ing.creamFlavorBreakdowns
               .map(
                 (fb) => `
                 <div class="flavor-breakdown-card">
                   <div class="flavor-breakdown-head">
                     <div class="flavor-name-row">
                       <span class="flavor-dot" style="background:${escapeHtml(fb.accent)}"></span>
                       <span class="flavor-name">${escapeHtml(fb.name)}</span>
                     </div>
                     <span class="pill">${fb.count} ${fb.count === 1 ? 'bread' : 'breads'}${fb.bufferCount > 0 ? ` (+${fb.bufferCount} buf)` : ''}</span>
                   </div>
                   <div class="flavor-breakdown-items">
                     <span class="ing-chip ing-chip-base">Whipped Base: <strong>${formatWeight(fb.creamBaseGrams, r)} g</strong></span>
                     ${fb.addIns
                       .map(
                         (a) =>
                           `<span class="ing-chip">${escapeHtml(a.name)}: <strong>${formatWeight(a.total, r)} ${escapeHtml(a.unit)}</strong></span>`
                       )
                       .join('')}
                   </div>
                 </div>`
               )
               .join('')}
           </div>
         </div>`
      : '';

  const otherFillingsHtml =
    ing.otherFlavorBreakdowns.length > 0
      ? `<div class="flavor-breakdown-list">
           <span class="control-label">Specialty &amp; Savory Fillings</span>
           ${ing.otherFlavorBreakdowns
             .map(
               (ofb) => `
               <div class="flavor-breakdown-card">
                 <div class="flavor-breakdown-head">
                   <div class="flavor-name-row">
                     <span class="flavor-dot" style="background:${escapeHtml(ofb.accent)}"></span>
                     <span class="flavor-name">${escapeHtml(ofb.name)}</span>
                   </div>
                   <span class="pill">${ofb.count} ${ofb.count === 1 ? 'bread' : 'breads'}</span>
                 </div>
                 ${
                   ofb.needsAmounts
                     ? `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                          <span class="field-help">No per-bread gram amounts configured yet (${ofb.items.map((i) => escapeHtml(i.name)).join(', ')}).</span>
                          <button class="btn btn-secondary btn-xs no-print" data-action="jump-config-flavor" data-flavor-id="${escapeHtml(ofb.id)}">Configure amounts</button>
                        </div>`
                     : `<div class="flavor-breakdown-items">
                          ${ofb.items
                            .filter((i) => i.total > 0)
                            .map(
                              (i) =>
                                `<span class="ing-chip">${escapeHtml(i.name)}: <strong>${formatWeight(i.total, r)} ${escapeHtml(i.unit)}</strong></span>`
                            )
                            .join('')}
                        </div>`
                 }
               </div>`
             )
             .join('')}
         </div>`
      : '';

  const collapsed = Boolean(state.ui?.ingredientsCollapsed);

  return `
    <section class="card ing-section">
      <div class="card-header" style="margin-bottom:0;">
        <div>
          <h2 class="card-title">Ingredients &amp; Weighing</h2>
          <p class="card-subtitle">${formatWeight(ing.doughPerBreadGrams, r)} g dough + ${ing.saltedButter.perBread} g butter core per bread</p>
          ${
            collapsed
              ? `<div class="batch-summary-pills" style="margin-top:6px;">
                   <span class="pill pill-accent">Dough: ${formatWeight(ing.totalDoughGrams, r)} g</span>
                   <span class="pill">Butter: ${formatWeight(ing.saltedButter.totalGrams, r)} g</span>
                   ${
                     ing.totalCreamBaseGrams > 0
                       ? `<span class="pill pill-purple">Cream Base: ${formatWeight(ing.totalCreamBaseGrams, r)} g</span>`
                       : ''
                   }
                 </div>`
              : ''
          }
        </div>
        <div class="inline-fields no-print" style="margin-top:0;">
          <button
            type="button"
            class="btn btn-secondary btn-xs"
            data-action="toggle-section-collapse"
            data-section="ingredientsCollapsed"
            aria-expanded="${!collapsed}"
          >${collapsed ? '▸ Show ingredients' : '▾ Fold ingredients'}</button>
          ${
            collapsed
              ? ''
              : `<div class="segmented" title="Weight rounding">
                   <button class="seg-btn ${r === '1' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="1">1g</button>
                   <button class="seg-btn ${r === '0.1' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="0.1">0.1g</button>
                   <button class="seg-btn ${r === 'exact' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="exact">Exact</button>
                 </div>
                 <label class="checkbox-pill">
                   <input type="checkbox" data-action="toggle-bakers-pct" ${showBP ? 'checked' : ''} />
                   Baker's %
                 </label>`
          }
        </div>
      </div>

      ${
        collapsed
          ? ''
          : `${mixerBannerHtml}

      <div class="table-wrap">
        <table class="ing-table">
          <thead>
            <tr>
              <th class="no-print"></th>
              <th>Base 70g Dough</th>
              ${showBP ? '<th class="num">Baker %</th>' : ''}
              <th class="num">Weight</th>
            </tr>
          </thead>
          <tbody>
            ${doughRowsHtml}
            <tr class="total-row">
              <td class="no-print"></td>
              <td>Total Dough${
                viewPerMixer
                  ? ` (per ${firstBatchCount}-bread bowl)`
                  : ing.bufferBreads > 0
                  ? ` (${ing.totalBreads} baked: ${ing.targetBreads} + ${ing.bufferBreads} buf)`
                  : ` (${ing.totalBreads} breads)`
              }</td>
              ${showBP ? '<td class="num">—</td>' : ''}
              <td class="num">${formatWeight(displayTotalDough, r)} g</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="butter-callout">
        <div>
          <div class="butter-title">Salted Butter Core (rolled inside each bread)</div>
          <div class="butter-sub">${ing.saltedButter.perBread} g × ${ing.totalBreads} breads · ~${ing.saltedButter.sticks.toFixed(1)} US sticks (${ing.saltedButter.stickGrams}g/stick)</div>
        </div>
        <div class="butter-amount">${formatWeight(ing.saltedButter.totalGrams, r)} g</div>
      </div>

      ${creamSectionHtml}
      ${otherFillingsHtml}`
      }
    </section>
  `;
}

function renderNotesCard(state, masterState, isReadOnly = false) {
  const collapsed = Boolean(masterState.ui?.notesCollapsed);
  const dayNotes = typeof state.dayNotes === 'string' ? state.dayNotes : '';
  const ongoingNotes = typeof masterState.ongoingNotes === 'string' ? masterState.ongoingNotes : '';
  const hasDayNote = dayNotes.trim().length > 0;
  const hasOngoingNote = ongoingNotes.trim().length > 0;
  const dayDate = state.bakeDate || '';

  return `
    <section class="card notes-card">
      <div class="card-header" style="${collapsed ? 'margin-bottom:0;' : ''}">
        <div>
          <h2 class="card-title">Bake Notes</h2>
          <div class="batch-summary-pills" style="margin-top:6px;">
            <span class="pill ${hasDayNote ? 'pill-accent' : ''}">${escapeHtml(dayDate)} note: ${hasDayNote ? 'Saved' : 'Empty'}</span>
            <span class="pill ${hasOngoingNote ? 'pill-purple' : ''}">Ongoing notes: ${hasOngoingNote ? 'Saved' : 'Empty'}</span>
          </div>
        </div>
        <div class="preset-row no-print">
          <button
            type="button"
            class="btn btn-secondary btn-xs"
            data-action="toggle-notes-collapse"
            aria-expanded="${!collapsed}"
          >${collapsed ? '▸ Show notes' : '▾ Fold notes'}</button>
        </div>
      </div>

      ${
        collapsed
          ? ''
          : `<div class="notes-grid">
               <div class="notes-pane">
                 <div class="notes-pane-head">
                   <label for="day-notes-input" class="notes-pane-title">Day Notes</label>
                   <span class="pill ${isReadOnly ? 'pill-purple' : 'pill-accent'}">${isReadOnly ? `${escapeHtml(dayDate)} · Read-only` : `${escapeHtml(dayDate)} · Saved per day`}</span>
                 </div>
                 <p class="field-help" style="margin:0;">Saved separately with this bake day's snapshot (proof timing, oven behavior, drop notes).</p>
                 <textarea
                   id="day-notes-input"
                   class="notes-textarea"
                   rows="5"
                   data-action="edit-day-notes"
                   data-notes-field="dayNotes"
                   placeholder="${isReadOnly ? 'No notes recorded for this historical bake day.' : 'Jot notes for this bake day (e.g. proof finished early, humidity spikes, customer pickup notes)…'}"
                   ${isReadOnly ? 'readonly' : ''}
                 >${escapeHtml(dayNotes)}</textarea>
               </div>

               <div class="notes-pane">
                 <div class="notes-pane-head">
                   <label for="ongoing-notes-input" class="notes-pane-title">Ongoing Notes</label>
                   <span class="pill pill-purple">Persists across all days</span>
                 </div>
                 <p class="field-help" style="margin:0;">Stays with your planner across every bake day (recipe tweaks to try, oven quirks, reminders).</p>
                 <textarea
                   id="ongoing-notes-input"
                   class="notes-textarea"
                   rows="5"
                   data-action="edit-ongoing-notes"
                   data-notes-field="ongoingNotes"
                   placeholder="Jot ongoing bakery notes (e.g. oven runs 10°F hot, test lower sugar next drop, supplier reminders)…"
                 >${escapeHtml(ongoingNotes)}</textarea>
               </div>
             </div>`
      }
    </section>
  `;
}

// ======================= CONFIGURATION VIEW =======================

export function renderConfigView(state, highlightFlavorId) {
  return `
    <div class="config-stack">
      ${renderPreferencesSummaryCard(state)}
      ${renderStepsConfigCard(state)}
      ${renderEquipmentConfigCard(state)}
      ${renderDoughConfigCard(state)}
      ${renderFlavorsConfigCard(state, highlightFlavorId)}
      ${renderBackupConfigCard()}
    </div>
  `;
}

function renderPreferencesSummaryCard(state) {
  const { doughRecipe, equipment, fermentation, steps, flavors } = state;
  const stepMap = new Map(steps.map((s) => [s.id, s]));
  const totalBaseDough = doughRecipe.ingredients.reduce((s, i) => s + (Number(i.gramsPerBase) || 0), 0);
  const perBreadDough = (totalBaseDough / Math.max(1, doughRecipe.baseBatchSize || 8)).toFixed(1);
  const traySizesStr = (equipment.traySizes || [9, 12]).join(' or ');
  const bufferName = flavors.find((f) => f.id === equipment.bufferFlavorId)?.name || 'Original';
  const whipStep = stepMap.get('whip_cream');
  const coolStep = stepMap.get('cooling');
  const proofStep = stepMap.get('final_proof');
  const bakeStep = stepMap.get('baking');
  const shapeStep = stepMap.get('shaping');
  const fillStep = stepMap.get('filling');
  const packStep = stepMap.get('packing');
  const whipWhere =
    whipStep?.anchor === 'before_bake'
      ? 'in parallel during Final Proof (chilled until filling)'
      : whipStep?.anchor === 'before_fill'
      ? 'in parallel before Filling'
      : 'sequentially';

  const rules = [
    {
      title: 'Base Dough & Butter Core',
      detail: `70g recipe (${perBreadDough}g raw dough per bread, scaled from ${doughRecipe.baseBatchSize} breads) + ${doughRecipe.saltedButterPerBread}g salted butter rolled inside each bread.`,
    },
    {
      title: 'Whipped Cream Base & Flavors',
      detail: `Cream flavors share one combined whipped cream base (heavy cream + condensed milk whipped together once) and divide by weight before folding in flavorings. Whipping (${whipStep?.baseMinutes ?? 45}m) runs ${whipWhere}.`,
    },
    {
      title: 'Full-Tray Spacing, Auto-Buffering & Manual Override',
      detail: `Allowed full-tray sizes: ${traySizesStr} breads/tray (${equipment.traysPerOvenLoad} tray/load, ${bakeStep?.baseMinutes ?? 30}m/round). ${
        equipment.autoFillTrays !== false
          ? `Prefers fewer trays total and automatically buffers extra breads (${bufferName}) so there are zero unfilled trays.`
          : 'Auto-buffering is off (breads space evenly across the fewest trays).'
      } Use "Adjust Trays" in the Tray Plan banner anytime to override tray sizes, baking order, wave (Early vs. Fresh), or pickup assignment.`,
    },
    {
      title: 'Fresh Original Delay (5:00 PM & Pooled Late)',
      detail:
        equipment.bakeOriginalLast !== false
          ? `Delays Original breads to bake last (overlapping filling & flavored packing, finishing right before final packing) ONLY when the Original count fills a full pure-Original tray${
              equipment.delayOriginalAt5pmOnly !== false ? ' (for 5:00 PM and pooled late pickups; early pickups bake together)' : ''
            }. Mixed trays with flavored breads always bake early so flavored breads can cool.`
          : 'Disabled — all trays bake together in one wave.',
    },
    {
      title: 'Late Pickups (After 5:00 PM)',
      detail:
        equipment.poolLatePickupsAfter5pm !== false
          ? 'Prioritizes minimizing extra buffer breads & total trays: carves out full trays for late pickups to bake after 5:00 PM (delaying full Original trays too) and spills any partial-tray remainder into the 5:00 PM trays so zero extra breads are baked.'
          : 'Always scheduled as separate late pickup waves after 5:00 PM.',
    },
    {
      title: 'Cooling & Parallel Preheating',
      detail: `Flavored breads target ${coolStep?.baseMinutes ?? 60}m (${((coolStep?.baseMinutes ?? 60) / 60).toFixed(1).replace(/\.0$/, '')}h) cooling before filling as a soft limit — breads can be actively cooled when a late bake waits until after the ${equipment.pickupWindowMinutes ?? 20}m default pickup window. Oven preheat runs in parallel at the end of Final Proof.`,
    },
    {
      title: 'Fermentation, Temp & Humidity Formula',
      detail: `Baseline: ${proofStep?.baseMinutes ?? 150}m final proof & ${stepMap.get('bulk_rise')?.baseMinutes ?? 60}m bulk rise in a sealed proofing box (~85%+ RH, zero skinning) at ${equipment.referenceTempF}°F, 100% yeast (room default: ${equipment.referenceHumidityPct ?? 73}% RH Seattle avg). Auto-scaling applies Q10 yeast kinetics (Q10 = 2.2 per 18°F) and inverse yeast scaling (100/yeast%); unchecking Sealed Proofing Box adds open-air evaporative cooling (T_eff = T − 6°F·(1−RH)) and low-RH skinning resistance (<78% RH). Overnight mode uses 25% yeast at room temperature (~10h at 73°F, no fridge chill or warm-up needed).`,
    },
    {
      title: 'Batch-Scaled Step Durations & Pickup Windows',
      detail: `Mixing ${stepMap.get('mixing')?.baseMinutes ?? 15}m/mixer batch · Bulk rise ${stepMap.get('bulk_rise')?.baseMinutes ?? 60}m fixed · Shaping ${shapeStep?.baseMinutes ?? 60}m/${shapeStep?.referenceBatch ?? 48} breads · Filling ${fillStep?.baseMinutes ?? 30}m/${fillStep?.referenceBatch ?? 48} filled · Packing ${packStep?.baseMinutes ?? 15}m/${packStep?.referenceBatch ?? 48} breads · Packing finishes ${equipment.pickupBufferMinutes ?? 15}m before pickup · Busy ${equipment.pickupWindowMinutes ?? 20}m during default pickup (later bakes wait until after, trimming buffer/cooling if needed).`,
    },
    {
      title: 'Orders, Timezone, Notes & Daily History',
      detail: `Boxes of 4 or 6 breads (manual or Hotplate PDF/CSV upload), all times in PST (America/Los_Angeles) defaulting to 5:00 PM today. Each bake day saves separately to disk (data/days/YYYY-MM-DD.json) with its own Day Notes and frozen recipe snapshot, alongside persistent Ongoing Notes across all days.`,
    },
  ];

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Active Baking Rules &amp; Preferences Reference</h2>
          <p class="card-subtitle">Live summary of all bakery rules and preferences currently driving the calculator and schedule. Edit any parameter below.</p>
        </div>
      </div>
      <div class="prefs-ref-grid">
        ${rules
          .map(
            (r) => `
            <div class="prefs-ref-item">
              <div class="prefs-ref-title">${escapeHtml(r.title)}</div>
              <div class="prefs-ref-detail">${escapeHtml(r.detail)}</div>
            </div>`
          )
          .join('')}
      </div>
    </section>
  `;
}

function renderStepsConfigCard(state) {
  const rows = state.steps
    .map((s) => {
      const scalingOptions = Object.entries(SCALING_LABELS)
        .map(([val, lbl]) => `<option value="${val}" ${s.scalingMode === val ? 'selected' : ''}>${lbl}</option>`)
        .join('');
      const anchorOptions = Object.entries(ANCHOR_LABELS)
        .map(([val, lbl]) => `<option value="${val}" ${s.anchor === val ? 'selected' : ''}>${lbl}</option>`)
        .join('');
      const usesRefBatch = s.scalingMode.startsWith('linear_');

      return `
        <tr>
          <td style="text-align:center;">
            <input type="checkbox" class="ing-check" data-action="cfg-step-bool" data-step-id="${escapeHtml(s.id)}" data-field="enabled" ${s.enabled ? 'checked' : ''} />
          </td>
          <td>
            <input type="text" class="input input-sm" style="width:100%; min-width:170px;" data-action="cfg-step-text" data-step-id="${escapeHtml(s.id)}" data-field="name" value="${escapeHtml(s.name)}" />
          </td>
          <td>
            <input type="number" class="input input-sm input-num" min="0" max="1440" step="1" data-action="cfg-step-num" data-step-id="${escapeHtml(s.id)}" data-field="baseMinutes" value="${s.baseMinutes}" />
          </td>
          <td>
            <select class="select input-sm" data-action="cfg-step-text" data-step-id="${escapeHtml(s.id)}" data-field="scalingMode">${scalingOptions}</select>
          </td>
          <td>
            <input type="number" class="input input-sm input-num" min="1" max="500" step="1" ${usesRefBatch ? '' : 'disabled style="opacity:0.45;"'} data-action="cfg-step-num" data-step-id="${escapeHtml(s.id)}" data-field="referenceBatch" value="${s.referenceBatch}" />
          </td>
          <td>
            <input type="number" class="input input-sm input-num" min="0" max="240" step="1" data-action="cfg-step-num" data-step-id="${escapeHtml(s.id)}" data-field="minMinutes" value="${s.minMinutes ?? 0}" />
          </td>
          <td>
            <select class="select input-sm" data-action="cfg-step-text" data-step-id="${escapeHtml(s.id)}" data-field="anchor">${anchorOptions}</select>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Step Timings &amp; Scaling Rules</h2>
          <p class="card-subtitle">Every step is configurable. Linear steps scale proportionally from their reference batch size (e.g., 48 breads). Parallel steps overlap with the main dough chain.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="config-table">
          <thead>
            <tr>
              <th>On</th>
              <th>Step Name</th>
              <th>Base (min)</th>
              <th>Scaling Mode</th>
              <th>Ref Batch</th>
              <th>Min (min)</th>
              <th>Schedule Position</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderEquipmentConfigCard(state) {
  const { equipment, fermentation } = state;
  const traySizesStr = (Array.isArray(equipment.traySizes) ? equipment.traySizes : [9, 12]).join(', ');
  const bufferOptions = state.flavors
    .map(
      (f) =>
        `<option value="${escapeHtml(f.id)}" ${f.id === (equipment.bufferFlavorId || 'original') ? 'selected' : ''}>${escapeHtml(f.name)}</option>`
    )
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Equipment &amp; Fermentation Settings</h2>
          <p class="card-subtitle">Configure allowed full-tray sizes, buffer allocation, mixer batch splitting, and proof temperature baseline.</p>
        </div>
      </div>
      <div class="config-grid-2">
        <div class="field-card">
          <label for="cfg-tray-sizes">Allowed Full-Tray Sizes (comma-separated)</label>
          <input id="cfg-tray-sizes" type="text" class="input" data-action="cfg-tray-sizes-list" value="${escapeHtml(traySizesStr)}" placeholder="9, 12" />
          <span class="field-help">Optimizer minimizes total trays first, then minimizes buffer breads so every tray is full (e.g. 9, 12).</span>
        </div>
        <div class="field-card">
          <label for="cfg-buffer-flavor">Buffer Bread Flavor &amp; Bake Preferences</label>
          <select id="cfg-buffer-flavor" class="select" data-action="set-buffer-flavor">${bufferOptions}</select>
          <label class="checkbox-pill" style="margin-top:4px;">
            <input type="checkbox" data-action="toggle-auto-fill-trays" ${equipment.autoFillTrays !== false ? 'checked' : ''} />
            Automatically buffer to full trays
          </label>
          <label class="checkbox-pill">
            <input type="checkbox" data-action="toggle-bake-original-last" ${equipment.bakeOriginalLast !== false ? 'checked' : ''} />
            Delay full Original trays (mixed trays bake early)
          </label>
          <label class="checkbox-pill">
            <input type="checkbox" data-action="toggle-delay-5pm-only" ${equipment.delayOriginalAt5pmOnly !== false ? 'checked' : ''} />
            Apply fresh Original delay to 5:00 PM &amp; pooled late pickups only (not early pickups)
          </label>
          <label class="checkbox-pill">
            <input type="checkbox" data-action="toggle-pool-late-pickups" ${equipment.poolLatePickupsAfter5pm !== false ? 'checked' : ''} />
            Late pickups after 5:00 PM: bake after 5:00 PM when zero extra buffer; otherwise pool with 5:00 PM
          </label>
        </div>
        <div class="field-card">
          <label for="cfg-trays-load">Trays Baked per Oven Load</label>
          <input id="cfg-trays-load" type="number" class="input" min="1" max="12" step="1" data-action="set-equip-field" data-field="traysPerOvenLoad" value="${equipment.traysPerOvenLoad}" />
          <span class="field-help">Set to 2 if you bake two trays simultaneously.</span>
        </div>
        <div class="field-card">
          <label for="cfg-mixer-max">Max Breads per Mixer Bowl (0 = no split)</label>
          <input id="cfg-mixer-max" type="number" class="input" min="0" max="500" step="1" data-action="set-equip-field" data-field="mixerMaxBreads" value="${equipment.mixerMaxBreads}" />
          <span class="field-help">Automatically divides dough evenly into multiple mixer batches and scales mixing time.</span>
        </div>
        <div class="field-card">
          <label for="cfg-ref-temp">Baseline Proof Temp (°F) &amp; Humidity (% RH)</label>
          <div style="display:flex; gap:8px;">
            <input id="cfg-ref-temp" type="number" class="input" style="flex:1;" min="60" max="90" step="1" data-action="set-equip-field" data-field="referenceTempF" value="${equipment.referenceTempF}" title="Baseline proof temperature (°F)" />
            <input id="cfg-ref-hum" type="number" class="input" style="flex:1;" min="10" max="100" step="1" data-action="set-equip-field" data-field="referenceHumidityPct" value="${equipment.referenceHumidityPct ?? 73}" title="Baseline proof humidity (% RH)" />
          </div>
          <span class="field-help">Reference temp &amp; humidity where Final Proof takes its base duration (default 73°F, 73% RH Seattle avg = 2.5 hrs).</span>
        </div>
        <div class="field-card">
          <label for="cfg-pickup-buf">Pre-Pickup Buffer &amp; Busy Pickup Window (min)</label>
          <div style="display:flex; gap:8px;">
            <input id="cfg-pickup-buf" type="number" class="input" style="flex:1;" min="0" max="120" step="5" data-action="set-equip-field" data-field="pickupBufferMinutes" value="${equipment.pickupBufferMinutes ?? 15}" title="Pre-pickup packing buffer (minutes)" />
            <input id="cfg-pickup-win" type="number" class="input" style="flex:1;" min="0" max="120" step="5" data-action="set-equip-field" data-field="pickupWindowMinutes" value="${equipment.pickupWindowMinutes ?? 20}" title="Busy duration at default pickup time (minutes)" />
          </div>
          <span class="field-help">Finish packing ${equipment.pickupBufferMinutes ?? 15}m early; busy ${equipment.pickupWindowMinutes ?? 20}m doing default pickups (later bakes wait until after).</span>
        </div>
        <div class="field-card">
          <label for="cfg-bake-temp">Oven Bake Temperature (°F)</label>
          <input id="cfg-bake-temp" type="number" class="input" min="250" max="500" step="5" data-action="set-equip-field" data-field="bakeTempF" value="${equipment.bakeTempF}" />
          <span class="field-help">Displayed on the schedule and printable bake sheet.</span>
        </div>
        <div class="field-card">
          <label for="cfg-overnight-hrs">Manual Overnight Proof Duration (hours)</label>
          <input id="cfg-overnight-hrs" type="number" class="input" min="2" max="24" step="0.5" data-action="set-ferment-field" data-field="overnightChillHours" value="${fermentation.overnightChillHours}" />
          <span class="field-help">Used in Overnight (Room Temp) mode only if Auto-scale proof is turned off (otherwise calculated from Room °F &amp; Yeast %).</span>
        </div>
      </div>
    </section>
  `;
}

function renderDoughConfigCard(state) {
  const { doughRecipe } = state;
  const baseBatch = Math.max(1, Number(doughRecipe.baseBatchSize) || 8);

  const rows = doughRecipe.ingredients
    .map((ing) => {
      const perBread = ((Number(ing.gramsPerBase) || 0) / baseBatch).toFixed(3).replace(/\.?0+$/, '');
      return `
        <tr>
          <td>
            <input type="text" class="input input-sm" style="width:100%;" data-action="cfg-dough-text" data-ing-id="${escapeHtml(ing.id)}" data-field="name" value="${escapeHtml(ing.name)}" />
          </td>
          <td>
            <input type="number" class="input input-sm input-num" min="0" max="10000" step="0.1" data-action="cfg-dough-num" data-ing-id="${escapeHtml(ing.id)}" data-field="gramsPerBase" value="${ing.gramsPerBase}" />
          </td>
          <td style="font-family:var(--font-mono); color:var(--ink-secondary);">${perBread} g / bread</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Base 70g Dough &amp; Salted Butter Recipe</h2>
          <p class="card-subtitle">Edit grams per base batch (default 8 breads) and the salted butter rolled inside each bread.</p>
        </div>
        <div class="inline-fields" style="margin-top:0;">
          <label class="mini-field">
            Base batch
            <input type="number" min="1" max="100" step="1" data-action="cfg-dough-meta" data-field="baseBatchSize" value="${doughRecipe.baseBatchSize}" /> breads
          </label>
          <label class="mini-field">
            Salted butter core
            <input type="number" min="0" max="100" step="0.5" data-action="cfg-dough-meta" data-field="saltedButterPerBread" value="${doughRecipe.saltedButterPerBread}" /> g/bread
          </label>
        </div>
      </div>

      <div class="table-wrap">
        <table class="config-table">
          <thead>
            <tr>
              <th>Ingredient</th>
              <th>Grams per ${baseBatch} breads</th>
              <th>Computed per bread</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderFlavorsConfigCard(state, highlightFlavorId) {
  const cards = state.flavors
    .map((f) => {
      const ingRows = f.ingredients
        .map(
          (ing, idx) => `
          <div class="flavor-ing-row">
            <input type="text" class="input input-sm" placeholder="Ingredient" data-action="cfg-flavor-ing-text" data-flavor-id="${escapeHtml(f.id)}" data-idx="${idx}" data-field="name" value="${escapeHtml(ing.name)}" />
            <input type="number" class="input input-sm input-num" min="0" max="2000" step="0.1" placeholder="g" data-action="cfg-flavor-ing-num" data-flavor-id="${escapeHtml(f.id)}" data-idx="${idx}" data-field="gramsPerBread" value="${ing.gramsPerBread}" title="Grams per bread" />
            <label class="checkbox-pill" title="Include in combined whipped cream base bowl">
              <input type="checkbox" data-action="cfg-flavor-ing-bool" data-flavor-id="${escapeHtml(f.id)}" data-idx="${idx}" data-field="isCreamBase" ${ing.isCreamBase ? 'checked' : ''} />
              Base
            </label>
            <button class="btn btn-ghost btn-xs" data-action="cfg-remove-flavor-ing" data-flavor-id="${escapeHtml(f.id)}" data-idx="${idx}" title="Remove ingredient">✕</button>
          </div>`
        )
        .join('');

      return `
        <div id="cfg-flavor-${escapeHtml(f.id)}" class="flavor-editor-card ${highlightFlavorId === f.id ? 'is-highlighted' : ''}">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px; flex:1;">
              <input type="color" value="${escapeHtml(f.accent || '#C4762C')}" data-action="cfg-flavor-text" data-flavor-id="${escapeHtml(f.id)}" data-field="accent" style="width:28px; height:28px; border:none; background:none; cursor:pointer;" title="Flavor accent color" />
              <input type="text" class="input input-sm" style="font-weight:700; flex:1;" data-action="cfg-flavor-text" data-flavor-id="${escapeHtml(f.id)}" data-field="name" value="${escapeHtml(f.name)}" />
            </div>
            ${
              f.id !== 'original'
                ? `<button class="btn btn-ghost btn-xs" data-action="cfg-delete-flavor" data-flavor-id="${escapeHtml(f.id)}" title="Delete flavor">Delete</button>`
                : ''
            }
          </div>

          <div class="inline-fields" style="margin-top:0;">
            <label class="checkbox-pill">
              <input type="checkbox" data-action="cfg-flavor-bool" data-flavor-id="${escapeHtml(f.id)}" data-field="needsFilling" ${f.needsFilling ? 'checked' : ''} />
              Requires filling step
            </label>
            <label class="checkbox-pill">
              <input type="checkbox" data-action="cfg-flavor-bool" data-flavor-id="${escapeHtml(f.id)}" data-field="usesCreamBase" ${f.usesCreamBase ? 'checked' : ''} />
              Uses whipped cream base
            </label>
          </div>

          <div style="display:flex; flex-direction:column; gap:6px;">
            ${
              f.ingredients.length > 0
                ? `<div class="flavor-ing-row" style="font-size:11px; color:var(--ink-muted); font-weight:700;">
                     <span>Ingredient</span><span style="text-align:right;">g / bread</span><span>Cream</span><span></span>
                   </div>
                   ${ingRows}`
                : `<span class="field-help">No filling ingredients (plain salt bread).</span>`
            }
          </div>

          <div>
            <button class="btn btn-secondary btn-xs" data-action="cfg-add-flavor-ing" data-flavor-id="${escapeHtml(f.id)}">+ Add Ingredient</button>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Flavor Variations (Per-Bread Filling Amounts)</h2>
          <p class="card-subtitle">All cream amounts are per bread. Ingredients marked <strong>Base</strong> are combined into one whipped cream bowl. Enter amounts for Corn, Egg Sando, and EBTB anytime.</p>
        </div>
        <button class="btn btn-primary btn-xs" data-action="cfg-add-flavor">+ Add Custom Flavor</button>
      </div>
      <div class="flavor-editor-grid">${cards}</div>
    </section>
  `;
}

function renderBackupConfigCard() {
  return `
    <section class="card">
      <div class="card-header" style="margin-bottom:0;">
        <div>
          <h2 class="card-title">Save, Import &amp; Reset</h2>
          <p class="card-subtitle">All changes save automatically in your browser. Export JSON to share or back up your setup.</p>
        </div>
        <div class="inline-fields" style="margin-top:0;">
          <button class="btn btn-secondary" data-action="export-json">Export Config JSON</button>
          <label class="btn btn-secondary" style="cursor:pointer;">
            Import JSON
            <input type="file" accept="application/json" data-action="import-json" style="display:none;" />
          </label>
          <button class="btn btn-danger" data-action="reset-defaults">Reset to twenty2 Defaults</button>
        </div>
      </div>
    </section>
  `;
}
