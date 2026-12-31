// Pure, deterministic calculation engine for twenty2 Salt Bread Bake Planner.
// Computes optimal full-tray spacing (with optional buffer), scaled dough & filling ingredients,
// and a parallel backward-scheduled timeline.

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
    return Number.isInteger(val)
      ? val.toLocaleString()
      : val.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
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
 * Formats an array of tray sizes like [12, 12, 9, 9] into "2×12 + 2×9".
 */
export function formatTrayLayout(trays) {
  if (!trays || trays.length === 0) return '—';
  const counts = new Map();
  for (const sz of trays) {
    counts.set(sz, (counts.get(sz) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([sz, cnt]) => `${cnt}×${sz}`)
    .join(' + ');
}

/**
 * Optimal tray spacing & buffering planner.
 *
 * When autoFillTrays is true:
 *   1. Uses the minimum possible number of trays m = ceil(target / max(allowedSizes)).
 *   2. Picks m full trays (each from allowedSizes) whose sum >= target with the SMALLEST
 *      total buffer (sum - target), so there are zero unfilled trays while preferring fewer trays.
 *   3. Tie-breaks equal buffer by preferring more evenly spaced tray sizes (minimum spread/variance).
 *
 * When autoFillTrays is false:
 *   Uses m = ceil(target / max(allowedSizes)) trays with zero buffer, spacing breads as evenly
 *   as possible across those m trays.
 */
export function computeTrayPlan(targetBreads, rawTraySizes, autoFillTrays = true) {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(rawTraySizes) ? rawTraySizes : [9, 12])
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).sort((a, b) => a - b);

  const allowedSizes = cleaned.length > 0 ? cleaned : [9, 12];
  const maxCap = allowedSizes[allowedSizes.length - 1];

  if (targetBreads <= 0) {
    return {
      allowedSizes,
      autoFillTrays,
      trayCount: 0,
      trays: [],
      totalBakedBreads: 0,
      targetBreads: 0,
      bufferBreads: 0,
      layoutLabel: '—',
      allTraysFull: true,
    };
  }

  const m = Math.ceil(targetBreads / maxCap);

  if (!autoFillTrays) {
    // No buffering: distribute targetBreads evenly across m trays
    const base = Math.floor(targetBreads / m);
    const rem = targetBreads % m;
    const trays = Array.from({ length: m }, (_, i) => base + (i < rem ? 1 : 0));
    const allFull = trays.every((t) => allowedSizes.includes(t));
    return {
      allowedSizes,
      autoFillTrays: false,
      trayCount: m,
      trays,
      totalBakedBreads: targetBreads,
      targetBreads,
      bufferBreads: 0,
      layoutLabel: formatTrayLayout(trays),
      allTraysFull: allFull,
    };
  }

  // Fast exact closed-form for 1 or 2 tray sizes (covers [9], [12], and default [9, 12])
  let chosenTrays = null;

  if (allowedSizes.length === 1) {
    chosenTrays = Array(m).fill(allowedSizes[0]);
  } else if (allowedSizes.length === 2) {
    const [small, large] = allowedSizes;
    const diff = large - small;
    const largeCount = Math.min(m, Math.max(0, Math.ceil((targetBreads - m * small) / diff)));
    const smallCount = m - largeCount;
    chosenTrays = [...Array(largeCount).fill(large), ...Array(smallCount).fill(small)];
  } else {
    // General DP for 3+ custom tray sizes: exact minimum sum >= target using exactly m trays,
    // tie-breaking by minimum sum of squares (most evenly balanced trays).
    let dp = new Map([[0, { sq: 0, trays: [] }]]);
    for (let step = 0; step < m; step++) {
      const next = new Map();
      for (const [sum, entry] of dp.entries()) {
        for (const cap of allowedSizes) {
          const ns = sum + cap;
          const nsq = entry.sq + cap * cap;
          const prev = next.get(ns);
          if (!prev || nsq < prev.sq) {
            next.set(ns, { sq: nsq, trays: [...entry.trays, cap] });
          }
        }
      }
      dp = next;
    }

    let bestSum = Infinity;
    let bestEntry = null;
    for (const [sum, entry] of dp.entries()) {
      if (sum >= targetBreads) {
        if (sum < bestSum || (sum === bestSum && entry.sq < bestEntry.sq)) {
          bestSum = sum;
          bestEntry = entry;
        }
      }
    }
    chosenTrays = bestEntry ? bestEntry.trays.sort((a, b) => b - a) : Array(m).fill(maxCap);
  }

  const totalBakedBreads = chosenTrays.reduce((a, b) => a + b, 0);
  return {
    allowedSizes,
    autoFillTrays: true,
    trayCount: chosenTrays.length,
    trays: chosenTrays,
    totalBakedBreads,
    targetBreads,
    bufferBreads: totalBakedBreads - targetBreads,
    layoutLabel: formatTrayLayout(chosenTrays),
    allTraysFull: true,
  };
}

/**
 * Splits totalBreads evenly into mixer bowls (e.g., 60 with max 36 -> [30, 30]).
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
 * Computes tray plan, buffer allocation, and all scaled dough, butter, cream base, and flavor ingredients.
 */
export function calculateIngredients(state) {
  const { doughRecipe, flavors, batchCounts, equipment, fermentation } = state;

  // 1. Target counts entered by baker
  let targetBreads = 0;
  for (const f of flavors) {
    targetBreads += Math.max(0, Math.floor(Number(batchCounts[f.id]) || 0));
  }

  // 2. Optimal tray spacing & buffer breads
  const trayPlan = computeTrayPlan(
    targetBreads,
    equipment.traySizes,
    equipment.autoFillTrays !== false
  );

  // Determine which flavor receives any buffer breads (default Original / first flavor)
  const bufferFlavor =
    flavors.find((f) => f.id === equipment.bufferFlavorId) ||
    flavors.find((f) => f.id === 'original') ||
    flavors[0] ||
    null;

  let totalBreads = 0;
  let filledBreads = 0;
  let creamBreads = 0;

  const activeFlavors = flavors
    .map((f) => {
      const targetCount = Math.max(0, Math.floor(Number(batchCounts[f.id]) || 0));
      const bufferCount =
        trayPlan.bufferBreads > 0 && bufferFlavor && f.id === bufferFlavor.id
          ? trayPlan.bufferBreads
          : 0;
      const count = targetCount + bufferCount;
      totalBreads += count;
      if (f.needsFilling) filledBreads += count;
      if (f.usesCreamBase) creamBreads += count;
      return { ...f, targetCount, bufferCount, count };
    })
    .filter((f) => f.count > 0);

  const baseBatchSize = Math.max(1, Number(doughRecipe.baseBatchSize) || 8);
  const yeastPercent = Math.max(1, Number(fermentation.yeastPercent) || 100);
  const mixerSplit = computeMixerSplit(totalBreads, Number(equipment.mixerMaxBreads) || 0);

  // 3. Base dough calculation (scaled to totalBreads = target + buffer)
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

  // 4. Salted butter core (rolled inside each salt bread)
  const saltedButterPerBread = Number(doughRecipe.saltedButterPerBread) || 0;
  const saltedButterTotalGrams = saltedButterPerBread * totalBreads;
  const butterStickGrams = Number(doughRecipe.butterStickGrams) || 113.4;
  const saltedButterSticks = butterStickGrams > 0 ? saltedButterTotalGrams / butterStickGrams : 0;

  // 5. Cream base aggregation (all cream whipped at once) + per-flavor breakdown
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
            addIns.push({
              id: ing.id,
              name: ing.name,
              perBread,
              total,
              unit: ing.unit || 'g',
              optional: !!ing.optional,
            });
          }
        }
      }

      creamFlavorBreakdowns.push({
        id: flavor.id,
        name: flavor.name,
        accent: flavor.accent,
        count: flavor.count,
        targetCount: flavor.targetCount,
        bufferCount: flavor.bufferCount,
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
        targetCount: flavor.targetCount,
        bufferCount: flavor.bufferCount,
        needsAmounts: !hasAnyPositiveAmount,
        items,
      });
    }
  }

  const combinedCreamBase = Array.from(creamBaseMap.values());
  const totalCreamBaseGrams = combinedCreamBase.reduce((acc, i) => acc + i.total, 0);

  return {
    targetBreads,
    bufferBreads: trayPlan.bufferBreads,
    bufferFlavorId: bufferFlavor ? bufferFlavor.id : null,
    bufferFlavorName: bufferFlavor ? bufferFlavor.name : 'Original',
    trayPlan,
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
    trayPlan,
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
      const loadLabel =
        traysPerOvenLoad > 1
          ? `${ovenRounds} loads × ${base}m (${trayPlan.layoutLabel}, ${traysPerOvenLoad} trays/load)`
          : `${ovenRounds} ${ovenRounds === 1 ? 'tray' : 'trays'} × ${base}m (${trayPlan.layoutLabel})`;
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
  const { totalBreads, filledBreads, creamBreads, mixerSplit, trayPlan } = ingredientSummary;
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
      trayPlan,
      bakeRounds: [],
      steps: [],
      milestones: {},
    };
  }

  const traysPerOvenLoad = Math.max(1, Math.floor(Number(equipment.traysPerOvenLoad) || 1));
  const traysNeeded = trayPlan.trayCount;
  const ovenRounds = Math.ceil(traysNeeded / traysPerOvenLoad);

  const context = {
    totalBreads,
    filledBreads,
    creamBreads,
    ovenRounds,
    mixerBatches: mixerSplit.batchCount,
    trayPlan,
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

  // Generate per-oven-round breakdown using the exact spaced tray sizes
  const bakeRounds = [];
  if (bakeStep) {
    const roundMins = Math.max(1, Number(steps.find((s) => s.id === 'baking')?.baseMinutes) || 30);
    for (let r = 0; r < ovenRounds; r++) {
      const sliceStart = r * traysPerOvenLoad;
      const slice = trayPlan.trays.slice(sliceStart, sliceStart + traysPerOvenLoad);
      const count = slice.reduce((a, b) => a + b, 0);
      const startMs = bakeStep.startMs + r * roundMins * MS_PER_MIN;
      const endMs = startMs + roundMins * MS_PER_MIN;
      const firstTray = sliceStart + 1;
      const lastTray = sliceStart + slice.length;
      const label = firstTray === lastTray ? `Tray ${firstTray}` : `Trays ${firstTray}–${lastTray}`;
      const trayBreakdown = slice.length > 1 ? slice.join('+') : `${slice[0]}`;
      bakeRounds.push({
        round: r + 1,
        label,
        trays: slice,
        trayBreakdown,
        breads: count,
        startMs,
        endMs,
        duration: roundMins,
      });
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
    trayPlan,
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
