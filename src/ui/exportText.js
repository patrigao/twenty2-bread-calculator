// Generates a clean copyable plain-text bake sheet & box packing list for kitchen use.

import {
  formatClock,
  formatDateTimeShort,
  formatDuration,
  formatWeight,
} from '../engine/calculator.js';
import { formatPacificFullDateTimeWithTz, getPacificTzLabel } from '../engine/time.js';

export function buildBakeSheetText(state, ing, schedule) {
  const r = state.ui.rounding;
  const lines = [];
  const flavorNameById = new Map(state.flavors.map((f) => [f.id, f.name]));

  const tzLabel = getPacificTzLabel(schedule.targetFinishMs);
  lines.push(`TWENTY2 SALT BREAD BAKE SHEET`);
  if (schedule.multiPickup) {
    lines.push(
      `Pickups (${schedule.pickupCount}, ${tzLabel}): ${ing.activePickups
        .map((p) => `${formatClock(p.finishMs)} (${p.targetBreads} breads, ${p.boxLabel})`)
        .join(' | ')}`
    );
  } else {
    const finishStr = formatPacificFullDateTimeWithTz(schedule.targetFinishMs);
    lines.push(`Pickup Time: ${finishStr}`);
  }

  if (ing.bufferBreads > 0) {
    lines.push(
      `Total Batch: ${ing.totalBreads} baked (${ing.targetBreads} ordered + ${ing.bufferBreads} ${ing.bufferFlavorName} buffer · ${ing.boxTotals.label})`
    );
  } else {
    lines.push(`Total Batch: ${ing.totalBreads} breads (${ing.boxTotals.label} · ${ing.filledBreads} filled, ${ing.plainBreads} plain)`);
  }
  lines.push(
    `Flavors: ${
      ing.activeFlavors
        .map((f) => `${f.name} ×${f.count}${f.bufferCount > 0 ? ` (+${f.bufferCount} buf)` : ''}`)
        .join(', ') || 'None'
    }`
  );
  const fermentModeLabel =
    state.fermentation.mode === 'overnight'
      ? 'Overnight (Room Temp)'
      : state.fermentation.mode === 'custom'
      ? 'Custom'
      : 'Same-Day';
  lines.push(
    `Fermentation: ${fermentModeLabel} · ${state.fermentation.yeastPercent}% yeast · ${state.fermentation.ambientTempF}°F · ${state.fermentation.sealedProofBox !== false ? 'Sealed box (~85%+ RH)' : `${state.fermentation.ambientHumidityPct ?? 73}% RH (open air)`}`
  );
  lines.push(
    `Oven & Trays: ${schedule.traysNeeded} trays (${ing.trayPlan.isCustom ? `Custom: ${ing.trayPlan.orderLabel}` : ing.trayPlan.layoutLabel}) · ${schedule.ovenRounds} oven ${schedule.ovenRounds === 1 ? 'round' : 'rounds'}`
  );
  lines.push('');

  // Box Packing List grouped by pickup time
  if (ing.activePickups.length > 0) {
    lines.push(`=== BOX PACKING LIST ===`);
    for (const p of ing.activePickups) {
      lines.push(`-- ${formatClock(p.finishMs)} (${p.boxes.length} ${p.boxes.length === 1 ? 'box' : 'boxes'} · ${p.targetBreads} breads) --`);
      for (const box of p.boxes) {
        const itemsStr = Object.entries(box.items || {})
          .filter(([, q]) => q > 0)
          .map(([fid, q]) => `${q}× ${flavorNameById.get(fid) || fid}`)
          .join(', ');
        const ord = box.orderNumber ? ` ${box.orderNumber}` : '';
        const note = box.notes ? ` — Note: ${box.notes}` : '';
        lines.push(`[ ] ${box.name || 'Box'}${ord} [${box.size}-pk]: ${itemsStr || 'Unassigned'}${note}`);
      }
    }
    lines.push('');
  }

  lines.push(`=== SCHEDULE (${tzLabel} · Start: ${formatDateTimeShort(schedule.scheduleStartMs, schedule.targetFinishMs)}) ===`);
  const roundsMap = schedule.roundsByStepId || {};
  for (const s of schedule.steps) {
    const start = formatDateTimeShort(s.startMs, schedule.targetFinishMs);
    const end = formatDateTimeShort(s.endMs, schedule.targetFinishMs);
    const parallelTag = s.isParallel ? ` [PARALLEL · ${s.anchorLabel}]` : '';
    lines.push(`[ ] ${start} - ${end} (${formatDuration(s.duration)})  ${s.name}${parallelTag}`);
    const stepRounds = roundsMap[s.id] || [];
    if (stepRounds.length > 0) {
      for (const rd of stepRounds) {
        const detail = rd.trays.length > 1 ? `${rd.trayBreakdown} = ${rd.breads}` : `${rd.breads}`;
        lines.push(
          `      • ${rd.label} (${detail} breads): ${formatDateTimeShort(rd.startMs, schedule.targetFinishMs)} - ${formatDateTimeShort(rd.endMs, schedule.targetFinishMs)}`
        );
      }
    }
  }
  lines.push('');

  lines.push(`=== BASE DOUGH (${formatWeight(ing.totalDoughGrams, r)} g total · ${formatWeight(ing.doughPerBreadGrams, r)} g/bread) ===`);
  for (const item of ing.doughIngredients) {
    const adj = item.isAdjusted ? ` (${item.yeastPercent}% of ${formatWeight(item.standardGrams, r)} g)` : '';
    lines.push(`[ ] ${item.name}: ${formatWeight(item.grams, r)} g${adj}`);
  }
  lines.push(
    `[ ] Salted Butter (rolled inside, ${ing.saltedButter.perBread} g/bread): ${formatWeight(ing.saltedButter.totalGrams, r)} g (~${ing.saltedButter.sticks.toFixed(1)} sticks)`
  );
  lines.push('');

  if (ing.combinedCreamBase.length > 0) {
    lines.push(`=== COMBINED WHIPPED CREAM BASE (${ing.creamBreads} cream breads · ${formatWeight(ing.totalCreamBaseGrams, r)} g total) ===`);
    for (const c of ing.combinedCreamBase) {
      lines.push(`[ ] ${c.name}: ${formatWeight(c.total, r)} ${c.unit}`);
    }
    lines.push('');
    lines.push(`--- Per-Flavor Fold-Ins ---`);
    for (const fb of ing.creamFlavorBreakdowns) {
      const addInStr =
        fb.addIns.length > 0
          ? fb.addIns.map((a) => `${a.name} ${formatWeight(a.total, r)}${a.unit}`).join(', ')
          : 'Plain sweet cream base';
      lines.push(
        `• ${fb.name} (×${fb.count}): ${formatWeight(fb.creamBaseGrams, r)} g whipped base + ${addInStr}`
      );
    }
    lines.push('');
  }

  if (ing.otherFlavorBreakdowns.length > 0) {
    lines.push(`=== OTHER FILLINGS ===`);
    for (const ofb of ing.otherFlavorBreakdowns) {
      const itemStr = ofb.needsAmounts
        ? 'Amounts not configured yet'
        : ofb.items
            .filter((i) => i.total > 0)
            .map((i) => `${i.name} ${formatWeight(i.total, r)}${i.unit}`)
            .join(', ');
      lines.push(`• ${ofb.name} (×${ofb.count}): ${itemStr}`);
    }
    lines.push('');
  }

  const dayNoteText = (state.dayNotes || '').trim();
  if (dayNoteText) {
    lines.push(`=== DAY NOTES (${state.bakeDate || ''}) ===`);
    lines.push(dayNoteText);
    lines.push('');
  }

  const ongoingNoteText = (state.ongoingNotes || '').trim();
  if (ongoingNoteText) {
    lines.push(`=== ONGOING NOTES ===`);
    lines.push(ongoingNoteText);
  }

  return lines.join('\n').trimEnd();
}
