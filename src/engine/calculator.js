// Pure, deterministic calculation engine for twenty2 Salt Bread Bake Planner.
// Computes optimal full-tray spacing (with optional buffer and split Flavored/Original waves),
// scaled dough & filling ingredients, and a parallel backward-scheduled timeline.

const MS_PER_MIN = 60_000;

export function parseLocalDateTime(str) {
  if (!str) return new Date();
  const [datePart, timePart = '17:00'] = str.split('T');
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

function normalizeTraySizes(rawTraySizes) {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(rawTraySizes) ? rawTraySizes : [9, 12])
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).sort((a, b) => a - b);
  return cleaned.length > 0 ? cleaned : [9, 12];
}

/**
 * Optimal tray spacing & buffering planner for a single bread count.
 *
 * When autoFillTrays is true:
 *   1. Uses the minimum possible number of trays m = ceil(target / max(allowedSizes)).
 *   2. Picks m full trays (each from allowedSizes) whose sum >= target with the SMALLEST
 *      total buffer (sum - target), so there are zero unfilled trays while preferring fewer trays.
 *   3. Tie-breaks equal buffer by preferring more evenly spaced tray sizes.
 *
 * When autoFillTrays is false:
 *   Uses m = ceil(target / max(allowedSizes)) trays with zero buffer, spaced evenly.
 */
export function computeTrayPlan(targetBreads, rawTraySizes, autoFillTrays = true) {
  const allowedSizes = normalizeTraySizes(rawTraySizes);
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
 * Picks the subset of full trays from `trays` whose sum is maximized without exceeding `budget`,
 * while leaving at least one tray behind for flavored breads.
 * Tie-breaks equal sums by preferring fewer trays (e.g., 1×12 over 2×6).
 */
function pickBestPureOriginalTrays(trays, allowedSizes, budget) {
  if (budget <= 0 || trays.length <= 1) {
    return { originalTrays: [], flavoredTrays: [...trays] };
  }

  // Only trays that are actually full (size in allowedSizes) are eligible to be delayed
  const eligibleIndices = [];
  for (let i = 0; i < trays.length; i++) {
    if (allowedSizes.includes(trays[i]) && trays[i] <= budget) {
      eligibleIndices.push(i);
    }
  }
  if (eligibleIndices.length === 0) {
    return { originalTrays: [], flavoredTrays: [...trays] };
  }

  const maxSelectCount = trays.length - 1; // must leave at least 1 tray for flavored breads
  // DP map: sum -> { count, indices }
  let dp = new Map([[0, { count: 0, indices: [] }]]);

  for (const idx of eligibleIndices) {
    const sz = trays[idx];
    const snapshot = Array.from(dp.entries());
    for (const [sum, entry] of snapshot) {
      if (entry.count + 1 > maxSelectCount) continue;
      const ns = sum + sz;
      if (ns > budget) continue;
      const prev = dp.get(ns);
      if (!prev || entry.count + 1 < prev.count) {
        dp.set(ns, { count: entry.count + 1, indices: [...entry.indices, idx] });
      }
    }
  }

  let bestSum = 0;
  let bestEntry = null;
  for (const [sum, entry] of dp.entries()) {
    if (sum > bestSum || (sum === bestSum && bestEntry && entry.count < bestEntry.count)) {
      bestSum = sum;
      bestEntry = entry;
    }
  }

  if (!bestEntry || bestSum === 0) {
    return { originalTrays: [], flavoredTrays: [...trays] };
  }

  const pickedSet = new Set(bestEntry.indices);
  const originalTrays = [];
  const flavoredTrays = [];
  for (let i = 0; i < trays.length; i++) {
    if (pickedSet.has(i)) originalTrays.push(trays[i]);
    else flavoredTrays.push(trays[i]);
  }
  originalTrays.sort((a, b) => b - a);
  flavoredTrays.sort((a, b) => b - a);

  return { originalTrays, flavoredTrays };
}

/**
 * Plans trays across Wave 1 (Flavored — baked first to cool & fill) and Wave 2 (Fresh Original —
 * baked last right before packing):
 *   1. Always computes the single optimal tray plan first (fewest trays, minimum buffer).
 *   2. Delays Original breads ONLY for full trays composed 100% of Original breads.
 *      Any Original breads that don't fill a full tray share a tray with flavored breads and
 *      bake early in Wave 1 so those flavored breads have time to cool.
 */
export function computeWaveTrayPlan(
  filledTarget,
  plainTarget,
  rawTraySizes,
  autoFillTrays = true,
  bakeOriginalLast = true,
  bufferFlavorIsPlain = true
) {
  const allowedSizes = normalizeTraySizes(rawTraySizes);
  const targetTotal = filledTarget + plainTarget;

  if (targetTotal <= 0) {
    const empty = computeTrayPlan(0, allowedSizes, autoFillTrays);
    return {
      ...empty,
      splitWaves: false,
      flavoredTrays: [],
      originalTrays: [],
      flavoredWaveBreads: 0,
      originalWaveBreads: 0,
      plainOnFlavoredWave: 0,
      flavoredLayoutLabel: '—',
      originalLayoutLabel: '—',
    };
  }

  // Always compute the single global optimal tray plan (fewest trays, smallest buffer)
  const plan = computeTrayPlan(targetTotal, allowedSizes, autoFillTrays);
  const effectivePlain = plainTarget + (bufferFlavorIsPlain ? plan.bufferBreads : 0);
  const effectiveFilled = filledTarget + (bufferFlavorIsPlain ? 0 : plan.bufferBreads);

  // Single-wave when plain-only, flavored-only, or split baking disabled
  if (!bakeOriginalLast || effectiveFilled <= 0 || effectivePlain <= 0) {
    const isPlainOnly = effectiveFilled <= 0;
    return {
      ...plan,
      splitWaves: false,
      flavoredTrays: isPlainOnly ? [] : plan.trays,
      originalTrays: isPlainOnly ? plan.trays : [],
      flavoredWaveBreads: isPlainOnly ? 0 : plan.totalBakedBreads,
      originalWaveBreads: isPlainOnly ? plan.totalBakedBreads : 0,
      plainOnFlavoredWave: isPlainOnly ? 0 : effectivePlain,
      flavoredLayoutLabel: isPlainOnly ? '—' : plan.layoutLabel,
      originalLayoutLabel: isPlainOnly ? plan.layoutLabel : '—',
    };
  }

  // Delay ONLY full trays that can be filled 100% with Original breads
  const { originalTrays, flavoredTrays } = pickBestPureOriginalTrays(
    plan.trays,
    allowedSizes,
    effectivePlain
  );

  const splitWaves = originalTrays.length > 0 && flavoredTrays.length > 0;
  const originalWaveBreads = originalTrays.reduce((a, b) => a + b, 0);
  const flavoredWaveBreads = flavoredTrays.reduce((a, b) => a + b, 0);
  const plainOnFlavoredWave = effectivePlain - originalWaveBreads;

  return {
    ...plan,
    trays: splitWaves ? [...flavoredTrays, ...originalTrays] : plan.trays,
    splitWaves,
    flavoredTrays: splitWaves ? flavoredTrays : plan.trays,
    originalTrays: splitWaves ? originalTrays : [],
    flavoredWaveBreads: splitWaves ? flavoredWaveBreads : plan.totalBakedBreads,
    originalWaveBreads: splitWaves ? originalWaveBreads : 0,
    plainOnFlavoredWave: splitWaves ? plainOnFlavoredWave : effectivePlain,
    flavoredLayoutLabel: formatTrayLayout(splitWaves ? flavoredTrays : plan.trays),
    originalLayoutLabel: splitWaves ? formatTrayLayout(originalTrays) : '—',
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

  // 1. Target counts entered by baker, split into filled vs plain
  let targetBreads = 0;
  let targetFilled = 0;
  let targetPlain = 0;

  for (const f of flavors) {
    const c = Math.max(0, Math.floor(Number(batchCounts[f.id]) || 0));
    targetBreads += c;
    if (f.needsFilling) targetFilled += c;
    else targetPlain += c;
  }

  // Determine which flavor receives any buffer breads (default Original)
  const bufferFlavor =
    flavors.find((f) => f.id === equipment.bufferFlavorId) ||
    flavors.find((f) => f.id === 'original') ||
    flavors[0] ||
    null;
  const bufferFlavorIsPlain = bufferFlavor ? !bufferFlavor.needsFilling : true;

  // 2. Optimal tray spacing & fresh-Original wave plan (delays Original only for full pure-Original trays)
  const trayPlan = computeWaveTrayPlan(
    targetFilled,
    targetPlain,
    equipment.traySizes,
    equipment.autoFillTrays !== false,
    equipment.bakeOriginalLast !== false,
    bufferFlavorIsPlain
  );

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
    targetFilled,
    targetPlain,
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

  if (step.id === 'final_proof' && fermentation.mode !== 'overnight') {
    const refTemp = Number(equipment.referenceTempF) || 73;
    const refHum = Number(equipment.referenceHumidityPct) || 60;
    const actualTemp = Number(fermentation.ambientTempF) || 73;
    const actualHum = Number.isFinite(Number(fermentation.ambientHumidityPct))
      ? Number(fermentation.ambientHumidityPct)
      : refHum;
    const yeastPct = Math.max(10, Number(fermentation.yeastPercent) || 100);

    if (fermentation.autoAdjustProof) {
      const tempFactor = Math.pow(2, (actualTemp - refTemp) / 15);
      // Higher humidity keeps dough supple & gently speeds proofing (~6% per +15% RH)
      const humidityFactor = Math.pow(1.06, (actualHum - refHum) / 15);
      const yeastFactor = Math.pow(yeastPct / 100, 0.75);
      const adjusted = Math.max(minMins, Math.round(base / (tempFactor * humidityFactor * yeastFactor)));
      const isBaseline = actualTemp === refTemp && actualHum === refHum && yeastPct === 100;
      const note = isBaseline
        ? `${base}m baseline (${refTemp}°F, ${refHum}% RH, 100% yeast)`
        : `${base}m adjusted for ${actualTemp}°F, ${actualHum}% RH & ${yeastPct}% yeast`;
      return { duration: adjusted, formulaNote: note };
    }
    return { duration: base, formulaNote: `Fixed ${base}m (${actualTemp}°F, ${actualHum}% RH)` };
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

function buildRoundsForWave(trays, startMs, roundMins, traysPerOvenLoad, trayIndexOffset, waveTag) {
  const rounds = [];
  const ovenRounds = Math.ceil(trays.length / traysPerOvenLoad);
  for (let r = 0; r < ovenRounds; r++) {
    const sliceStart = r * traysPerOvenLoad;
    const slice = trays.slice(sliceStart, sliceStart + traysPerOvenLoad);
    const count = slice.reduce((a, b) => a + b, 0);
    const rStart = startMs + r * roundMins * MS_PER_MIN;
    const rEnd = rStart + roundMins * MS_PER_MIN;
    const firstTray = trayIndexOffset + sliceStart + 1;
    const lastTray = trayIndexOffset + sliceStart + slice.length;
    const label = firstTray === lastTray ? `Tray ${firstTray}` : `Trays ${firstTray}–${lastTray}`;
    const trayBreakdown = slice.length > 1 ? slice.join('+') : `${slice[0]}`;
    rounds.push({
      round: r + 1,
      wave: waveTag,
      label,
      trays: slice,
      trayBreakdown,
      breads: count,
      startMs: rStart,
      endMs: rEnd,
      duration: roundMins,
    });
  }
  return rounds;
}

function getHumidityTip(actualHum) {
  if (actualHum < 50) {
    return `Low humidity (${actualHum}% RH) — cover trays tightly or add a warm water pan to prevent dough skinning.`;
  }
  if (actualHum > 80) {
    return `High humidity (${actualHum}% RH) — watch closely for faster proofing and a tackier dough surface.`;
  }
  return '';
}

/**
 * Backward-schedules all enabled steps from Target Finish Time, supporting parallel tracks
 * AND split-wave baking (Flavored bakes first to cool/fill/pack; Original bakes last while
 * flavored breads are being filled & packed, finishing right before final packing).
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
      flavoredBakeRounds: [],
      originalBakeRounds: [],
      steps: [],
      milestones: {},
    };
  }

  const traysPerOvenLoad = Math.max(1, Math.floor(Number(equipment.traysPerOvenLoad) || 1));
  const traysNeeded = trayPlan.trayCount;
  const ovenRounds = trayPlan.splitWaves
    ? Math.ceil(trayPlan.flavoredTrays.length / traysPerOvenLoad) +
      Math.ceil(trayPlan.originalTrays.length / traysPerOvenLoad)
    : Math.ceil(traysNeeded / traysPerOvenLoad);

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

  const stepDefById = new Map(steps.map((s) => [s.id, s]));
  const bakeStepDef = stepDefById.get('baking');
  const roundMins = Math.max(1, Number(bakeStepDef?.baseMinutes) || 30);

  // Split-wave fresh-Original schedule path (when both Flavored trays & Original trays exist and Baking is enabled)
  if (trayPlan.splitWaves && bakeStepDef?.enabled) {
    return calculateSplitWaveSchedule(
      state,
      ingredientSummary,
      context,
      targetFinishMs,
      traysPerOvenLoad,
      roundMins,
      ovenRounds
    );
  }

  // Standard single-wave parallel schedule (plain-only, flavored-only, or bakeOriginalLast off)
  const mainChainDefs = [];
  const parallelDefs = [];

  for (const step of steps) {
    if (!step.enabled) continue;
    if (step.requiresCream && creamBreads === 0) continue;
    if (step.requiresFilled && filledBreads === 0) continue;
    // In plain-only mode with bakeOriginalLast enabled, skip cooling before packing so Original stays hot
    if (step.id === 'cooling' && filledBreads === 0 && equipment.bakeOriginalLast !== false) continue;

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
          let customNotes = step.notes;
          if (
            step.id === 'baking' &&
            equipment.bakeOriginalLast !== false &&
            filledBreads > 0 &&
            trayPlan.plainOnFlavoredWave > 0
          ) {
            const minTray = trayPlan.allowedSizes[0];
            customNotes = `${trayPlan.plainOnFlavoredWave} Original ${trayPlan.plainOnFlavoredWave === 1 ? 'bread shares' : 'breads share'} a tray with flavored breads (< ${minTray} full tray), so all trays bake early enough for flavored breads to cool.`;
          }
          if (step.id === 'final_proof') {
            const humTip = getHumidityTip(Number(fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 60));
            if (humTip) customNotes = `${step.notes} ${humTip}`;
          }
          mainChainDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote, notes: customNotes });
        }
      }
    } else {
      const { duration, formulaNote } = computeStepDuration(step, context);
      if (duration > 0) {
        parallelDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote });
      }
    }
  }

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

  const bakeRounds = bakeStep
    ? buildRoundsForWave(
        trayPlan.trays,
        bakeStep.startMs,
        roundMins,
        traysPerOvenLoad,
        0,
        filledBreads === 0 ? 'original' : 'combined'
      )
    : [];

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
    splitWaves: false,
    targetFinishMs,
    scheduleStartMs,
    wallClockMinutes,
    sequentialMinutes,
    timeSavedMinutes,
    traysNeeded,
    ovenRounds,
    trayPlan,
    bakeRounds,
    flavoredBakeRounds: filledBreads > 0 ? bakeRounds : [],
    originalBakeRounds: filledBreads === 0 ? bakeRounds : [],
    steps: allSteps,
    milestones: {
      startMixMs: byId.get('mixing')?.startMs ?? scheduleStartMs,
      bakeStartMs: bakeStep?.startMs ?? null,
      bakeEndMs: bakeStep?.endMs ?? null,
      originalBakeStartMs: filledBreads === 0 ? bakeStep?.startMs ?? null : null,
      originalBakeEndMs: filledBreads === 0 ? bakeStep?.endMs ?? null : null,
      fillStartMs: fillStep?.startMs ?? null,
      packStartMs: packStep?.startMs ?? null,
    },
  };
}

/**
 * Split-wave backward scheduler:
 * - Wave 1 (Flavored Trays) bakes first, then cools, gets filled, and gets packed.
 * - Wave 2 (Fresh Original Trays) bakes as late as possible — finishing right at
 *   (Target Finish - Original Packing Time) — overlapping with Filling & Packing Flavored breads!
 */
function calculateSplitWaveSchedule(
  state,
  ingredientSummary,
  context,
  targetFinishMs,
  traysPerOvenLoad,
  roundMins,
  totalOvenRounds
) {
  const { totalBreads, filledBreads, creamBreads, trayPlan } = ingredientSummary;
  const { fermentation, steps } = state;

  const byDefId = new Map(steps.map((s) => [s.id, s]));
  const scheduled = [];

  // 1. Split Packing into Pack Flavored (while Original bakes) + Pack Original (final step)
  const packDef = byDefId.get('packing');
  let packOrigMins = 0;
  let packFlavMins = 0;
  let packTotalMins = 0;

  if (packDef?.enabled) {
    packTotalMins = computeStepDuration(packDef, context).duration;
    if (packTotalMins > 0) {
      const origRatio = trayPlan.originalWaveBreads / Math.max(1, totalBreads);
      packOrigMins = Math.min(packTotalMins, Math.max(2, Math.round(packTotalMins * origRatio)));
      packFlavMins = Math.max(0, packTotalMins - packOrigMins);
    }
  }

  const packOrigEndMs = targetFinishMs;
  const packOrigStartMs = packOrigEndMs - packOrigMins * MS_PER_MIN;

  if (packOrigMins > 0) {
    scheduled.push({
      ...packDef,
      id: 'packing_original',
      sourceStepId: 'packing',
      name: 'Pack Original Breads (Fresh)',
      track: 'packing',
      duration: packOrigMins,
      formulaNote: `${packOrigMins}m of ${packTotalMins}m pack (${trayPlan.originalWaveBreads} fresh original)`,
      notes: 'Box fresh Original salt breads straight from the final bake.',
      startMs: packOrigStartMs,
      endMs: packOrigEndMs,
      isParallel: false,
      overlapsWith: [],
    });
  }

  // 2. Wave 2: Bake Original right before Pack Original (as fresh as possible!)
  const bakeDef = byDefId.get('baking');
  const origOvenRounds = Math.ceil(trayPlan.originalTrays.length / traysPerOvenLoad);
  const bakeOrigMins = origOvenRounds * roundMins;
  const bakeOrigEndMs = packOrigStartMs;
  const bakeOrigStartMs = bakeOrigEndMs - bakeOrigMins * MS_PER_MIN;

  const originalBakeRounds = buildRoundsForWave(
    trayPlan.originalTrays,
    bakeOrigStartMs,
    roundMins,
    traysPerOvenLoad,
    trayPlan.flavoredTrays.length,
    'original'
  );

  const bakeOrigStep = {
    ...bakeDef,
    id: 'baking_original',
    sourceStepId: 'baking',
    name: 'Bake Original Trays (Fresh)',
    track: 'oven',
    duration: bakeOrigMins,
    formulaNote: `${origOvenRounds} ${origOvenRounds === 1 ? 'round' : 'rounds'} × ${roundMins}m (${trayPlan.originalLayoutLabel} · ${trayPlan.originalWaveBreads} breads)`,
    notes: 'Baked last right before packing for peak freshness. Keep shaped original trays chilled until bake time.',
    startMs: bakeOrigStartMs,
    endMs: bakeOrigEndMs,
    isParallel: true,
    anchorLabel: 'Fresh before Packing',
    overlapsWith: [],
  };
  scheduled.push(bakeOrigStep);

  // 3. Flavored post-bake chain (Cool -> Fill -> Pack Flavored)
  const coolDef = byDefId.get('cooling');
  const fillDef = byDefId.get('filling');
  const coolMins = coolDef?.enabled ? computeStepDuration(coolDef, context).duration : 0;
  const fillCalc =
    fillDef?.enabled && filledBreads > 0
      ? computeStepDuration(fillDef, context)
      : { duration: 0, formulaNote: '' };
  const fillMins = fillCalc.duration;

  // Latest end for Pack Flavored is when Pack Original starts (so baker finishes packing flavored right as Original comes out)
  const latestFlavChainEndMs = packOrigStartMs;
  const flavPostBakeTotalMins = coolMins + fillMins + packFlavMins;
  const latestBakeFlavEndFromCoolingMs = latestFlavChainEndMs - flavPostBakeTotalMins * MS_PER_MIN;

  // Wave 1 (Bake Flavored) must finish before BOTH:
  //   (a) cooling/filling/packing starts, AND
  //   (b) oven is needed for Wave 2 (Bake Original)!
  const bakeFlavEndMs = Math.min(latestBakeFlavEndFromCoolingMs, bakeOrigStartMs);

  const flavOvenRounds = Math.ceil(trayPlan.flavoredTrays.length / traysPerOvenLoad);
  const bakeFlavMins = flavOvenRounds * roundMins;
  const bakeFlavStartMs = bakeFlavEndMs - bakeFlavMins * MS_PER_MIN;

  const flavoredBakeRounds = buildRoundsForWave(
    trayPlan.flavoredTrays,
    bakeFlavStartMs,
    roundMins,
    traysPerOvenLoad,
    0,
    'flavored'
  );

  const mixedNote =
    trayPlan.plainOnFlavoredWave > 0
      ? `Includes ${trayPlan.plainOnFlavoredWave} Original ${trayPlan.plainOnFlavoredWave === 1 ? 'bread' : 'breads'} sharing a tray with flavored breads (baked early so flavored breads cool); remaining ${trayPlan.originalWaveBreads} Original fill ${trayPlan.originalTrays.length === 1 ? 'a full tray' : 'full trays'} and bake fresh last.`
      : 'Flavored breads bake first so they have time to cool before cream filling.';

  const bakeFlavStep = {
    ...bakeDef,
    id: 'baking_flavored',
    sourceStepId: 'baking',
    name: 'Bake Flavored Trays',
    track: 'oven',
    duration: bakeFlavMins,
    formulaNote: `${flavOvenRounds} ${flavOvenRounds === 1 ? 'round' : 'rounds'} × ${roundMins}m (${trayPlan.flavoredLayoutLabel} · ${trayPlan.flavoredWaveBreads} breads)`,
    notes: mixedNote,
    startMs: bakeFlavStartMs,
    endMs: bakeFlavEndMs,
    isParallel: false,
    overlapsWith: [],
  };
  scheduled.push(bakeFlavStep);

  // Schedule Cool -> Fill -> Pack Flavored starting right after Bake Flavored finishes!
  let postCursorMs = bakeFlavEndMs;

  let coolStep = null;
  if (coolMins > 0) {
    coolStep = {
      ...coolDef,
      id: 'cooling',
      sourceStepId: 'cooling',
      name: 'Cool Flavored Breads',
      track: 'dough',
      duration: coolMins,
      formulaNote: `Fixed ${coolMins}m (flavored wave)`,
      notes: 'Cool baked flavored trays completely before piping whipped cream.',
      startMs: postCursorMs,
      endMs: postCursorMs + coolMins * MS_PER_MIN,
      isParallel: false,
      overlapsWith: [],
    };
    scheduled.push(coolStep);
    postCursorMs = coolStep.endMs;
  }

  let fillStep = null;
  if (fillMins > 0) {
    fillStep = {
      ...fillDef,
      id: 'filling',
      sourceStepId: 'filling',
      name: 'Pipe & Fill Flavored Breads',
      track: 'filling',
      duration: fillMins,
      formulaNote: fillCalc.formulaNote,
      startMs: postCursorMs,
      endMs: postCursorMs + fillMins * MS_PER_MIN,
      isParallel: false,
      overlapsWith: [],
    };
    scheduled.push(fillStep);
    postCursorMs = fillStep.endMs;
  }

  let packFlavStep = null;
  if (packFlavMins > 0) {
    packFlavStep = {
      ...packDef,
      id: 'packing_flavored',
      sourceStepId: 'packing',
      name: 'Pack Flavored Breads',
      track: 'packing',
      duration: packFlavMins,
      formulaNote: `${packFlavMins}m of ${packTotalMins}m pack (${trayPlan.flavoredWaveBreads} flavored wave)`,
      notes: 'Box filled breads while Original trays finish baking.',
      startMs: postCursorMs,
      endMs: postCursorMs + packFlavMins * MS_PER_MIN,
      isParallel: false,
      overlapsWith: [],
    };
    scheduled.push(packFlavStep);
    postCursorMs = packFlavStep.endMs;
  }

  // Record which flavored post-bake steps overlap with Bake Original
  const postBakeSteps = [coolStep, fillStep, packFlavStep].filter(Boolean);
  bakeOrigStep.overlapsWith = postBakeSteps
    .filter((s) => s.startMs < bakeOrigStep.endMs && s.endMs > bakeOrigStep.startMs)
    .map((s) => s.name);

  // 4. Pre-bake Dough Chain backward from bakeFlavStartMs (Mixing -> Bulk -> Shaping -> Proof)
  const preBakeIds = ['mixing', 'bulk_rise', 'shaping', 'final_proof'];
  const preBakeDefs = [];
  for (const sid of preBakeIds) {
    const step = byDefId.get(sid);
    if (!step?.enabled) continue;
    if (step.id === 'final_proof' && fermentation.mode === 'overnight') {
      const chillMins = Math.max(60, Math.round((Number(fermentation.overnightChillHours) || 10) * 60));
      const warmupMins = Math.max(0, Math.round(Number(fermentation.overnightWarmupMinutes) || 0));
      preBakeDefs.push({
        ...step,
        id: 'overnight_chill',
        sourceStepId: 'final_proof',
        name: 'Overnight Cold Proof (Fridge)',
        duration: chillMins,
        formulaNote: `${fermentation.overnightChillHours}h fridge retard (${fermentation.yeastPercent}% yeast)`,
        notes: `Cold-retard shaped breads overnight with ${fermentation.yeastPercent}% yeast.`,
      });
      if (warmupMins > 0) {
        preBakeDefs.push({
          ...step,
          id: 'morning_warmup',
          sourceStepId: 'final_proof',
          name: 'Morning Warm-Up & Proof',
          duration: warmupMins,
          formulaNote: `${warmupMins}m morning proof before bake`,
          notes: 'Remove flavored trays from fridge first; keep original trays chilled until their bake wave.',
        });
      }
    } else {
      const { duration, formulaNote } = computeStepDuration(step, context);
      if (duration > 0) {
        let stepNotes = step.notes;
        if (step.id === 'final_proof') {
          const humTip = getHumidityTip(Number(fermentation.ambientHumidityPct ?? state.equipment.referenceHumidityPct ?? 60));
          if (humTip) stepNotes = `${step.notes} ${humTip}`;
        }
        preBakeDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote, notes: stepNotes });
      }
    }
  }

  let preCursorMs = bakeFlavStartMs;
  const scheduledPre = [];
  for (let i = preBakeDefs.length - 1; i >= 0; i--) {
    const def = preBakeDefs[i];
    const endMs = preCursorMs;
    const startMs = endMs - def.duration * MS_PER_MIN;
    preCursorMs = startMs;
    scheduledPre.unshift({
      ...def,
      startMs,
      endMs,
      isParallel: false,
      overlapsWith: [],
    });
  }
  scheduled.push(...scheduledPre);

  // 5. Parallel steps (Preheat before Bake Flavored, Whip Cream before Fill, plus any custom parallel steps)
  const mainForOverlap = [...scheduledPre, bakeFlavStep, ...postBakeSteps];
  for (const step of steps) {
    if (!step.enabled || step.anchor === 'dough_chain') continue;
    if (step.requiresCream && creamBreads === 0) continue;
    if (step.requiresFilled && filledBreads === 0) continue;

    const { duration, formulaNote } = computeStepDuration(step, context);
    if (duration <= 0) continue;

    let endMs = targetFinishMs;
    let anchorLabel = 'Target Finish';

    if (step.anchor === 'before_bake') {
      endMs = bakeFlavStartMs;
      anchorLabel = 'Before Flavored Bake';
    } else if (step.anchor === 'before_fill') {
      endMs = fillStep ? fillStep.startMs : packFlavStep ? packFlavStep.startMs : packOrigStartMs;
      anchorLabel = 'Ready for Filling';
    }

    const startMs = endMs - duration * MS_PER_MIN;
    const overlapsWith = mainForOverlap
      .filter((m) => m.startMs < endMs && m.endMs > startMs)
      .map((m) => m.name);

    scheduled.push({
      ...step,
      sourceStepId: step.id,
      duration,
      formulaNote,
      startMs,
      endMs,
      isParallel: true,
      anchorLabel,
      overlapsWith,
    });
  }

  // Sort chronologically
  const allSteps = scheduled.sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    if (a.isParallel !== b.isParallel) return a.isParallel ? 1 : -1;
    return b.duration - a.duration;
  });

  const scheduleStartMs = allSteps.reduce((min, s) => Math.min(min, s.startMs), targetFinishMs);
  const wallClockMinutes = Math.round((targetFinishMs - scheduleStartMs) / MS_PER_MIN);
  const sequentialMinutes = allSteps.reduce((sum, s) => sum + s.duration, 0);
  const timeSavedMinutes = Math.max(0, sequentialMinutes - wallClockMinutes);

  const mixStep = scheduledPre.find((s) => s.id === 'mixing');
  const allBakeRounds = [...flavoredBakeRounds, ...originalBakeRounds];

  return {
    empty: false,
    splitWaves: true,
    targetFinishMs,
    scheduleStartMs,
    wallClockMinutes,
    sequentialMinutes,
    timeSavedMinutes,
    traysNeeded: trayPlan.trayCount,
    ovenRounds: totalOvenRounds,
    trayPlan,
    bakeRounds: allBakeRounds,
    flavoredBakeRounds,
    originalBakeRounds,
    steps: allSteps,
    milestones: {
      startMixMs: mixStep?.startMs ?? scheduleStartMs,
      bakeStartMs: bakeFlavStartMs,
      bakeEndMs: bakeOrigEndMs,
      originalBakeStartMs: bakeOrigStartMs,
      originalBakeEndMs: bakeOrigEndMs,
      fillStartMs: fillStep?.startMs ?? null,
      packStartMs: packFlavStep?.startMs ?? packOrigStartMs,
    },
  };
}
