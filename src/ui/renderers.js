// Modular DOM renderers for Bake Planner and Configuration views.

import {
  formatClock,
  formatDateTimeShort,
  formatDuration,
  formatWeight,
  getDayOffsetLabel,
} from '../engine/calculator.js';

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
  before_bake: 'Parallel · End at Baking',
  before_fill: 'Parallel · End at Filling',
};

const TRACK_LABELS = {
  dough: 'Dough & Proof',
  oven: 'Oven',
  filling: 'Cream & Filling',
  packing: 'Packing',
};

export function renderPlannerView(state, ing, schedule, uiLocal) {
  return `
    ${renderControlsCard(state, ing, schedule)}
    ${renderBoxesPlannerCard(state, ing, schedule)}
    ${
      ing.totalBreads <= 0
        ? `<section class="card empty-state">
             <h3>Add boxes to plan your bake</h3>
             <p>Tap <strong>+ Box of 4</strong> or <strong>+ Box of 6</strong> above and pick the breads inside each box to calculate ingredients and a parallel baking timeline.</p>
           </section>`
        : `<div class="workspace-grid">
             ${renderScheduleCard(state, ing, schedule)}
             ${renderIngredientsCard(state, ing, uiLocal)}
           </div>`
    }
  `;
}

function renderControlsCard(state, ing, schedule) {
  const { fermentation, equipment, targetFinish } = state;
  const isOvernight = fermentation.mode === 'overnight';
  const activeSizes = Array.isArray(equipment.traySizes) ? equipment.traySizes : [9, 12];
  const displaySizes = Array.from(new Set([9, 12, ...activeSizes])).sort((a, b) => a - b);
  const autoFill = equipment.autoFillTrays !== false;
  const tp = ing.trayPlan;

  const traySummaryText = schedule.empty
    ? 'Add boxes to optimize tray spacing'
    : tp.bufferBreads > 0
    ? `${tp.trayCount} full ${tp.trayCount === 1 ? 'tray' : 'trays'} (${tp.layoutLabel}) · +${tp.bufferBreads} buffer → ${tp.totalBakedBreads} baked`
    : `${tp.trayCount} ${tp.allTraysFull ? 'full ' : ''}${tp.trayCount === 1 ? 'tray' : 'trays'} (${tp.layoutLabel}) · ${schedule.ovenRounds} oven ${schedule.ovenRounds === 1 ? 'round' : 'rounds'}`;

  return `
    <section class="card no-print">
      <div class="controls-grid">
        <div class="control-group">
          <span class="control-label">Default Pickup Time</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <input
              type="datetime-local"
              class="input"
              style="flex:1; min-width:185px;"
              data-action="set-finish"
              value="${escapeHtml(targetFinish)}"
            />
            <button
              class="btn btn-secondary btn-xs"
              data-action="apply-default-time-all"
              title="Set every box's pickup time to this date & time"
            >Apply to all</button>
          </div>
          <span class="field-help">New boxes default to this time (5:00 PM). Override any box individually below.</span>
        </div>

        <div class="control-group">
          <span class="control-label">Fermentation &amp; Yeast</span>
          <div class="segmented" role="group" aria-label="Fermentation mode">
            <button class="seg-btn ${fermentation.mode === 'same_day' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="same_day">
              Same-Day (100% yeast)
            </button>
            <button class="seg-btn ${fermentation.mode === 'overnight' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="overnight">
              Overnight (25% yeast)
            </button>
            <button class="seg-btn ${fermentation.mode === 'custom' ? 'is-active' : ''}" data-action="set-ferment-mode" data-mode="custom">
              Custom
            </button>
          </div>

          <div class="inline-fields">
            <label class="mini-field" title="Percentage of standard yeast recipe">
              Yeast
              <input type="number" min="5" max="200" step="1" data-action="set-ferment-field" data-field="yeastPercent" value="${fermentation.yeastPercent}" />%
            </label>
            ${
              isOvernight
                ? `<label class="mini-field" title="Hours dough rests in fridge">
                     Fridge
                     <input type="number" min="2" max="24" step="0.5" data-action="set-ferment-field" data-field="overnightChillHours" value="${fermentation.overnightChillHours}" />h
                   </label>
                   <label class="mini-field" title="Morning warm-up & proof before baking">
                     Warm-up
                     <input type="number" min="0" max="180" step="5" data-action="set-ferment-field" data-field="overnightWarmupMinutes" value="${fermentation.overnightWarmupMinutes}" />m
                   </label>`
                : `<label class="mini-field" title="Kitchen ambient temperature (73°F baseline = 2.5h proof)">
                     Room
                     <input type="number" min="55" max="95" step="1" data-action="set-ferment-field" data-field="ambientTempF" value="${fermentation.ambientTempF}" />°F
                   </label>
                   <label class="mini-field" title="Kitchen or proofer relative humidity (% RH)">
                     Humidity
                     <input type="number" min="10" max="100" step="1" data-action="set-ferment-field" data-field="ambientHumidityPct" value="${fermentation.ambientHumidityPct ?? 60}" />%
                   </label>
                   <label class="checkbox-pill" title="Automatically adjust final proof duration based on temperature, humidity, and yeast %">
                     <input type="checkbox" data-action="toggle-auto-proof" ${fermentation.autoAdjustProof ? 'checked' : ''} />
                     Auto-scale proof
                   </label>`
            }
          </div>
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
                >${isOn ? '✓ ' : ''}${sz}/tray</button>`;
              })
              .join('')}
            <label class="mini-field" title="How many trays bake at the same time in your oven">
              Trays/load
              <input type="number" min="1" max="8" step="1" data-action="set-equip-field" data-field="traysPerOvenLoad" value="${equipment.traysPerOvenLoad}" />
            </label>
          </div>
          <label class="checkbox-pill" title="Automatically buffer extra breads so every tray is completely full while minimizing total trays">
            <input type="checkbox" data-action="toggle-auto-fill-trays" ${autoFill ? 'checked' : ''} />
            Buffer to full trays (fewest trays, no partial trays)
          </label>
          <label class="checkbox-pill" title="Delay Original breads only when they fill a full tray; mixed trays with flavored breads bake early so flavored breads cool">
            <input type="checkbox" data-action="toggle-bake-original-last" ${equipment.bakeOriginalLast !== false ? 'checked' : ''} />
            Delay full Original trays (bake freshest last)
          </label>
          <span class="field-help">${escapeHtml(traySummaryText)}</span>
        </div>
      </div>
    </section>
  `;
}

function renderBoxesPlannerCard(state, ing, schedule) {
  const tp = ing.trayPlan;
  const boxes = Array.isArray(state.boxes) ? state.boxes : [];
  const flavorById = new Map(state.flavors.map((f) => [f.id, f]));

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

  const bufferBannerHtml =
    ing.bufferBreads > 0
      ? `<div class="buffer-banner">
           <div>
             <strong>Full-tray buffer active:</strong> Ordered <strong>${ing.targetBreads}</strong> + <strong>${ing.bufferBreads} buffer</strong> = <strong>${ing.totalBreads} total baked</strong> across <strong>${tp.trayCount} full trays (${escapeHtml(tp.layoutLabel)})</strong> — zero unfilled trays.
           </div>
           <label style="display:inline-flex; align-items:center; gap:6px; font-weight:600;" class="no-print">
             Buffer flavor:
             <select class="select input-sm" data-action="set-buffer-flavor">${bufferFlavorOptions}</select>
           </label>
         </div>`
      : '';

  const boxCardsHtml = boxes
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

      const selectedChipsHtml = state.flavors
        .map((f) => {
          const qty = Math.max(0, Math.floor(Number(items[f.id]) || 0));
          if (qty <= 0) return '';
          return `
            <span class="box-bread-chip">
              <span class="flavor-dot" style="background:${escapeHtml(f.accent)}"></span>
              <span>${escapeHtml(f.name)}</span>
              <button class="box-bread-chip-btn no-print" data-action="delta-box-item" data-box-id="${escapeHtml(box.id)}" data-flavor-id="${escapeHtml(f.id)}" data-delta="-1" aria-label="Remove 1 ${escapeHtml(f.name)}">−</button>
              <span class="box-bread-count">${qty}</span>
              <button class="box-bread-chip-btn no-print" data-action="delta-box-item" data-box-id="${escapeHtml(box.id)}" data-flavor-id="${escapeHtml(f.id)}" data-delta="1" aria-label="Add 1 ${escapeHtml(f.name)}">+</button>
            </span>
          `;
        })
        .join('');

      const addPaletteHtml = state.flavors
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
        .join('');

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
            />
            <div class="box-size-toggle no-print" role="group" aria-label="Box size">
              <button class="box-size-btn ${sz === 4 ? 'is-active' : ''}" data-action="set-box-size" data-box-id="${escapeHtml(box.id)}" data-size="4">4-pk</button>
              <button class="box-size-btn ${sz === 6 ? 'is-active' : ''}" data-action="set-box-size" data-box-id="${escapeHtml(box.id)}" data-size="6">6-pk</button>
            </div>
            <span class="box-fill-badge ${fillState}">${fillLabel}</span>
          </div>

          <div class="box-time-row">
            <input
              type="datetime-local"
              class="box-time-input"
              data-action="set-box-time"
              data-box-id="${escapeHtml(box.id)}"
              value="${escapeHtml(box.pickupTime || state.targetFinish)}"
              aria-label="Pickup time for ${escapeHtml(box.name)}"
            />
            <div class="time-chip-group no-print" title="Quick pickup time on same date">
              <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="13">1p</button>
              <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="14">2p</button>
              <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="15">3p</button>
              <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="17">5p</button>
              <button class="time-chip" data-action="set-box-hour" data-box-id="${escapeHtml(box.id)}" data-hour="18">6p</button>
            </div>
          </div>

          <div class="box-items-list">
            ${
              selectedChipsHtml ||
              `<span class="field-help">No breads yet — tap flavors below to fill this ${sz}-pack.</span>`
            }
          </div>

          <div class="box-add-palette no-print">${addPaletteHtml}</div>

          <div class="box-card-foot no-print">
            <div style="display:flex; gap:4px;">
              <button class="btn btn-secondary btn-xs" data-action="duplicate-box" data-box-id="${escapeHtml(box.id)}" title="Duplicate this box">Duplicate</button>
              <button class="btn btn-ghost btn-xs" data-action="clear-box-items" data-box-id="${escapeHtml(box.id)}">Empty</button>
            </div>
            <button class="btn btn-ghost btn-xs" style="color:var(--danger);" data-action="delete-box" data-box-id="${escapeHtml(box.id)}">Remove</button>
          </div>
        </div>
      `;
    })
    .join('');

  // Compact flavor totals summary across all boxes
  const flavorTotalsHtml = ing.activeFlavors
    .map((f) => {
      const nonOpt = f.ingredients.filter((i) => !i.optional);
      const isUnconfigured = f.needsFilling && nonOpt.every((i) => (Number(i.gramsPerBread) || 0) <= 0);
      return `
        <span class="pill">
          <span class="flavor-dot" style="background:${escapeHtml(f.accent)}; width:8px; height:8px;"></span>
          ${escapeHtml(f.name)}: <strong>${f.count}</strong>${f.bufferCount > 0 ? ` <span style="color:var(--warning);">(+${f.bufferCount} buf)</span>` : ''}
          ${
            isUnconfigured
              ? `<button class="flavor-placeholder-link no-print" style="margin-left:4px;" data-action="jump-config-flavor" data-flavor-id="${escapeHtml(f.id)}">Set g →</button>`
              : ''
          }
        </span>
      `;
    })
    .join('');

  return `
    <section class="card">
      <div class="card-header">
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
            <span class="pill">${escapeHtml(pickupTimesSummary)}</span>
            ${
              !schedule.empty
                ? `<span class="pill">Trays: ${escapeHtml(tp.layoutLabel)} (${tp.trayCount})</span>`
                : ''
            }
          </div>
        </div>

        <div class="preset-row no-print">
          <button class="btn btn-primary btn-xs" data-action="add-box" data-size="4">+ Box of 4</button>
          <button class="btn btn-primary btn-xs" data-action="add-box" data-size="6">+ Box of 6</button>
          <button class="btn btn-secondary btn-xs" data-action="load-sample-boxes" title="Load default 48-bread drop (6×6-pk + 3×4-pk)">Sample 48</button>
          <button class="btn btn-ghost btn-xs" data-action="clear-all-boxes">Clear All</button>
        </div>
      </div>

      ${bufferBannerHtml}

      ${
        boxes.length > 0
          ? `<div class="box-grid">${boxCardsHtml}</div>`
          : `<div class="empty-state" style="padding:24px 12px;">
               <p style="margin:0;">No boxes added yet. Click <strong>+ Box of 4</strong> or <strong>+ Box of 6</strong> to add customer orders.</p>
             </div>`
      }

      ${
        flavorTotalsHtml
          ? `<div class="flavor-totals-bar">
               <span class="control-label" style="margin-right:4px;">Totals by flavor:</span>
               ${flavorTotalsHtml}
             </div>`
          : ''
      }
    </section>
  `;
}

function renderScheduleCard(state, ing, schedule) {
  const startMixLabel = formatDateTimeShort(schedule.scheduleStartMs, schedule.targetFinishMs);
  const startDay = getDayOffsetLabel(schedule.scheduleStartMs, schedule.targetFinishMs);
  const bakeStartLabel = schedule.milestones.bakeStartMs
    ? formatDateTimeShort(schedule.milestones.bakeStartMs, schedule.targetFinishMs)
    : '—';
  const finishClock = formatClock(schedule.targetFinishMs);
  const finishDate = new Date(schedule.targetFinishMs).toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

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
            aria-label="Mark ${escapeHtml(step.name)} complete"
          />
          <div class="step-time">
            ${dayLbl !== 'Bake day' ? `<span class="step-day">${escapeHtml(dayLbl)}</span>` : ''}
            ${startClock} → ${endClock}
          </div>
          <div>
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

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Baking Schedule</h2>
          <p class="card-subtitle">${
            schedule.multiPickup
              ? `Multi-pickup schedule (${schedule.pickupCount} pickup times · ${formatClock(schedule.earliestFinishMs)} to ${finishClock}) with parallel tracks`
              : `Backward-scheduled from ${escapeHtml(finishDate)} at ${finishClock} with parallel tracks`
          }</p>
        </div>
        <button class="btn btn-ghost btn-xs no-print" data-action="clear-step-checks">Reset checks</button>
      </div>

      <div class="kpi-grid">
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
          <div class="kpi-label">${schedule.multiPickup ? 'Pickups' : 'Target Finish'}</div>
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

      <div class="step-list">${stepsHtml}</div>
    </section>
  `;
}

const SHORT_BAR_LABELS = {
  mixing: 'Mix',
  bulk_rise: 'Bulk',
  shaping: 'Shape',
  final_proof: 'Proof',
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
              class="gantt-bar ${s.isParallel ? 'is-parallel' : ''}"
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

function renderIngredientsCard(state, ing, uiLocal) {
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
            <input type="checkbox" class="ing-check" data-action="toggle-ing-check" data-ing-key="dough_${escapeHtml(item.id)}" ${checked ? 'checked' : ''} />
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

  return `
    <section class="card ing-section">
      <div class="card-header" style="margin-bottom:0;">
        <div>
          <h2 class="card-title">Ingredients &amp; Weighing</h2>
          <p class="card-subtitle">${formatWeight(ing.doughPerBreadGrams, r)} g dough + ${ing.saltedButter.perBread} g butter core per bread</p>
        </div>
        <div class="inline-fields no-print" style="margin-top:0;">
          <div class="segmented" title="Weight rounding">
            <button class="seg-btn ${r === '1' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="1">1g</button>
            <button class="seg-btn ${r === '0.1' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="0.1">0.1g</button>
            <button class="seg-btn ${r === 'exact' ? 'is-active' : ''}" data-action="set-rounding" data-rounding="exact">Exact</button>
          </div>
          <label class="checkbox-pill">
            <input type="checkbox" data-action="toggle-bakers-pct" ${showBP ? 'checked' : ''} />
            Baker's %
          </label>
        </div>
      </div>

      ${mixerBannerHtml}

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
      ${otherFillingsHtml}
    </section>
  `;
}

// ======================= CONFIGURATION VIEW =======================

export function renderConfigView(state, highlightFlavorId) {
  return `
    <div class="config-stack">
      ${renderStepsConfigCard(state)}
      ${renderEquipmentConfigCard(state)}
      ${renderDoughConfigCard(state)}
      ${renderFlavorsConfigCard(state, highlightFlavorId)}
      ${renderBackupConfigCard()}
    </div>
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
            Delay full Original trays (bake freshest last; mixed trays bake early)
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
            <input id="cfg-ref-hum" type="number" class="input" style="flex:1;" min="10" max="100" step="1" data-action="set-equip-field" data-field="referenceHumidityPct" value="${equipment.referenceHumidityPct ?? 60}" title="Baseline proof humidity (% RH)" />
          </div>
          <span class="field-help">Reference temp &amp; humidity where Final Proof takes its base duration (default 73°F, 60% RH = 2.5 hrs).</span>
        </div>
        <div class="field-card">
          <label for="cfg-bake-temp">Oven Bake Temperature (°F)</label>
          <input id="cfg-bake-temp" type="number" class="input" min="250" max="500" step="5" data-action="set-equip-field" data-field="bakeTempF" value="${equipment.bakeTempF}" />
          <span class="field-help">Displayed on the schedule and printable bake sheet.</span>
        </div>
        <div class="field-card">
          <label for="cfg-overnight-hrs">Overnight Fridge Hours / Morning Warm-up (min)</label>
          <div style="display:flex; gap:8px;">
            <input id="cfg-overnight-hrs" type="number" class="input" style="flex:1;" min="2" max="24" step="0.5" data-action="set-ferment-field" data-field="overnightChillHours" value="${fermentation.overnightChillHours}" />
            <input type="number" class="input" style="flex:1;" min="0" max="180" step="5" data-action="set-ferment-field" data-field="overnightWarmupMinutes" value="${fermentation.overnightWarmupMinutes}" />
          </div>
          <span class="field-help">Used when Fermentation Mode is set to Overnight.</span>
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
