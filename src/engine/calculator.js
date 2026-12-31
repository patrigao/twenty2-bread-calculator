// Pure, deterministic calculation engine for twenty2 Salt Bread Bake Planner.
// Computes scaled dough & filling ingredients and a parallel backward-scheduled timeline.

const MS_PER_MIN = 60_000;

export function parseLocalDateTime(str) {
  if (!str) return new Date();
  const [datePart, timePart = '11:00'] = str.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

export function formatWeight(grams, rounding = '0.1') {
  if (!Number.isFinite(grams)) return '0';
  if (rounding === '1') {
    return `${Math.round(grams).toLocaleString()}`;
  }
  if (rounding === '0.1') {
    const val = Math.round(grams * 10) / 10;
    return Number.isInteger(val) ? val.toLocaleString() : val.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  // exact up to 3 decimals, trimmed
  const val = Math.round(grams * 1000) / 1000;
  return val.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

export function formatDuration(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatClock(ms) {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function getDayOffsetLabel(ms, targetFinishMs) {
  const d = new Date(ms);
  const t = new Date(targetFinishMs);
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const tDay = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const diffDays = Math.round((dDay - tDay) / (24 * 60 * MS_PER_MIN));
  if (diffDays === 0) return 'Bake day';
  if (diffDays === -1) return 'Day before';
  if (diffDays < -1) return `${Math.abs(diffDays)} days before`;
  if (diffDays === 1) return 'Next day';
  return `+${diffDays} days`;
}

export function formatDateTimeShort(ms, targetFinishMs) {
  const dayLabel = getDayOffsetLabel(ms, targetFinishMs);
  const clock = formatClock(ms);
  return dayLabel === 'Bake day' ? clock : `${dayLabel} · ${clock}`;
}

/**
 * Splits totalBreads evenly into `batches` mixer bowls (e.g., 60 with max 36 -> [30, 30]).
 */
export function computeMixerSplit(totalBreads, mixerMaxBreads) {
  if (totalBreads <= 0) return { batchCount: 0, sizes: [] };
  if (!mixerMaxBreads || mixerMaxBreads <= 0 || totalBreads <= mixerMaxBreads) {
    return { batchCount: 1, sizes: [totalBreads] };
  }
  const batchCount = Math.ceil(totalBreads / mixerMaxBreads);
  const base = Math.floor(totalBreads / batchCount);
  const rem = totalBreads % batchCount;
  const sizes = Array.from({ length: batchCount }, (_, i) => base + (i < rem ? 1 : 0));
  return { batchCount, sizes };
}

/**
 * Computes all scaled dough, butter, cream base, and per-flavor filling ingredients.
 */
export function calculateIngredients(state) {
  const { doughRecipe, flavors, batchCounts, equipment, fermentation } = state;

  let totalBreads = 0;
  let filledBreads = 0;
  let creamBreads = 0;

  const activeFlavors = flavors
    .map((f) => {
      const count = Math.max(0, Math.floor(Number(batchCounts[f.id]) || 0));
      totalBreads += count;
      if (f.needsFilling) filledBreads += count;
      if (f.usesCreamBase) creamBreads += count;
      return { ...f, count };
    })
    .filter((f) => f.count > 0);

  const baseBatchSize = Math.max(1, Number(doughRecipe.baseBatchSize) || 8);
  const yeastPercent = Math.max(1, Number(fermentation.yeastPercent) || 100);
  const mixerSplit = computeMixerSplit(totalBreads, Number(equipment.mixerMaxBreads) || 0);

  // Base dough calculation
  let totalFlourGrams = 0;
  const rawDoughItems = doughRecipe.ingredients.map((ing) => {
    const gramsPerBread = (Number(ing.gramsPerBase) || 0) / baseBatchSize;
    const standardGrams = gramsPerBread * totalBreads;
    const isYeast = ing.role === 'yeast';
    const adjustedGrams = isYeast ? standardGrams * (yeastPercent / 100) : standardGrams;
    if (ing.role === 'flour') totalFlourGrams += adjustedGrams;

    return {
      id: ing.id,
      name: ing.name,
      role: ing.role,
      gramsPerBase: Number(ing.gramsPerBase) || 0,
      gramsPerBread,
      standardGrams,
      grams: adjustedGrams,
      isAdjusted: isYeast && yeastPercent !== 100,
      yeastPercent: isYeast ? yeastPercent : 100,
    };
  });

  const doughIngredients = rawDoughItems.map((item) => ({
    ...item,
    bakersPercent: totalFlourGrams > 0 ? (item.grams / totalFlourGrams) * 100 : 0,
    perMixerBatchGrams: mixerSplit.sizes.map((sz) => {
      const factor = totalBreads > 0 ? sz / totalBreads : 0;
      return item.grams * factor;
    }),
  }));

  const totalDoughGrams = doughIngredients.reduce((acc, i) => acc + i.grams, 0);
  const doughPerBreadGrams = totalBreads > 0 ? totalDoughGrams / totalBreads : 0;

  // Salted butter core (rolled inside each salt bread)
  const saltedButterPerBread = Number(doughRecipe.saltedButterPerBread) || 0;
  const saltedButterTotalGrams = saltedButterPerBread * totalBreads;
  const butterStickGrams = Number(doughRecipe.butterStickGrams) || 113.4;
  const saltedButterSticks = butterStickGrams > 0 ? saltedButterTotalGrams / butterStickGrams : 0;

  // Cream base aggregation (all cream whipped at once) + per-flavor breakdown
  const creamBaseMap = new Map();
  const creamFlavorBreakdowns = [];
  const otherFlavorBreakdowns = [];
  const unconfiguredActiveFlavors = [];

  for (const flavor of activeFlavors) {
    if (!flavor.needsFilling) continue;

    const nonOptionalIngs = flavor.ingredients.filter((i) => !i.optional);
    const hasAnyPositiveAmount = nonOptionalIngs.some((i) => (Number(i.gramsPerBread) || 0) > 0);
    if (!hasAnyPositiveAmount) {
      unconfiguredActiveFlavors.push(flavor);
    }

    if (flavor.usesCreamBase) {
      let flavorCreamBaseGrams = 0;
      const baseParts = [];
      const addIns = [];

      for (const ing of flavor.ingredients) {
        const perBread = Number(ing.gramsPerBread) || 0;
        const total = perBread * flavor.count;
        if (ing.isCreamBase) {
          flavorCreamBaseGrams += total;
          baseParts.push({ id: ing.id, name: ing.name, perBread, total, unit: ing.unit || 'g' });
          const existing = creamBaseMap.get(ing.name.toLowerCase());
          if (existing) {
            existing.total += total;
          } else {
            creamBaseMap.set(ing.name.toLowerCase(), {
              id: ing.id,
              name: ing.name,
              unit: ing.unit || 'g',
              total,
            });
          }
        } else {
          if (total > 0 || !ing.optional) {
            addIns.push({ id: ing.id, name: ing.name, perBread, total, unit: ing.unit || 'g', optional: !!ing.optional });
          }
        }
      }

      creamFlavorBreakdowns.push({
        id: flavor.id,
        name: flavor.name,
        accent: flavor.accent,
        count: flavor.count,
        creamBaseGrams: flavorCreamBaseGrams,
        baseParts,
        addIns,
        totalFillingGrams: flavorCreamBaseGrams + addIns.reduce((s, a) => s + a.total, 0),
      });
    } else {
      const items = flavor.ingredients.map((ing) => ({
        id: ing.id,
        name: ing.name,
        perBread: Number(ing.gramsPerBread) || 0,
        total: (Number(ing.gramsPerBread) || 0) * flavor.count,
        unit: ing.unit || 'g',
      }));
      otherFlavorBreakdowns.push({
        id: flavor.id,
        name: flavor.name,
        accent: flavor.accent,
        count: flavor.count,
        needsAmounts: !hasAnyPositiveAmount,
        items,
      });
    }
  }

  const combinedCreamBase = Array.from(creamBaseMap.values());
  const totalCreamBaseGrams = combinedCreamBase.reduce((acc, i) => acc + i.total, 0);

  return {
    totalBreads,
    filledBreads,
    creamBreads,
    plainBreads: totalBreads - filledBreads,
    activeFlavors,
    mixerSplit,
    doughIngredients,
    totalFlourGrams,
    totalDoughGrams,
    doughPerBreadGrams,
    saltedButter: {
      perBread: saltedButterPerBread,
      totalGrams: saltedButterTotalGrams,
      sticks: saltedButterSticks,
      stickGrams: butterStickGrams,
    },
    combinedCreamBase,
    totalCreamBaseGrams,
    creamFlavorBreakdowns,
    otherFlavorBreakdowns,
    unconfiguredActiveFlavors,
  };
}

/**
 * Computes scaled duration + explanation note for a single step.
 */
function computeStepDuration(step, context) {
  const {
    totalBreads,
    filledBreads,
    creamBreads,
    ovenRounds,
    mixerBatches,
    traySize,
    traysPerOvenLoad,
    fermentation,
    equipment,
  } = context;

  const base = Math.max(0, Number(step.baseMinutes) || 0);
  const minMins = Math.max(0, Number(step.minMinutes) || 0);
  const refBatch = Math.max(1, Number(step.referenceBatch) || 48);

  // Special temperature & yeast adjustment for Final Proof (same-day / custom mode)
  if (step.id === 'final_proof' && fermentation.mode !== 'overnight') {
    if (fermentation.autoAdjustProof) {
      const refTemp = Number(equipment.referenceTempF) || 73;
      const actualTemp = Number(fermentation.ambientTempF) || 73;
      const yeastPct = Math.max(10, Number(fermentation.yeastPercent) || 100);
      const tempFactor = Math.pow(2, (actualTemp - refTemp) / 15);
      const yeastFactor = Math.pow(yeastPct / 100, 0.75);
      const adjusted = Math.max(minMins, Math.round(base / (tempFactor * yeastFactor)));
      const note =
        actualTemp === refTemp && yeastPct === 100
          ? `${base}m baseline (${refTemp}°F, 100% yeast)`
          : `${base}m adjusted for ${actualTemp}°F & ${yeastPct}% yeast`;
      return { duration: adjusted, formulaNote: note };
    }
    return { duration: base, formulaNote: `Fixed ${base}m (auto-adjust off)` };
  }

  switch (step.scalingMode) {
    case 'linear_total': {
      const scaled = Math.round(base * (totalBreads / refBatch));
      const clamped = totalBreads > 0 ? Math.max(minMins, scaled) : 0;
      return {
        duration: clamped,
        formulaNote: `${base}m × (${totalBreads}/${refBatch} breads)${clamped > scaled ? ` (min ${minMins}m)` : ''}`,
      };
    }
    case 'linear_filled': {
      const scaled = Math.round(base * (filledBreads / refBatch));
      const clamped = filledBreads > 0 ? Math.max(minMins, scaled) : 0;
      return {
        duration: clamped,
        formulaNote: `${base}m × (${filledBreads}/${refBatch} filled)${clamped > scaled ? ` (min ${minMins}m)` : ''}`,
      };
    }
    case 'linear_cream': {
      const scaled = Math.round(base * (creamBreads / refBatch));
      const clamped = creamBreads > 0 ? Math.max(minMins, scaled) : 0;
      return {
        duration: clamped,
        formulaNote: `${base}m × (${creamBreads}/${refBatch} cream)${clamped > scaled ? ` (min ${minMins}m)` : ''}`,
      };
    }
    case 'per_oven_round': {
      const duration = base * ovenRounds;
      const perLoad = traySize * traysPerOvenLoad;
      const loadLabel =
        traysPerOvenLoad > 1
          ? `${ovenRounds} loads × ${base}m (${traysPerOvenLoad} trays × ${traySize} = ${perLoad}/load)`
          : `${ovenRounds} ${ovenRounds === 1 ? 'tray' : 'trays'} × ${base}m (${traySize}/tray)`;
      return { duration, formulaNote: loadLabel };
    }
    case 'per_mixer_batch': {
      const duration = base * Math.max(1, mixerBatches);
      return {
        duration,
        formulaNote: mixerBatches > 1 ? `${mixerBatches} mixer batches × ${base}m` : `1 mixer batch × ${base}m`,
      };
    }
    case 'fixed':
    default:
      return { duration: base, formulaNote: `Fixed ${base}m` };
  }
}

/**
 * Backward-schedules all enabled steps from Target Finish Time, supporting parallel tracks.
 */
export function calculateSchedule(state, ingredientSummary) {
  const { totalBreads, filledBreads, creamBreads, mixerSplit } = ingredientSummary;
  const { equipment, fermentation, steps, targetFinish } = state;

  const targetFinishDate = parseLocalDateTime(targetFinish);
  const targetFinishMs = targetFinishDate.getTime();

  if (totalBreads <= 0) {
    return {
      empty: true,
      targetFinishMs,
      scheduleStartMs: targetFinishMs,
      wallClockMinutes: 0,
      sequentialMinutes: 0,
      timeSavedMinutes: 0,
      traysNeeded: 0,
      ovenRounds: 0,
      bakeRounds: [],
      steps: [],
      milestones: {},
    };
  }

  const traySize = Math.max(1, Math.floor(Number(equipment.traySize) || 12));
  const traysPerOvenLoad = Math.max(1, Math.floor(Number(equipment.traysPerOvenLoad) || 1));
  const traysNeeded = Math.ceil(totalBreads / traySize);
  const ovenRounds = Math.ceil(traysNeeded / traysPerOvenLoad);

  const context = {
    totalBreads,
    filledBreads,
    creamBreads,
    ovenRounds,
    mixerBatches: mixerSplit.batchCount,
    traySize,
    traysPerOvenLoad,
    fermentation,
    equipment,
  };

  // Build main sequential chain (expanding final_proof in overnight mode)
  const mainChainDefs = [];
  const parallelDefs = [];

  for (const step of steps) {
    if (!step.enabled) continue;
    if (step.requiresCream && creamBreads === 0) continue;
    if (step.requiresFilled && filledBreads === 0) continue;

    if (step.anchor === 'dough_chain') {
      if (step.id === 'final_proof' && fermentation.mode === 'overnight') {
        const chillMins = Math.max(60, Math.round((Number(fermentation.overnightChillHours) || 10) * 60));
        const warmupMins = Math.max(0, Math.round(Number(fermentation.overnightWarmupMinutes) || 0));
        mainChainDefs.push({
          ...step,
          id: 'overnight_chill',
          sourceStepId: 'final_proof',
          name: 'Overnight Cold Proof (Fridge)',
          duration: chillMins,
          formulaNote: `${fermentation.overnightChillHours}h fridge retard (${fermentation.yeastPercent}% yeast)`,
          notes: `Cold-retard shaped breads overnight with ${fermentation.yeastPercent}% yeast.`,
        });
        if (warmupMins > 0) {
          mainChainDefs.push({
            ...step,
            id: 'morning_warmup',
            sourceStepId: 'final_proof',
            name: 'Morning Warm-Up & Proof',
            duration: warmupMins,
            formulaNote: `${warmupMins}m morning proof before bake`,
            notes: 'Remove trays from fridge and let dough warm up and finish proofing before oven.',
          });
        }
      } else {
        const { duration, formulaNote } = computeStepDuration(step, context);
        if (duration > 0) {
          mainChainDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote });
        }
      }
    } else {
      const { duration, formulaNote } = computeStepDuration(step, context);
      if (duration > 0) {
        parallelDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote });
      }
    }
  }

  // 1. Schedule main chain backward from targetFinishMs
  let cursorMs = targetFinishMs;
  const scheduledMain = [];

  for (let i = mainChainDefs.length - 1; i >= 0; i--) {
    const def = mainChainDefs[i];
    const endMs = cursorMs;
    const startMs = endMs - def.duration * MS_PER_MIN;
    cursorMs = startMs;
    scheduledMain.unshift({
      ...def,
      startMs,
      endMs,
      isParallel: false,
      overlapsWith: [],
    });
  }

  const byId = new Map(scheduledMain.map((s) => [s.id, s]));
  const bakeStep = byId.get('baking');
  const fillStep = byId.get('filling');
  const packStep = byId.get('packing');
  const coolStep = byId.get('cooling');

  // Generate per-oven-round breakdown inside Baking
  const bakeRounds = [];
  if (bakeStep) {
    const roundMins = Math.max(1, Number(steps.find((s) => s.id === 'baking')?.baseMinutes) || 30);
    const breadsPerLoad = traySize * traysPerOvenLoad;
    let remaining = totalBreads;
    for (let r = 0; r < ovenRounds; r++) {
      const count = Math.min(remaining, breadsPerLoad);
      remaining -= count;
      const startMs = bakeStep.startMs + r * roundMins * MS_PER_MIN;
      const endMs = startMs + roundMins * MS_PER_MIN;
      const firstTray = r * traysPerOvenLoad + 1;
      const lastTray = Math.min(traysNeeded, firstTray + traysPerOvenLoad - 1);
      const label = firstTray === lastTray ? `Tray ${firstTray}` : `Trays ${firstTray}–${lastTray}`;
      bakeRounds.push({ round: r + 1, label, breads: count, startMs, endMs, duration: roundMins });
    }
  }

  // 2. Schedule parallel steps anchored to their target milestone
  const scheduledParallel = parallelDefs.map((def) => {
    let endMs = targetFinishMs;
    let anchorLabel = 'Target Finish';

    if (def.anchor === 'before_bake') {
      if (bakeStep) {
        endMs = bakeStep.startMs;
        anchorLabel = 'Before Baking';
      } else if (coolStep) {
        endMs = coolStep.startMs;
        anchorLabel = 'Before Cooling';
      }
    } else if (def.anchor === 'before_fill') {
      if (fillStep) {
        endMs = fillStep.startMs;
        anchorLabel = 'Ready for Filling';
      } else if (packStep) {
        endMs = packStep.startMs;
        anchorLabel = 'Before Packing';
      }
    }

    const startMs = endMs - def.duration * MS_PER_MIN;
    const overlapsWith = scheduledMain
      .filter((m) => m.startMs < endMs && m.endMs > startMs)
      .map((m) => m.name);

    return {
      ...def,
      startMs,
      endMs,
      isParallel: true,
      anchorLabel,
      overlapsWith,
    };
  });

  // Combine & sort chronologically (tie-break: main chain before parallel, then longer first)
  const allSteps = [...scheduledMain, ...scheduledParallel].sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    if (a.isParallel !== b.isParallel) return a.isParallel ? 1 : -1;
    return b.duration - a.duration;
  });

  const scheduleStartMs = allSteps.reduce((min, s) => Math.min(min, s.startMs), targetFinishMs);
  const wallClockMinutes = Math.round((targetFinishMs - scheduleStartMs) / MS_PER_MIN);
  const sequentialMinutes = allSteps.reduce((sum, s) => sum + s.duration, 0);
  const timeSavedMinutes = Math.max(0, sequentialMinutes - wallClockMinutes);

  return {
    empty: false,
    targetFinishMs,
    scheduleStartMs,
    wallClockMinutes,
    sequentialMinutes,
    timeSavedMinutes,
    traysNeeded,
    ovenRounds,
    bakeRounds,
    steps: allSteps,
    milestones: {
      startMixMs: byId.get('mixing')?.startMs ?? scheduleStartMs,
      bakeStartMs: bakeStep?.startMs ?? null,
      bakeEndMs: bakeStep?.endMs ?? null,
      fillStartMs: fillStep?.startMs ?? null,
      packStartMs: packStep?.startMs ?? null,
    },
  };
}
