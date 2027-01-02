// Pure, deterministic calculation engine for twenty2 Salt Bread Bake Planner.
// Supports boxes of 4 & 6 breads, multiple pickup times, optimal full-tray spacing
// (delaying pure full Original trays last), and parallel backward-scheduling with oven de-confliction.

import {
  formatPacificClock,
  getPacificDayOffsetLabel,
  parsePacificDateTimeMs,
} from './time.js';

const MS_PER_MIN = 60_000;

export function parseLocalDateTime(str) {
  return new Date(parsePacificDateTimeMs(str));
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
  return formatPacificClock(ms);
}

export function getDayOffsetLabel(ms, refFinishMs) {
  return getPacificDayOffsetLabel(ms, refFinishMs);
}

export function formatDateTimeShort(ms, refFinishMs) {
  const dayLabel = getDayOffsetLabel(ms, refFinishMs);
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
 * Formats an ordered array of tray sizes like [9, 12, 9, 12] into "9 → 12 → 9 → 12".
 */
export function formatTraySequence(trays) {
  if (!trays || trays.length === 0) return '—';
  return trays.join(' → ');
}

/**
 * Converts the active ingredient summary's planned trays into an editable customTrayPlan array.
 */
export function buildEditableTrayPlanFromIngredients(ing, fallbackFinishTime) {
  const items = [];
  let idx = 1;
  for (const p of ing?.activePickups || []) {
    const pTime = p.finishTime || fallbackFinishTime;
    for (const sz of p.trayPlan?.flavoredTrays || []) {
      items.push({ id: `ct_${idx++}`, size: sz, wave: 'flavored', pickupTime: pTime });
    }
    for (const sz of p.trayPlan?.originalTrays || []) {
      items.push({ id: `ct_${idx++}`, size: sz, wave: 'original', pickupTime: pTime });
    }
  }
  return items;
}

/**
 * Suggests a clean combination of 6-pack and 4-pack boxes for a bread total (preferring fewer boxes).
 */
export function suggestBoxes46(totalBreads) {
  if (totalBreads <= 0) return { six: 0, four: 0, remainder: 0, exact: true };
  // Try exact fit with maximum 6-packs first
  for (let six = Math.floor(totalBreads / 6); six >= 0; six--) {
    const rem = totalBreads - six * 6;
    if (rem % 4 === 0) {
      return { six, four: rem / 4, remainder: 0, exact: true };
    }
  }
  // No exact 4/6 combo (only happens for 1, 2, 3, 5, 7)
  const six = Math.floor(totalBreads / 6);
  const remAfterSix = totalBreads - six * 6;
  const four = Math.floor(remAfterSix / 4);
  const remainder = remAfterSix - four * 4;
  return { six, four, remainder, exact: false };
}

export function formatBoxSummary(fourPacks, sixPacks, loose = 0) {
  const parts = [];
  if (sixPacks > 0) parts.push(`${sixPacks}×6-pk`);
  if (fourPacks > 0) parts.push(`${fourPacks}×4-pk`);
  if (loose > 0) parts.push(`+${loose} loose`);
  return parts.length > 0 ? parts.join(' + ') : '0 boxes';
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
 */
function pickBestPureOriginalTrays(trays, allowedSizes, budget) {
  if (budget <= 0 || trays.length <= 1) {
    return { originalTrays: [], flavoredTrays: [...trays] };
  }

  const eligibleIndices = [];
  for (let i = 0; i < trays.length; i++) {
    if (allowedSizes.includes(trays[i]) && trays[i] <= budget) {
      eligibleIndices.push(i);
    }
  }
  if (eligibleIndices.length === 0) {
    return { originalTrays: [], flavoredTrays: [...trays] };
  }

  const maxSelectCount = trays.length - 1;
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
 * baked last right before packing), delaying Original ONLY for full pure-Original trays.
 * Optional `fixedTrays` locks the exact tray multiset (used for zero-extra-bread spillover waves).
 */
export function computeWaveTrayPlan(
  filledTarget,
  plainTarget,
  rawTraySizes,
  autoFillTrays = true,
  bakeOriginalLast = true,
  bufferFlavorIsPlain = true,
  fixedTrays = null
) {
  const allowedSizes = normalizeTraySizes(rawTraySizes);
  const targetTotal = filledTarget + plainTarget;

  if (targetTotal <= 0 && (!fixedTrays || fixedTrays.length === 0)) {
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

  let plan;
  if (Array.isArray(fixedTrays) && fixedTrays.length > 0) {
    const sorted = [...fixedTrays].sort((a, b) => b - a);
    const cap = sorted.reduce((a, b) => a + b, 0);
    plan = {
      allowedSizes,
      autoFillTrays,
      trayCount: sorted.length,
      trays: sorted,
      totalBakedBreads: cap,
      targetBreads: targetTotal,
      bufferBreads: Math.max(0, cap - targetTotal),
      layoutLabel: formatTrayLayout(sorted),
      allTraysFull: sorted.every((t) => allowedSizes.includes(t)),
    };
  } else {
    plan = computeTrayPlan(targetTotal, allowedSizes, autoFillTrays);
  }
  const effectivePlain = plainTarget + (bufferFlavorIsPlain ? plan.bufferBreads : 0);
  const effectiveFilled = filledTarget + (bufferFlavorIsPlain ? 0 : plan.bufferBreads);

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
 * Splits totalBreads evenly into mixer bowls.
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

function getMinutesFromTimePart(dateTimeStr) {
  const [, timePart = '17:00'] = String(dateTimeStr || '').split('T');
  const [hh, mm] = timePart.split(':').map(Number);
  return (Number.isFinite(hh) ? hh : 17) * 60 + (Number.isFinite(mm) ? mm : 0);
}

function isAtOrAfterFivePm(dateTimeStr) {
  return getMinutesFromTimePart(dateTimeStr) >= 17 * 60;
}

/**
 * Resolves a single pickup wave's flavor counts, 4/6-pack box counts, and tray plan.
 */
export function resolvePickupSummary(pickup, flavors, equipment, bufferFlavor) {
  const countsByFlavor = {};
  for (const f of flavors) countsByFlavor[f.id] = 0;

  let fourPacks = 0;
  let sixPacks = 0;
  let explicitBoxCapacity = 0;
  let incompleteBoxes = 0;
  let unassignedBreads = 0;
  let latePooledBoxes = 0;

  if (pickup.entryMode === 'boxes') {
    const boxes = Array.isArray(pickup.boxes) ? pickup.boxes : [];
    for (const box of boxes) {
      const sz = Number(box.size) === 4 ? 4 : 6;
      if (sz === 4) fourPacks += 1;
      else sixPacks += 1;
      explicitBoxCapacity += sz;

      if (getMinutesFromTimePart(box.pickupTime || pickup.finishTime) > 17 * 60) {
        latePooledBoxes += 1;
      }

      let assigned = 0;
      const items = box.items || {};
      for (const f of flavors) {
        const q = Math.max(0, Math.floor(Number(items[f.id]) || 0));
        countsByFlavor[f.id] += q;
        assigned += q;
      }
      if (assigned < sz) {
        unassignedBreads += sz - assigned;
        incompleteBoxes += 1;
      } else if (assigned > sz) {
        incompleteBoxes += 1;
      }
    }
  } else {
    fourPacks = Math.max(0, Math.floor(Number(pickup.boxCounts?.four) || 0));
    sixPacks = Math.max(0, Math.floor(Number(pickup.boxCounts?.six) || 0));
    explicitBoxCapacity = fourPacks * 4 + sixPacks * 6;
    const rawCounts = pickup.batchCounts || {};
    for (const f of flavors) {
      countsByFlavor[f.id] = Math.max(0, Math.floor(Number(rawCounts[f.id]) || 0));
    }
  }

  let assignedTargetBreads = 0;
  let targetFilled = 0;
  let targetPlain = 0;
  for (const f of flavors) {
    const c = countsByFlavor[f.id] || 0;
    assignedTargetBreads += c;
    if (f.needsFilling) targetFilled += c;
    else targetPlain += c;
  }
  const targetBreads = assignedTargetBreads + unassignedBreads;
  const targetPlainWithUnassigned = targetPlain + unassignedBreads;

  // Delay full pure-Original trays for 5:00 PM (and pooled late >= 5:00 PM) waves when count fills a full tray;
  // early (< 5:00 PM) pickups bake together when delayOriginalAt5pmOnly is enabled.
  const delayAt5pmOnly = equipment.delayOriginalAt5pmOnly !== false;
  const waveIs5pmOrLater = isAtOrAfterFivePm(pickup.finishTime);
  const allowOriginalDelay =
    equipment.bakeOriginalLast !== false && (!delayAt5pmOnly || waveIs5pmOrLater);

  // Support zero-extra-bread tray spillover adjustments when a late wave carves out full trays
  // and spills a few leftover breads onto the 5:00 PM wave without adding trays or buffer.
  const spill = pickup.spillover || null;
  const bakeTargetFilled = spill ? spill.bakeFilled : targetFilled;
  const bakeTargetPlain = spill ? spill.bakePlain : targetPlainWithUnassigned;
  const fixedTrays = spill ? spill.fixedTrays : null;

  const bufferFlavorIsPlain = bufferFlavor ? !bufferFlavor.needsFilling : true;
  const trayPlan = computeWaveTrayPlan(
    bakeTargetFilled,
    bakeTargetPlain,
    equipment.traySizes,
    equipment.autoFillTrays !== false,
    allowOriginalDelay,
    bufferFlavorIsPlain,
    fixedTrays
  );

  // Effective baked counts including any tray buffer for this pickup (for ingredient aggregation)
  const bakedByFlavor = { ...countsByFlavor };
  if (trayPlan.bufferBreads > 0 && bufferFlavor) {
    bakedByFlavor[bufferFlavor.id] = (bakedByFlavor[bufferFlavor.id] || 0) + trayPlan.bufferBreads;
  }

  let assignedBakedBreads = 0;
  let filledBreads = 0;
  let creamBreads = 0;
  for (const f of flavors) {
    const c = bakedByFlavor[f.id] || 0;
    assignedBakedBreads += c;
    if (f.needsFilling) filledBreads += c;
    if (f.usesCreamBase) creamBreads += c;
  }
  const totalBreads = assignedBakedBreads + unassignedBreads;

  // Wave bake-step counts (reflects actual breads baked in this wave when spillover is active)
  const waveTotalBreads = spill ? trayPlan.totalBakedBreads : totalBreads;
  const waveFilledBreads = spill
    ? bakeTargetFilled + (!bufferFlavorIsPlain ? trayPlan.bufferBreads : 0)
    : filledBreads;

  const suggested = suggestBoxes46(targetBreads);
  const effectiveFour = explicitBoxCapacity > 0 ? fourPacks : suggested.four;
  const effectiveSix = explicitBoxCapacity > 0 ? sixPacks : suggested.six;
  const looseBreads = explicitBoxCapacity > 0 ? Math.max(0, targetBreads - explicitBoxCapacity) : suggested.remainder;

  const finishMs = parseLocalDateTime(pickup.finishTime).getTime();

  return {
    id: pickup.id,
    name: pickup.name || 'Pickup',
    finishTime: pickup.finishTime,
    finishMs,
    entryMode: pickup.entryMode || 'totals',
    boxes: Array.isArray(pickup.boxes) ? pickup.boxes : [],
    boxCounts: { four: fourPacks, six: sixPacks },
    explicitBoxCapacity,
    incompleteBoxes,
    effectiveBoxes: { four: effectiveFour, six: effectiveSix, loose: looseBreads },
    boxLabel: formatBoxSummary(effectiveFour, effectiveSix, looseBreads),
    countsByFlavor,
    bakedByFlavor,
    unassignedBreads,
    latePooledBoxes,
    waveIs5pmOrLater,
    spillover: spill,
    targetBreads,
    targetFilled,
    targetPlain,
    bufferBreads: trayPlan.bufferBreads,
    totalBreads,
    waveTotalBreads,
    waveFilledBreads,
    filledBreads,
    creamBreads,
    plainBreads: totalBreads - filledBreads - unassignedBreads,
    trayPlan,
  };
}

/**
 * Groups individual boxes into bake/pickup waves by pickupTime.
 * When `poolLatePickupsAfter5pm` is enabled (default):
 *   - Prioritizes strictly minimizing extra buffer breads & total trays.
 *   - Allows late pickups (> 5:00 PM) to bake AFTER 5:00 PM at their own pickup time(s)
 *     whenever doing so adds ZERO extra trays and ZERO extra buffer breads compared to pooling!
 *   - Otherwise pools late pickups together (at earliest late time if zero extra breads, or into
 *     5:00 PM) so we never bake extra breads just to separate late waves.
 */
function getNormalizedPickups(state) {
  if (Array.isArray(state.boxes)) {
    const poolLate = state.equipment?.poolLatePickupsAfter5pm !== false;
    const allowedSizes = normalizeTraySizes(state.equipment?.traySizes);
    const autoFill = state.equipment?.autoFillTrays !== false;

    const countBoxesBreakdown = (boxList) => {
      const flavorById = new Map((state.flavors || []).map((f) => [f.id, f]));
      let total = 0;
      let filled = 0;
      let plain = 0;
      for (const b of boxList) {
        const sz = Number(b.size) === 4 ? 4 : 6;
        let assigned = 0;
        let bFilled = 0;
        let bPlain = 0;
        for (const [fid, rawQ] of Object.entries(b.items || {})) {
          const q = Math.max(0, Math.floor(Number(rawQ) || 0));
          if (q <= 0) continue;
          assigned += q;
          const fl = flavorById.get(fid);
          if (fl?.needsFilling) bFilled += q;
          else bPlain += q;
        }
        const unassigned = Math.max(0, sz - assigned);
        total += Math.max(sz, assigned);
        filled += bFilled;
        plain += bPlain + unassigned;
      }
      return { total, filled, plain };
    };
    const countBoxesBreads = (boxList) => countBoxesBreakdown(boxList).total;

    const byDate = new Map();
    for (const box of state.boxes) {
      const timeKey = box.pickupTime || state.targetFinish;
      const dateKey = (timeKey || '').slice(0, 10);
      if (!byDate.has(dateKey)) byDate.set(dateKey, []);
      byDate.get(dateKey).push({
        box,
        timeKey,
        mins: getMinutesFromTimePart(timeKey),
      });
    }

    const groups = new Map();
    const spilloverMetaByKey = new Map();
    const addToGroup = (timeKey, box) => {
      if (!groups.has(timeKey)) groups.set(timeKey, []);
      groups.get(timeKey).push(box);
    };

    for (const [dateKey, entries] of byDate.entries()) {
      const earlyEntries = entries.filter((e) => e.mins < 17 * 60);
      const fivePmEntries = entries.filter((e) => e.mins === 17 * 60);
      const lateEntries = entries.filter((e) => e.mins > 17 * 60);

      // Early (< 5:00 PM) boxes always stay at their own pickup time
      for (const e of earlyEntries) addToGroup(e.timeKey, e.box);

      if (!poolLate || lateEntries.length === 0) {
        for (const e of fivePmEntries) addToGroup(e.timeKey, e.box);
        for (const e of lateEntries) addToGroup(e.timeKey, e.box);
        continue;
      }

      // Group late entries by their exact pickup time
      const lateByTime = new Map();
      for (const e of lateEntries) {
        if (!lateByTime.has(e.timeKey)) lateByTime.set(e.timeKey, []);
        lateByTime.get(e.timeKey).push(e.box);
      }
      const lateTimeKeys = Array.from(lateByTime.keys()).sort();
      const fivePmBoxes = fivePmEntries.map((e) => e.box);
      const allLateBoxes = lateEntries.map((e) => e.box);

      // Strict minimum trays & buffer if all >= 5:00 PM orders were pooled together
      const fivePmStats = countBoxesBreakdown(fivePmBoxes);
      const lateStats = countBoxesBreakdown(allLateBoxes);
      const pooledAllPlan = computeTrayPlan(
        fivePmStats.total + lateStats.total,
        allowedSizes,
        autoFill
      );

      // Tier 1: Keep 5:00 PM and EVERY late pickup time separate (after 5:00 PM!) if zero extra trays & zero extra buffer
      let t1Trays = 0;
      let t1Buffer = 0;
      if (fivePmBoxes.length > 0) {
        const p5 = computeTrayPlan(fivePmStats.total, allowedSizes, autoFill);
        t1Trays += p5.trayCount;
        t1Buffer += p5.bufferBreads;
      }
      for (const tk of lateTimeKeys) {
        const pl = computeTrayPlan(countBoxesBreads(lateByTime.get(tk)), allowedSizes, autoFill);
        t1Trays += pl.trayCount;
        t1Buffer += pl.bufferBreads;
      }

      if (t1Trays <= pooledAllPlan.trayCount && t1Buffer <= pooledAllPlan.bufferBreads) {
        for (const b of fivePmBoxes) addToGroup(`${dateKey}T17:00`, b);
        for (const tk of lateTimeKeys) {
          for (const b of lateByTime.get(tk)) addToGroup(tk, b);
        }
        continue;
      }

      // Tier 2: Keep 5:00 PM separate AND pool all > 5:00 PM late orders into earliest late time (still after 5:00 PM!)
      if (fivePmBoxes.length > 0 && lateTimeKeys.length >= 2) {
        const p5 = computeTrayPlan(fivePmStats.total, allowedSizes, autoFill);
        const pLateAll = computeTrayPlan(lateStats.total, allowedSizes, autoFill);
        if (
          p5.trayCount + pLateAll.trayCount <= pooledAllPlan.trayCount &&
          p5.bufferBreads + pLateAll.bufferBreads <= pooledAllPlan.bufferBreads
        ) {
          for (const b of fivePmBoxes) addToGroup(`${dateKey}T17:00`, b);
          const earliestLateKey = lateTimeKeys[0];
          for (const b of allLateBoxes) addToGroup(earliestLateKey, b);
          continue;
        }
      }

      // Tier 2.5 (Zero-Extra-Bread Tray Spillover):
      // Carve out as many full trays as possible from pooledAllPlan.trays for late pickups (sum <= lateTotal),
      // so those full trays bake AFTER 5:00 PM with ZERO extra trays and ZERO extra buffer breads,
      // while the remaining leftover late breads spill onto the 5:00 PM trays!
      if (fivePmBoxes.length > 0 && pooledAllPlan.trays.length >= 2) {
        const { originalTrays: lateTrays, flavoredTrays: fivePmTrays } = pickBestPureOriginalTrays(
          pooledAllPlan.trays,
          allowedSizes,
          lateStats.total
        );
        const lateTrayCap = lateTrays.reduce((a, b) => a + b, 0);
        if (lateTrays.length > 0 && fivePmTrays.length > 0 && lateTrayCap > 0) {
          const spilloverTotal = lateStats.total - lateTrayCap;
          // Prefer spilling flavored late breads to the earlier 5:00 PM wave so late Original stays as fresh as possible
          const spilloverFilled = Math.min(lateStats.filled, spilloverTotal);
          const spilloverPlain = spilloverTotal - spilloverFilled;

          const fivePmKey = `${dateKey}T17:00`;
          const earliestLateKey = lateTimeKeys[0];
          for (const b of fivePmBoxes) addToGroup(fivePmKey, b);
          for (const b of allLateBoxes) addToGroup(earliestLateKey, b);

          spilloverMetaByKey.set(fivePmKey, {
            role: 'receiver',
            fixedTrays: fivePmTrays,
            bakeFilled: fivePmStats.filled + spilloverFilled,
            bakePlain: fivePmStats.plain + spilloverPlain,
            spilloverCount: spilloverTotal,
            peerTimeKey: earliestLateKey,
          });
          spilloverMetaByKey.set(earliestLateKey, {
            role: 'donor',
            fixedTrays: lateTrays,
            bakeFilled: lateStats.filled - spilloverFilled,
            bakePlain: lateStats.plain - spilloverPlain,
            spilloverCount: spilloverTotal,
            peerTimeKey: fivePmKey,
          });
          continue;
        }
      }

      // Tier 3: Late orders are smaller than a single full tray (< min tray size) -> pool into 5:00 PM (or earliest late time)
      const targetKey = fivePmBoxes.length > 0 ? `${dateKey}T17:00` : lateTimeKeys[0];
      for (const b of fivePmBoxes) addToGroup(targetKey, b);
      for (const b of allLateBoxes) addToGroup(targetKey, b);
    }

    return Array.from(groups.entries())
      .map(([timeKey, boxes], idx) => {
        const ms = parseLocalDateTime(timeKey).getTime();
        const spillover = spilloverMetaByKey.get(timeKey) || null;
        const laterCount = boxes.filter(
          (b) => getMinutesFromTimePart(b.pickupTime || timeKey) > getMinutesFromTimePart(timeKey)
        ).length;
        const label =
          boxes.length === 1 && boxes[0].name
            ? boxes[0].name
            : laterCount > 0
            ? `${boxes.length} boxes (incl. ${laterCount} late)`
            : `${boxes.length} boxes`;
        return {
          id: `pickup_${idx + 1}_${ms}`,
          name: label,
          finishTime: timeKey,
          entryMode: 'boxes',
          boxCounts: { four: 0, six: 0 },
          batchCounts: {},
          boxes,
          spillover,
        };
      })
      .sort((a, b) => parseLocalDateTime(a.finishTime).getTime() - parseLocalDateTime(b.finishTime).getTime());
  }

  if (Array.isArray(state.pickups) && state.pickups.length > 0) {
    return state.pickups;
  }
  return [
    {
      id: 'pickup_default',
      name: 'Pickup',
      finishTime: state.targetFinish,
      entryMode: 'totals',
      boxCounts: { four: 0, six: 0 },
      batchCounts: state.batchCounts || {},
      boxes: [],
    },
  ];
}

/**
 * Builds pickup summaries from a user-defined customTrayPlan while keeping ordered box counts
 * and flavor totals strictly tied to state.boxes.
 */
function buildCustomPickupSummaries(state, flavors, equipment, bufferFlavor) {
  const allowedSizes = normalizeTraySizes(equipment.traySizes);
  const customTrays = state.customTrayPlan
    .map((t, idx) => ({
      id: typeof t?.id === 'string' && t.id ? t.id : `ct_${idx + 1}`,
      size: Math.max(1, Math.min(36, Math.floor(Number(t?.size) || 9))),
      wave: t?.wave === 'original' ? 'original' : 'flavored',
      pickupTime:
        typeof t?.pickupTime === 'string' && t.pickupTime.includes('T')
          ? t.pickupTime
          : state.targetFinish,
    }))
    .filter((t) => t.size > 0);

  if (customTrays.length === 0) return null;

  const boxes = Array.isArray(state.boxes) ? state.boxes : [];
  let totalOrderedBreads = 0;
  let totalOrderedFilled = 0;
  let totalOrderedPlain = 0;
  let totalUnassigned = 0;

  const measureBox = (box) => {
    const sz = Number(box.size) === 4 ? 4 : 6;
    let assigned = 0;
    let filled = 0;
    let plain = 0;
    const counts = {};
    for (const f of flavors) {
      const q = Math.max(0, Math.floor(Number(box.items?.[f.id]) || 0));
      if (q <= 0) continue;
      counts[f.id] = q;
      assigned += q;
      if (f.needsFilling) filled += q;
      else plain += q;
    }
    const unassigned = Math.max(0, sz - assigned);
    return { sz, assigned, unassigned, total: assigned + unassigned, filled, plain, counts };
  };

  for (const b of boxes) {
    const m = measureBox(b);
    totalOrderedBreads += m.total;
    totalOrderedFilled += m.filled;
    totalOrderedPlain += m.plain;
    totalUnassigned += m.unassigned;
  }

  if (totalOrderedBreads <= 0) return null;

  // Group custom trays by pickupTime in chronological order, preserving exact tray order within each wave
  const traysByTime = new Map();
  for (const ct of customTrays) {
    if (!traysByTime.has(ct.pickupTime)) traysByTime.set(ct.pickupTime, []);
    traysByTime.get(ct.pickupTime).push(ct);
  }
  const timeKeys = Array.from(traysByTime.keys()).sort(
    (a, b) => parseLocalDateTime(a).getTime() - parseLocalDateTime(b).getTime()
  );

  // Assign each box to its exact pickupTime if present, otherwise nearest earlier (or earliest) wave
  const boxesByTime = new Map(timeKeys.map((tk) => [tk, []]));
  for (const box of boxes) {
    const bTime = box.pickupTime || state.targetFinish;
    if (boxesByTime.has(bTime)) {
      boxesByTime.get(bTime).push(box);
    } else {
      const bMs = parseLocalDateTime(bTime).getTime();
      let targetKey = timeKeys[0];
      for (const tk of timeKeys) {
        if (parseLocalDateTime(tk).getTime() <= bMs) targetKey = tk;
      }
      boxesByTime.get(targetKey).push(box);
    }
  }

  const customCapacity = customTrays.reduce((s, t) => s + t.size, 0);
  const totalBufferBreads = Math.max(0, customCapacity - totalOrderedBreads);
  const shortfallBreads = Math.max(0, totalOrderedBreads - customCapacity);
  const bufferFlavorIsPlain = bufferFlavor ? !bufferFlavor.needsFilling : true;
  const totalEffectiveFilled = totalOrderedFilled + (!bufferFlavorIsPlain ? totalBufferBreads : 0);

  // First build per-pickup raw stats
  const drafts = timeKeys.map((tk, idx) => {
    const waveTrays = traysByTime.get(tk);
    const flavoredTrays = waveTrays.filter((t) => t.wave !== 'original').map((t) => t.size);
    const originalTrays = waveTrays.filter((t) => t.wave === 'original').map((t) => t.size);
    const trays = [...flavoredTrays, ...originalTrays];
    const flavoredWaveBreads = flavoredTrays.reduce((a, b) => a + b, 0);
    const originalWaveBreads = originalTrays.reduce((a, b) => a + b, 0);
    const waveTotalBreads = flavoredWaveBreads + originalWaveBreads;

    const pBoxes = boxesByTime.get(tk) || [];
    const countsByFlavor = {};
    for (const f of flavors) countsByFlavor[f.id] = 0;

    let fourPacks = 0;
    let sixPacks = 0;
    let explicitBoxCapacity = 0;
    let incompleteBoxes = 0;
    let unassignedBreads = 0;
    let targetFilled = 0;
    let targetPlain = 0;
    let targetBreads = 0;

    for (const box of pBoxes) {
      const m = measureBox(box);
      if (m.sz === 4) fourPacks += 1;
      else sixPacks += 1;
      explicitBoxCapacity += m.sz;
      unassignedBreads += m.unassigned;
      if (m.assigned !== m.sz) incompleteBoxes += 1;
      targetFilled += m.filled;
      targetPlain += m.plain;
      targetBreads += m.total;
      for (const [fid, q] of Object.entries(m.counts)) {
        countsByFlavor[fid] = (countsByFlavor[fid] || 0) + q;
      }
    }

    return {
      idx,
      tk,
      finishMs: parseLocalDateTime(tk).getTime(),
      pBoxes,
      countsByFlavor,
      fourPacks,
      sixPacks,
      explicitBoxCapacity,
      incompleteBoxes,
      unassignedBreads,
      targetFilled,
      targetPlain,
      targetBreads,
      flavoredTrays,
      originalTrays,
      trays,
      flavoredWaveBreads,
      originalWaveBreads,
      waveTotalBreads,
      waveFilledBreads: 0,
    };
  });

  // Allocate filled breads across waves that have flavored trays so filling & cooling durations stay accurate
  let placedFilled = 0;
  for (const d of drafts) {
    if (d.flavoredTrays.length > 0) {
      d.waveFilledBreads = Math.min(d.flavoredWaveBreads, d.targetFilled);
      placedFilled += d.waveFilledBreads;
    }
  }
  let remFilled = Math.max(0, totalEffectiveFilled - placedFilled);
  for (const d of drafts) {
    if (remFilled <= 0) break;
    if (d.flavoredTrays.length > 0) {
      const room = Math.max(0, d.flavoredWaveBreads - d.waveFilledBreads);
      const add = Math.min(room, remFilled);
      d.waveFilledBreads += add;
      remFilled -= add;
    }
  }
  // If user put all trays into Original wave while filled breads exist, keep single-wave filled accounting intact
  if (remFilled > 0 && drafts.every((d) => d.flavoredTrays.length === 0)) {
    for (const d of drafts) {
      d.waveFilledBreads = d.targetFilled;
    }
  }

  // Distribute totalBufferBreads across pickups (attach to first pickup that has spare capacity, else pickup 0)
  const bufferHolderIdx = Math.max(
    0,
    drafts.findIndex((d) => d.waveTotalBreads > d.targetBreads)
  );

  const pickupSummaries = drafts.map((d, i) => {
    const pBuffer = i === bufferHolderIdx ? totalBufferBreads : 0;
    const bakedByFlavor = { ...d.countsByFlavor };
    if (pBuffer > 0 && bufferFlavor) {
      bakedByFlavor[bufferFlavor.id] = (bakedByFlavor[bufferFlavor.id] || 0) + pBuffer;
    }

    let assignedBaked = 0;
    let filledBreads = 0;
    let creamBreads = 0;
    for (const f of flavors) {
      const c = bakedByFlavor[f.id] || 0;
      assignedBaked += c;
      if (f.needsFilling) filledBreads += c;
      if (f.usesCreamBase) creamBreads += c;
    }
    const totalBreads = assignedBaked + d.unassignedBreads;
    const splitWaves = d.flavoredTrays.length > 0 && d.originalTrays.length > 0;
    const plainOnFlavoredWave =
      d.flavoredTrays.length > 0 ? Math.max(0, d.flavoredWaveBreads - d.waveFilledBreads) : 0;

    const trayPlan = {
      allowedSizes,
      autoFillTrays: equipment.autoFillTrays !== false,
      isCustom: true,
      customCapacity: d.waveTotalBreads,
      shortfallBreads: i === 0 ? shortfallBreads : 0,
      trayCount: d.trays.length,
      trays: d.trays,
      totalBakedBreads: d.waveTotalBreads,
      targetBreads: d.targetBreads,
      bufferBreads: pBuffer,
      layoutLabel: formatTrayLayout(d.trays),
      orderLabel: formatTraySequence(d.trays),
      allTraysFull: d.trays.every((sz) => allowedSizes.includes(sz)),
      splitWaves,
      flavoredTrays: d.flavoredTrays,
      originalTrays: d.originalTrays,
      flavoredWaveBreads: d.flavoredWaveBreads,
      originalWaveBreads: d.originalWaveBreads,
      plainOnFlavoredWave,
      flavoredLayoutLabel: formatTrayLayout(d.flavoredTrays),
      originalLayoutLabel: formatTrayLayout(d.originalTrays),
      flavoredOrderLabel: formatTraySequence(d.flavoredTrays),
      originalOrderLabel: formatTraySequence(d.originalTrays),
    };

    const suggested = suggestBoxes46(d.targetBreads);
    const effectiveFour = d.explicitBoxCapacity > 0 ? d.fourPacks : suggested.four;
    const effectiveSix = d.explicitBoxCapacity > 0 ? d.sixPacks : suggested.six;
    const looseBreads =
      d.explicitBoxCapacity > 0 ? Math.max(0, d.targetBreads - d.explicitBoxCapacity) : suggested.remainder;

    const label =
      d.pBoxes.length === 1 && d.pBoxes[0].name
        ? d.pBoxes[0].name
        : d.pBoxes.length > 0
        ? `${d.pBoxes.length} boxes`
        : 'Custom wave';

    return {
      id: `pickup_custom_${i + 1}_${d.finishMs}`,
      name: label,
      finishTime: d.tk,
      finishMs: d.finishMs,
      entryMode: 'boxes',
      boxes: d.pBoxes,
      boxCounts: { four: d.fourPacks, six: d.sixPacks },
      explicitBoxCapacity: d.explicitBoxCapacity,
      incompleteBoxes: d.incompleteBoxes,
      effectiveBoxes: { four: effectiveFour, six: effectiveSix, loose: looseBreads },
      boxLabel: formatBoxSummary(effectiveFour, effectiveSix, looseBreads),
      countsByFlavor: d.countsByFlavor,
      bakedByFlavor,
      unassignedBreads: d.unassignedBreads,
      latePooledBoxes: 0,
      waveIs5pmOrLater: isAtOrAfterFivePm(d.tk),
      spillover: null,
      targetBreads: d.targetBreads,
      targetFilled: d.targetFilled,
      targetPlain: d.targetPlain,
      bufferBreads: pBuffer,
      totalBreads,
      waveTotalBreads: d.waveTotalBreads,
      waveFilledBreads: d.waveFilledBreads,
      filledBreads,
      creamBreads,
      plainBreads: totalBreads - filledBreads - d.unassignedBreads,
      trayPlan,
    };
  });

  return {
    pickupSummaries,
    customCapacity,
    shortfallBreads,
    bufferBreads: totalBufferBreads,
  };
}

/**
 * Computes per-pickup summaries, combined tray plan, buffer allocation, and all scaled ingredients.
 */
export function calculateIngredients(state) {
  const { doughRecipe, flavors, equipment, fermentation } = state;

  const bufferFlavor =
    flavors.find((f) => f.id === equipment.bufferFlavorId) ||
    flavors.find((f) => f.id === 'original') ||
    flavors[0] ||
    null;

  const hasCustomPlan = Array.isArray(state.customTrayPlan) && state.customTrayPlan.length > 0;
  const customResult = hasCustomPlan
    ? buildCustomPickupSummaries(state, flavors, equipment, bufferFlavor)
    : null;

  const pickupSummaries = customResult
    ? customResult.pickupSummaries
    : getNormalizedPickups(state).map((p) =>
        resolvePickupSummary(p, flavors, equipment, bufferFlavor)
      );
  const activePickups = pickupSummaries
    .filter((p) => (customResult ? p.trayPlan.trayCount > 0 : p.totalBreads > 0))
    .sort((a, b) => a.finishMs - b.finishMs);

  let targetBreads = 0;
  let targetFilled = 0;
  let targetPlain = 0;
  let unassignedBreads = 0;
  let bufferBreads = 0;
  let totalBreads = 0;
  let filledBreads = 0;
  let creamBreads = 0;
  let totalFourPacks = 0;
  let totalSixPacks = 0;
  let totalLoose = 0;

  const targetByFlavor = {};
  const bufferByFlavor = {};
  for (const f of flavors) {
    targetByFlavor[f.id] = 0;
    bufferByFlavor[f.id] = 0;
  }

  for (const ps of pickupSummaries) {
    targetBreads += ps.targetBreads;
    targetFilled += ps.targetFilled;
    targetPlain += ps.targetPlain;
    unassignedBreads += ps.unassignedBreads || 0;
    bufferBreads += ps.bufferBreads;
    totalBreads += ps.totalBreads;
    filledBreads += ps.filledBreads;
    creamBreads += ps.creamBreads;
    if (ps.targetBreads > 0) {
      totalFourPacks += ps.effectiveBoxes.four;
      totalSixPacks += ps.effectiveBoxes.six;
      totalLoose += ps.effectiveBoxes.loose;
    }
    for (const f of flavors) {
      targetByFlavor[f.id] += ps.countsByFlavor[f.id] || 0;
      const diff = (ps.bakedByFlavor[f.id] || 0) - (ps.countsByFlavor[f.id] || 0);
      if (diff > 0) bufferByFlavor[f.id] += diff;
    }
  }

  // Combined trayPlan summary (exact single-pickup trayPlan when 1 active pickup)
  const isCustomTrayPlan = Boolean(customResult);
  const shortfallBreads = customResult ? customResult.shortfallBreads : 0;
  let trayPlan;
  if (activePickups.length === 1) {
    trayPlan = {
      ...activePickups[0].trayPlan,
      isCustom: isCustomTrayPlan,
      customCapacity: customResult ? customResult.customCapacity : activePickups[0].trayPlan.totalBakedBreads,
      shortfallBreads,
      orderLabel: formatTraySequence(activePickups[0].trayPlan.trays),
    };
  } else if (activePickups.length === 0) {
    const emptyPlan = computeWaveTrayPlan(0, 0, equipment.traySizes, equipment.autoFillTrays !== false, equipment.bakeOriginalLast !== false, true);
    trayPlan = {
      ...emptyPlan,
      isCustom: false,
      customCapacity: 0,
      shortfallBreads: 0,
      orderLabel: '—',
    };
  } else {
    const allTrays = activePickups.flatMap((p) => p.trayPlan.trays);
    const flavTrays = activePickups.flatMap((p) => p.trayPlan.flavoredTrays);
    const origTrays = activePickups.flatMap((p) => p.trayPlan.originalTrays);
    trayPlan = {
      allowedSizes: normalizeTraySizes(equipment.traySizes),
      autoFillTrays: equipment.autoFillTrays !== false,
      isCustom: isCustomTrayPlan,
      customCapacity: customResult ? customResult.customCapacity : allTrays.reduce((a, b) => a + b, 0),
      shortfallBreads,
      trayCount: allTrays.length,
      trays: allTrays,
      totalBakedBreads: customResult ? customResult.customCapacity : totalBreads,
      targetBreads,
      bufferBreads,
      layoutLabel: formatTrayLayout(allTrays),
      orderLabel: formatTraySequence(allTrays),
      allTraysFull: activePickups.every((p) => p.trayPlan.allTraysFull),
      splitWaves: activePickups.some((p) => p.trayPlan.splitWaves),
      flavoredTrays: flavTrays,
      originalTrays: origTrays,
      flavoredWaveBreads: flavTrays.reduce((a, b) => a + b, 0),
      originalWaveBreads: origTrays.reduce((a, b) => a + b, 0),
      plainOnFlavoredWave: activePickups.reduce((a, p) => a + p.trayPlan.plainOnFlavoredWave, 0),
      flavoredLayoutLabel: formatTrayLayout(flavTrays),
      originalLayoutLabel: formatTrayLayout(origTrays),
    };
  }

  const activeFlavors = flavors
    .map((f) => {
      const targetCount = targetByFlavor[f.id] || 0;
      const bufferCount = bufferByFlavor[f.id] || 0;
      const count = targetCount + bufferCount;
      return { ...f, targetCount, bufferCount, count };
    })
    .filter((f) => f.count > 0);

  const baseBatchSize = Math.max(1, Number(doughRecipe.baseBatchSize) || 8);
  const yeastPercent = Math.max(5, Math.min(200, Number(fermentation.yeastPercent) || 100));
  const mixerSplit = computeMixerSplit(totalBreads, Number(equipment.mixerMaxBreads) || 0);

  // Base dough calculation (scaled to totalBreads across all pickups)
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

  // Salted butter core
  const saltedButterPerBread = Number(doughRecipe.saltedButterPerBread) || 0;
  const saltedButterTotalGrams = saltedButterPerBread * totalBreads;
  const butterStickGrams = Number(doughRecipe.butterStickGrams) || 113.4;
  const saltedButterSticks = butterStickGrams > 0 ? saltedButterTotalGrams / butterStickGrams : 0;

  // Cream base aggregation + per-flavor breakdown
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
    pickupSummaries,
    activePickups,
    boxTotals: {
      four: totalFourPacks,
      six: totalSixPacks,
      loose: totalLoose,
      label: formatBoxSummary(totalFourPacks, totalSixPacks, totalLoose),
    },
    targetBreads,
    targetFilled,
    targetPlain,
    unassignedBreads,
    bufferBreads,
    bufferFlavorId: bufferFlavor ? bufferFlavor.id : null,
    bufferFlavorName: bufferFlavor ? bufferFlavor.name : 'Original',
    trayPlan,
    totalBreads,
    filledBreads,
    creamBreads,
    plainBreads: totalBreads - filledBreads - unassignedBreads,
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
 * Baking-science fermentation & proofing time model:
 * - Reference baseline is calibrated for a sealed proofing box (~85% RH, negligible evaporative cooling / no skinning)
 *   at refTempF (73°F) and 100% yeast.
 * - Temperature: Q10 yeast kinetics (Q10 = 2.2 per 10°C / 18°F)
 * - Sealed proofing box (default): traps dough moisture at >= 85% RH with minimal airflow (ΔT_evap = 1°F, no skinning),
 *   shielding the dough from dry room air.
 * - Open-air / uncovered proofing (sealedProofBox = false):
 *     1. Evaporative cooling lowers effective dough surface temp: T_eff = T_ambient - 6°F * (1 - RH)
 *     2. Surface skinning resistance below 78% RH: f_skin(RH) = RH < 0.78 ? 1 + 0.35 * (0.78 - RH) : 1
 * - Yeast %: inverse power law (100 / yeastPct)^0.85
 */
export function computeFermentationFactors({
  ambientTempF = 73,
  refTempF = 73,
  ambientHumidityPct = 73,
  refHumidityPct = 73,
  yeastPercent = 100,
  isCovered = false,
  sealedProofBox = true,
} = {}) {
  const Q10 = 2.2;
  const rhCrit = 0.78;
  const ambientRh = Math.min(1, Math.max(0.1, (Number(ambientHumidityPct) || 73) / 100));

  // Reference baseline: sealed proofing box (~85% RH internal, ΔT_evap = 1°F, zero skinning)
  const refEffectiveRh = Math.max(Math.min(1, Math.max(0.1, (Number(refHumidityPct) || 73) / 100)), 0.85);
  const refEffectiveTempF = (Number(refTempF) || 73) - 1.0 * (1 - refEffectiveRh);

  const enclosed = Boolean(sealedProofBox || isCovered);
  let effectiveRh;
  let effectiveTempF;
  let skinRatio;

  if (enclosed) {
    effectiveRh = Math.max(ambientRh, 0.85);
    effectiveTempF = (Number(ambientTempF) || 73) - 1.0 * (1 - effectiveRh);
    skinRatio = 1.0;
  } else {
    effectiveRh = ambientRh;
    effectiveTempF = (Number(ambientTempF) || 73) - 6.0 * (1 - effectiveRh);
    skinRatio = effectiveRh < rhCrit ? 1 + 0.35 * (rhCrit - effectiveRh) : 1.0;
  }

  const tempTimeMult = Math.pow(Q10, (refEffectiveTempF - effectiveTempF) / 18);

  // Standard baker's inverse yeast scaling: Time1 * Yeast1 = Time2 * Yeast2 (25% yeast = 4x -> 2.5h becomes 10h overnight)
  const clampedYeast = Math.max(5, Math.min(200, Number(yeastPercent) || 100));
  const yeastTimeMult = 100 / clampedYeast;

  return {
    timeMultiplier: tempTimeMult * skinRatio * yeastTimeMult,
    effectiveTempF,
    refEffectiveTempF,
    effectiveHumidityPct: Math.round(effectiveRh * 100),
    tempTimeMult,
    skinRatio,
    yeastTimeMult,
    enclosed,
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

  if (step.id === 'final_proof' || (step.id === 'bulk_rise' && fermentation.mode !== 'overnight')) {
    const refTemp = Number(equipment.referenceTempF) || 73;
    const refHum = Number(equipment.referenceHumidityPct) || 73;
    const actualTemp = Number(fermentation.ambientTempF) || 73;
    const actualHum = Number.isFinite(Number(fermentation.ambientHumidityPct))
      ? Number(fermentation.ambientHumidityPct)
      : refHum;
    const yeastPct = Math.max(5, Math.min(200, Number(fermentation.yeastPercent) || 100));

    if (fermentation.autoAdjustProof) {
      const isBulk = step.id === 'bulk_rise';
      const sealedBox = fermentation.sealedProofBox !== false;
      const factors = computeFermentationFactors({
        ambientTempF: actualTemp,
        refTempF: refTemp,
        ambientHumidityPct: actualHum,
        refHumidityPct: refHum,
        yeastPercent: yeastPct,
        isCovered: isBulk,
        sealedProofBox: sealedBox,
      });
      const adjusted = Math.max(minMins, Math.round(base * factors.timeMultiplier));
      const isBaseline =
        actualTemp === refTemp &&
        yeastPct === 100 &&
        Math.abs(factors.timeMultiplier - 1) < 0.005;
      const envLabel = factors.enclosed
        ? `sealed box ~${factors.effectiveHumidityPct}% RH`
        : `open air ${actualHum}% RH → ${factors.effectiveTempF.toFixed(1)}°F eff.`;
      const note = isBaseline
        ? `${base}m baseline (${refTemp}°F, ${envLabel}, 100% yeast)`
        : `${base}m × ${factors.timeMultiplier.toFixed(2)} (${actualTemp}°F, ${envLabel}, ${yeastPct}% yeast)`;
      return { duration: adjusted, formulaNote: note };
    }
    if (step.id === 'final_proof' && fermentation.mode === 'overnight') {
      const manualMins = Math.max(60, Math.round((Number(fermentation.overnightChillHours) || 10) * 60));
      return {
        duration: manualMins,
        formulaNote: `Manual ${fermentation.overnightChillHours || 10}h overnight room-temp proof (${actualTemp}°F, ${yeastPct}% yeast)`,
      };
    }
    return {
      duration: base,
      formulaNote: `Fixed ${base}m (auto-scale off · ${actualTemp}°F, ${actualHum}% RH, ${yeastPct}% yeast)`,
    };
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
 * Finds the latest non-overlapping interval of length `durationMs` ending on or before `deadlineMs`,
 * given an array of occupied `{ startMs, endMs }` intervals.
 */
function findLatestFreeSlot(deadlineMs, durationMs, occupied) {
  let candidateEnd = deadlineMs;
  let candidateStart = candidateEnd - durationMs;

  // Iteratively push earlier if overlapping any occupied interval
  let changed = true;
  while (changed) {
    changed = false;
    for (const occ of occupied) {
      if (candidateStart < occ.endMs && candidateEnd > occ.startMs) {
        candidateEnd = occ.startMs;
        candidateStart = candidateEnd - durationMs;
        changed = true;
      }
    }
  }
  return { startMs: candidateStart, endMs: candidateEnd };
}

/**
 * Builds the shared pre-bake dough steps (Mix -> Bulk -> Shape -> Proof / Overnight) backward from `bakeStartMs`.
 */
function buildPreBakeDoughSteps(state, context, bakeStartMs, isMultiPickup) {
  const { fermentation, steps, equipment } = state;
  const byDefId = new Map(steps.map((s) => [s.id, s]));
  const preBakeIds = ['mixing', 'bulk_rise', 'shaping', 'final_proof'];
  const preBakeDefs = [];

  for (const sid of preBakeIds) {
    const step = byDefId.get(sid);
    if (!step?.enabled) continue;
    if (step.id === 'final_proof' && fermentation.mode === 'overnight') {
      const { duration, formulaNote } = computeStepDuration(step, context);
      const envText =
        fermentation.sealedProofBox !== false
          ? 'in sealed proofing box at room temp'
          : `at room temp (${fermentation.ambientTempF}°F, ${fermentation.ambientHumidityPct ?? 73}% RH)`;
      let overnightNote = `Overnight room-temperature proof ${envText} with ${fermentation.yeastPercent}% yeast — goes straight into the oven in the morning.`;
      if (fermentation.sealedProofBox === false) {
        const humTip = getHumidityTip(
          Number(fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73)
        );
        if (humTip) overnightNote = `${overnightNote} ${humTip}`;
      }
      if (isMultiPickup) {
        overnightNote = `${overnightNote} Chill later-pickup trays in the morning once proofed so they don't overproof.`;
      }
      preBakeDefs.push({
        ...step,
        id: 'overnight_proof',
        sourceStepId: 'final_proof',
        name: 'Overnight Proof (Room Temp)',
        duration,
        formulaNote,
        notes: overnightNote,
      });
    } else {
      const { duration, formulaNote } = computeStepDuration(step, context);
      if (duration > 0) {
        let stepNotes = step.notes;
        if (step.id === 'final_proof') {
          const envDesc =
            fermentation.sealedProofBox !== false
              ? 'in sealed proofing box'
              : `at ${fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73}% RH (open air)`;
          stepNotes = `Proofing at ${fermentation.ambientTempF}°F ${envDesc} with ${fermentation.yeastPercent}% yeast.`;
          if (fermentation.sealedProofBox === false) {
            const humTip = getHumidityTip(
              Number(fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73)
            );
            if (humTip) stepNotes = `${stepNotes} ${humTip}`;
          }
        }
        if (step.id === 'final_proof' && isMultiPickup) {
          stepNotes = `${stepNotes} Chill trays for later pickups so they don't overproof before their bake wave.`;
        }
        preBakeDefs.push({ ...step, sourceStepId: step.id, duration, formulaNote, notes: stepNotes });
      }
    }
  }

  let cursorMs = bakeStartMs;
  const scheduledPre = [];
  for (let i = preBakeDefs.length - 1; i >= 0; i--) {
    const def = preBakeDefs[i];
    const endMs = cursorMs;
    const startMs = endMs - def.duration * MS_PER_MIN;
    cursorMs = startMs;
    scheduledPre.unshift({
      ...def,
      startMs,
      endMs,
      isParallel: false,
      overlapsWith: [],
    });
  }
  return scheduledPre;
}

/**
 * Backward-schedules all enabled steps across 1 or more pickup times, supporting
 * full-tray fresh-Original delay, parallel preheat & cream whipping, and zero oven collisions.
 */
export function calculateSchedule(state, ingredientSummary) {
  const { totalBreads, filledBreads, creamBreads, mixerSplit, trayPlan, activePickups } = ingredientSummary;
  const { equipment, fermentation, steps } = state;

  const fallbackFinishMs = parseLocalDateTime(
    activePickups[activePickups.length - 1]?.finishTime || state.targetFinish
  ).getTime();

  if (totalBreads <= 0 || activePickups.length === 0) {
    return {
      empty: true,
      multiPickup: false,
      pickupCount: 0,
      earliestFinishMs: fallbackFinishMs,
      targetFinishMs: fallbackFinishMs,
      scheduleStartMs: fallbackFinishMs,
      wallClockMinutes: 0,
      sequentialMinutes: 0,
      timeSavedMinutes: 0,
      traysNeeded: 0,
      ovenRounds: 0,
      trayPlan,
      bakeRounds: [],
      flavoredBakeRounds: [],
      originalBakeRounds: [],
      roundsByStepId: {},
      steps: [],
      milestones: {},
    };
  }

  const traysPerOvenLoad = Math.max(1, Math.floor(Number(equipment.traysPerOvenLoad) || 1));
  const stepDefById = new Map(steps.map((s) => [s.id, s]));
  const bakeStepDef = stepDefById.get('baking');
  const roundMins = Math.max(1, Number(bakeStepDef?.baseMinutes) || 30);

  // Multi-pickup scheduler when 2+ active pickups exist
  if (activePickups.length >= 2) {
    return calculateMultiPickupSchedule(
      state,
      ingredientSummary,
      traysPerOvenLoad,
      roundMins
    );
  }

  // Single-pickup scheduler (uses that pickup's exact finishMs)
  const onlyPickup = activePickups[0];
  const targetFinishMs = onlyPickup.finishMs;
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

  // Standard single-wave parallel schedule
  const bufferMins = Math.max(0, Number(equipment.pickupBufferMinutes ?? 15) || 0);
  const mainChainDefs = [];
  const parallelDefs = [];

  for (const step of steps) {
    if (!step.enabled) continue;
    if (step.requiresCream && creamBreads === 0) continue;
    if (step.requiresFilled && filledBreads === 0) continue;
    if (step.id === 'cooling' && filledBreads === 0 && equipment.bakeOriginalLast !== false) continue;

    if (step.anchor === 'dough_chain') {
      if (step.id === 'final_proof' && fermentation.mode === 'overnight') {
        const { duration, formulaNote } = computeStepDuration(step, context);
        const envText =
          fermentation.sealedProofBox !== false
            ? 'in sealed proofing box at room temp'
            : `at room temp (${fermentation.ambientTempF}°F, ${fermentation.ambientHumidityPct ?? 73}% RH)`;
        let overnightNote = `Overnight room-temperature proof ${envText} with ${fermentation.yeastPercent}% yeast — goes straight into the oven in the morning.`;
        if (fermentation.sealedProofBox === false) {
          const humTip = getHumidityTip(
            Number(fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73)
          );
          if (humTip) overnightNote = `${overnightNote} ${humTip}`;
        }
        mainChainDefs.push({
          ...step,
          id: 'overnight_proof',
          sourceStepId: 'final_proof',
          name: 'Overnight Proof (Room Temp)',
          duration,
          formulaNote,
          notes: overnightNote,
        });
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
            if (equipment.delayOriginalAt5pmOnly !== false && !onlyPickup.waveIs5pmOrLater) {
              customNotes = `Fresh Original delay applies to 5:00 PM & pooled late pickups only, so all trays bake together for this early pickup.`;
            } else {
              customNotes = `${trayPlan.plainOnFlavoredWave} Original ${trayPlan.plainOnFlavoredWave === 1 ? 'bread shares' : 'breads share'} a tray with flavored breads (< ${minTray} full tray), so all trays bake early enough for flavored breads to cool.`;
            }
          }
          if (step.id === 'final_proof') {
            const envDesc =
              fermentation.sealedProofBox !== false
                ? 'in sealed proofing box'
                : `at ${fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73}% RH (open air)`;
            customNotes = `Proofing at ${fermentation.ambientTempF}°F ${envDesc} with ${fermentation.yeastPercent}% yeast.`;
            if (fermentation.sealedProofBox === false) {
              const humTip = getHumidityTip(
                Number(fermentation.ambientHumidityPct ?? equipment.referenceHumidityPct ?? 73)
              );
              if (humTip) customNotes = `${customNotes} ${humTip}`;
            }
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

  if (bufferMins > 0) {
    mainChainDefs.push({
      id: 'pickup_buffer',
      sourceStepId: 'pickup_buffer',
      name: 'Ready / Pickup Buffer',
      track: 'packing',
      enabled: true,
      duration: bufferMins,
      formulaNote: `${bufferMins}m buffer before pickup`,
      notes: `Packing finishes ${bufferMins}m before pickup so orders are staged and ready early.`,
      anchor: 'dough_chain',
      isBuffer: true,
    });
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
        anchorLabel = def.id === 'whip_cream' ? 'During Final Proof' : 'Before Baking';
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
    multiPickup: false,
    pickupCount: 1,
    splitWaves: false,
    earliestFinishMs: targetFinishMs,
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
    roundsByStepId: bakeStep ? { baking: bakeRounds } : {},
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
 * Single-pickup split-wave backward scheduler (Wave 1 Flavored + Wave 2 Fresh Original).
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
  const { steps } = state;

  const byDefId = new Map(steps.map((s) => [s.id, s]));
  const scheduled = [];
  const bufferMins = Math.max(0, Number(state.equipment.pickupBufferMinutes ?? 15) || 0);
  const packDeadlineMs = targetFinishMs - bufferMins * MS_PER_MIN;

  if (bufferMins > 0) {
    scheduled.push({
      id: 'pickup_buffer',
      sourceStepId: 'pickup_buffer',
      name: 'Ready / Pickup Buffer',
      track: 'packing',
      duration: bufferMins,
      formulaNote: `${bufferMins}m buffer before pickup`,
      notes: `Packing finishes ${bufferMins}m before pickup so orders are staged and ready early.`,
      startMs: packDeadlineMs,
      endMs: targetFinishMs,
      isParallel: false,
      isBuffer: true,
      overlapsWith: [],
    });
  }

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

  const packOrigEndMs = packDeadlineMs;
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

  const coolDef = byDefId.get('cooling');
  const fillDef = byDefId.get('filling');
  const coolMins = coolDef?.enabled ? computeStepDuration(coolDef, context).duration : 0;
  const fillCalc =
    fillDef?.enabled && filledBreads > 0
      ? computeStepDuration(fillDef, context)
      : { duration: 0, formulaNote: '' };
  const fillMins = fillCalc.duration;

  const latestFlavChainEndMs = packOrigStartMs;
  const flavPostBakeTotalMins = coolMins + fillMins + packFlavMins;
  const latestBakeFlavEndFromCoolingMs = latestFlavChainEndMs - flavPostBakeTotalMins * MS_PER_MIN;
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

  const postBakeSteps = [coolStep, fillStep, packFlavStep].filter(Boolean);
  bakeOrigStep.overlapsWith = postBakeSteps
    .filter((s) => s.startMs < bakeOrigStep.endMs && s.endMs > bakeOrigStep.startMs)
    .map((s) => s.name);

  const scheduledPre = buildPreBakeDoughSteps(state, context, bakeFlavStartMs, false);
  scheduled.push(...scheduledPre);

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
      anchorLabel = step.id === 'whip_cream' ? 'During Final Proof' : 'Before Flavored Bake';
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
    multiPickup: false,
    pickupCount: 1,
    splitWaves: true,
    earliestFinishMs: targetFinishMs,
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
    roundsByStepId: {
      baking_flavored: flavoredBakeRounds,
      baking_original: originalBakeRounds,
    },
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

/**
 * Multi-pickup scheduler (2+ active pickup times):
 * - Single shared dough prep & single shared cream whip.
 * - Per-pickup baking, cooling, filling, and packing targeted to each pickup's exact time.
 * - 2-pass oven gap allocator keeps every pickup's fresh Original trays closest to its pickup
 *   time while shifting Flavored bakes into non-overlapping free oven slots before their cooling deadlines.
 */
function calculateMultiPickupSchedule(state, ingredientSummary, traysPerOvenLoad, roundMins) {
  const { totalBreads, filledBreads, creamBreads, mixerSplit, trayPlan, activePickups } = ingredientSummary;
  const { equipment, fermentation, steps } = state;

  const byDefId = new Map(steps.map((s) => [s.id, s]));
  const bakeDef = byDefId.get('baking');
  const coolDef = byDefId.get('cooling');
  const fillDef = byDefId.get('filling');
  const packDef = byDefId.get('packing');

  const earliestFinishMs = activePickups[0].finishMs;
  const targetFinishMs = activePickups[activePickups.length - 1].finishMs;
  const bufferMins = Math.max(0, Number(equipment.pickupBufferMinutes ?? 15) || 0);
  const pickupWindowMins = Math.max(0, Number(equipment.pickupWindowMinutes ?? 20) || 0);
  const defaultPickupTimePart = String(state.targetFinish || '17:00').split('T')[1] || '17:00';
  const defaultPickupObj =
    activePickups.find((p) => String(p.finishTime || '').endsWith(`T${defaultPickupTimePart}`)) || null;
  const hasPostDefaultPickup = Boolean(
    defaultPickupObj && activePickups.some((p) => p.finishMs > defaultPickupObj.finishMs)
  );
  const busyStartMs =
    hasPostDefaultPickup && pickupWindowMins > 0 ? defaultPickupObj.finishMs : null;
  const busyEndMs =
    busyStartMs !== null ? busyStartMs + pickupWindowMins * MS_PER_MIN : null;

  // 1. Pre-compute per-pickup step durations & desired bake deadlines
  const pickupPlans = activePickups.map((p, idx) => {
    const pTotal = p.waveTotalBreads ?? p.totalBreads;
    const pFilled = p.waveFilledBreads ?? p.filledBreads;
    const pCtx = {
      totalBreads: pTotal,
      filledBreads: pFilled,
      creamBreads: p.creamBreads,
      ovenRounds: Math.ceil(p.trayPlan.trayCount / traysPerOvenLoad),
      mixerBatches: 1,
      trayPlan: p.trayPlan,
      traysPerOvenLoad,
      fermentation,
      equipment,
    };

    const packTotal = packDef?.enabled ? computeStepDuration(packDef, pCtx).duration : 0;
    const fillCalc =
      fillDef?.enabled && pFilled > 0
        ? computeStepDuration(fillDef, pCtx)
        : { duration: 0, formulaNote: '' };
    const fillMins = fillCalc.duration;
    const coolMins =
      coolDef?.enabled && (pFilled > 0 || equipment.bakeOriginalLast === false)
        ? computeStepDuration(coolDef, pCtx).duration
        : 0;

    let packOrigMins = 0;
    let packFlavMins = 0;
    if (p.trayPlan.splitWaves) {
      const origRatio = p.trayPlan.originalWaveBreads / Math.max(1, pTotal);
      packOrigMins = packTotal > 0 ? Math.min(packTotal, Math.max(2, Math.round(packTotal * origRatio))) : 0;
      packFlavMins = Math.max(0, packTotal - packOrigMins);
    } else if (pFilled === 0) {
      packOrigMins = packTotal;
    } else {
      packFlavMins = packTotal;
    }

    const packOrigEndMs = p.finishMs - bufferMins * MS_PER_MIN;
    const packOrigStartMs = packOrigEndMs - packOrigMins * MS_PER_MIN;
    const packFlavEndMs = packOrigStartMs;
    const packFlavStartMs = packFlavEndMs - packFlavMins * MS_PER_MIN;
    const fillEndMs = packFlavStartMs;
    const fillStartMs = fillEndMs - fillMins * MS_PER_MIN;
    const flavBakeDeadlineMs = fillStartMs - coolMins * MS_PER_MIN;

    const origRounds =
      bakeDef?.enabled && p.trayPlan.originalTrays.length > 0
        ? Math.ceil(p.trayPlan.originalTrays.length / traysPerOvenLoad)
        : 0;
    const flavRounds =
      bakeDef?.enabled && p.trayPlan.flavoredTrays.length > 0
        ? Math.ceil(p.trayPlan.flavoredTrays.length / traysPerOvenLoad)
        : 0;

    return {
      pickup: p,
      index: idx,
      tag: `${p.name} (${formatClock(p.finishMs)})`,
      bufferMins,
      origBufferMins: bufferMins,
      trimmedBufferMins: 0,
      origCoolMins: coolMins,
      trimmedCoolMins: 0,
      packTotal,
      packOrigMins,
      packFlavMins,
      packOrigStartMs,
      packOrigEndMs,
      packFlavStartMs,
      packFlavEndMs,
      fillMins,
      fillFormula: fillCalc.formulaNote,
      fillStartMs,
      fillEndMs,
      coolMins,
      flavBakeDeadlineMs,
      origRounds,
      flavRounds,
      origSlot: null,
      flavSlot: null,
    };
  });

  // 1b. If the baker is busy during the default pickup window (e.g. 5:00–5:20 PM),
  // delay post-default pickup bakes to start at or after busyEndMs (5:20 PM) by trimming
  // pre-pickup buffer & cooling time when needed so the late pickup still finishes on time.
  if (busyStartMs !== null && busyEndMs !== null) {
    for (const pp of pickupPlans) {
      if (pp.pickup.finishMs <= busyStartMs) continue;
      if (pp.flavRounds === 0 && pp.origRounds === 0) continue;

      const flavDur = pp.flavRounds * roundMins;
      const origDur = pp.origRounds * roundMins;
      const availableMins = Math.floor((pp.pickup.finishMs - busyEndMs) / MS_PER_MIN);

      const computeNeededMins = (buf, cool) => {
        if (pp.flavRounds > 0 && pp.origRounds > 0) {
          return Math.max(flavDur + cool + pp.fillMins + pp.packFlavMins, flavDur + origDur) + pp.packOrigMins + buf;
        }
        if (pp.flavRounds > 0) {
          return flavDur + cool + pp.fillMins + pp.packFlavMins + buf;
        }
        return origDur + pp.packOrigMins + buf;
      };

      const nominalNeeded = computeNeededMins(pp.bufferMins, pp.coolMins);
      if (nominalNeeded <= availableMins) continue;

      let effBuf = pp.bufferMins;
      let effCool = pp.coolMins;
      let deficit = nominalNeeded - availableMins;

      // Stage 1: trim cooling first (1h cooling is a soft limit — baker can actively cool to compensate),
      // keeping the full pre-pickup buffer intact down to a 20m active-cooling floor.
      if (deficit > 0 && pp.flavRounds > 0 && effCool > 20) {
        const cut = Math.min(deficit, effCool - 20);
        effCool -= cut;
        deficit -= cut;
      }
      // Stage 2: trim pre-pickup buffer down to 0m only if cooling already hit 20m (or wave is Original-only)
      if (deficit > 0 && effBuf > 0) {
        const cut = Math.min(deficit, effBuf);
        effBuf -= cut;
        deficit -= cut;
      }
      // Stage 3: if still tight, allow active cooling down to a 10m floor
      if (deficit > 0 && pp.flavRounds > 0 && effCool > 10) {
        const cut = Math.min(deficit, effCool - 10);
        effCool -= cut;
        deficit -= cut;
      }

      if (computeNeededMins(effBuf, effCool) <= availableMins) {
        pp.trimmedBufferMins = pp.bufferMins - effBuf;
        pp.trimmedCoolMins = pp.coolMins - effCool;
        pp.bufferMins = effBuf;
        pp.coolMins = effCool;
        pp.packOrigEndMs = pp.pickup.finishMs - effBuf * MS_PER_MIN;
        pp.packOrigStartMs = pp.packOrigEndMs - pp.packOrigMins * MS_PER_MIN;
        pp.packFlavEndMs = pp.packOrigStartMs;
        pp.packFlavStartMs = pp.packFlavEndMs - pp.packFlavMins * MS_PER_MIN;
        pp.fillEndMs = pp.packFlavStartMs;
        pp.fillStartMs = pp.fillEndMs - pp.fillMins * MS_PER_MIN;
        pp.flavBakeDeadlineMs = pp.fillStartMs - effCool * MS_PER_MIN;
      }
    }
  }

  // 2. Allocate oven slots in 2 passes (Pass 1: fresh Original waves; Pass 2: Flavored waves)
  const occupiedOven = [];
  if (busyStartMs !== null && busyEndMs !== null) {
    occupiedOven.push({ startMs: busyStartMs, endMs: busyEndMs, isBusyBlock: true });
  }

  // Pass 1: Original waves (latest deadline first)
  const origRequests = pickupPlans
    .filter((pp) => pp.origRounds > 0)
    .sort((a, b) => b.packOrigStartMs - a.packOrigStartMs);
  for (const pp of origRequests) {
    const durMs = pp.origRounds * roundMins * MS_PER_MIN;
    const slot = findLatestFreeSlot(pp.packOrigStartMs, durMs, occupiedOven);
    pp.origSlot = slot;
    occupiedOven.push(slot);
  }

  // Pass 2: Flavored waves (latest deadline first)
  const flavRequests = pickupPlans
    .filter((pp) => pp.flavRounds > 0)
    .sort((a, b) => b.flavBakeDeadlineMs - a.flavBakeDeadlineMs);
  for (const pp of flavRequests) {
    const durMs = pp.flavRounds * roundMins * MS_PER_MIN;
    // Also ensure flavored wave for this pickup doesn't end after its own Original wave starts
    const deadline = pp.origSlot ? Math.min(pp.flavBakeDeadlineMs, pp.origSlot.startMs) : pp.flavBakeDeadlineMs;
    const slot = findLatestFreeSlot(deadline, durMs, occupiedOven);
    pp.flavSlot = slot;
    occupiedOven.push(slot);
  }

  // 3. Assign chronological Tray 1..N offsets across all oven waves & emit steps
  const ovenWaveOrder = [];
  for (const pp of pickupPlans) {
    if (pp.flavSlot) {
      ovenWaveOrder.push({
        key: `flav_${pp.pickup.id}`,
        startMs: pp.flavSlot.startMs,
        count: pp.pickup.trayPlan.flavoredTrays.length,
      });
    }
    if (pp.origSlot) {
      ovenWaveOrder.push({
        key: `orig_${pp.pickup.id}`,
        startMs: pp.origSlot.startMs,
        count: pp.pickup.trayPlan.originalTrays.length,
      });
    }
  }
  ovenWaveOrder.sort((a, b) => a.startMs - b.startMs);
  const offsetByWaveKey = new Map();
  let runningOffset = 0;
  for (const w of ovenWaveOrder) {
    offsetByWaveKey.set(w.key, runningOffset);
    runningOffset += w.count;
  }

  const scheduled = [];
  const roundsByStepId = {};
  const allBakeRounds = [];
  const flavoredBakeRounds = [];
  const originalBakeRounds = [];
  let totalOvenRounds = 0;
  let earliestBakeStartMs = Infinity;
  let earliestFillStartMs = Infinity;
  let firstOrigBakeStartMs = null;

  for (const pp of pickupPlans) {
    const p = pp.pickup;
    const pBadge = `${p.name} · ${formatClock(p.finishMs)}`;

    if (pp.flavSlot) {
      const sid = `baking_flav_${p.id}`;
      const dur = pp.flavRounds * roundMins;
      totalOvenRounds += pp.flavRounds;
      earliestBakeStartMs = Math.min(earliestBakeStartMs, pp.flavSlot.startMs);

      const rounds = buildRoundsForWave(
        p.trayPlan.flavoredTrays,
        pp.flavSlot.startMs,
        roundMins,
        traysPerOvenLoad,
        offsetByWaveKey.get(`flav_${p.id}`) || 0,
        'flavored'
      );
      roundsByStepId[sid] = rounds;
      allBakeRounds.push(...rounds);
      flavoredBakeRounds.push(...rounds);

      let flavBakeNote =
        p.trayPlan.plainOnFlavoredWave > 0
          ? `Includes ${p.trayPlan.plainOnFlavoredWave} Original sharing a tray with flavored breads (baked early so flavored cool).`
          : `Flavored wave for ${pBadge} (${p.boxLabel}).`;
      if (p.spillover?.role === 'receiver' && p.spillover.spilloverCount > 0) {
        const peerClock = formatClock(parseLocalDateTime(p.spillover.peerTimeKey).getTime());
        flavBakeNote = `Includes ${p.spillover.spilloverCount} spillover ${p.spillover.spilloverCount === 1 ? 'bread' : 'breads'} from ${peerClock} to keep trays full with zero extra buffer. ${flavBakeNote}`;
      } else if (p.spillover?.role === 'donor' && p.spillover.spilloverCount > 0) {
        flavBakeNote = `${p.trayPlan.flavoredWaveBreads} of ${p.targetBreads} late-pickup breads bake here after 5:00 PM (${p.spillover.spilloverCount} spilled into the 5:00 PM tray to avoid extra buffer).`;
      }

      scheduled.push({
        ...bakeDef,
        id: sid,
        sourceStepId: 'baking',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: p.trayPlan.splitWaves ? `Bake Flavored · ${p.name}` : `Bake Trays · ${p.name}`,
        track: 'oven',
        duration: dur,
        formulaNote: `${pp.flavRounds} ${pp.flavRounds === 1 ? 'round' : 'rounds'} × ${roundMins}m (${p.trayPlan.flavoredLayoutLabel} · ${p.trayPlan.flavoredWaveBreads} breads)`,
        notes: flavBakeNote,
        startMs: pp.flavSlot.startMs,
        endMs: pp.flavSlot.endMs,
        isParallel: false,
        overlapsWith: [],
      });

      if (pp.coolMins > 0) {
        const busyEndLabel = busyEndMs ? formatClock(busyEndMs) : '';
        const coolFormula =
          pp.trimmedCoolMins > 0
            ? `${pp.coolMins}m active cool (−${pp.trimmedCoolMins}m off ${pp.origCoolMins}m soft limit)`
            : `Fixed ${pp.coolMins}m`;
        const coolNote =
          pp.trimmedCoolMins > 0
            ? `Actively cool breads to compensate (1h is a soft limit; trimmed ${pp.trimmedCoolMins}m so baking waits until after the ${formatClock(busyStartMs)}–${busyEndLabel} pickup window).`
            : `Cool baked flavored trays for ${pBadge} before filling.`;
        scheduled.push({
          ...coolDef,
          id: `cooling_${p.id}`,
          sourceStepId: 'cooling',
          pickupId: p.id,
          pickupBadge: pBadge,
          name: `Cool Flavored · ${p.name}`,
          track: 'dough',
          duration: pp.coolMins,
          formulaNote: coolFormula,
          notes: coolNote,
          startMs: pp.flavSlot.endMs,
          endMs: pp.flavSlot.endMs + pp.coolMins * MS_PER_MIN,
          isParallel: false,
          overlapsWith: [],
        });
      }
    }

    if (pp.fillMins > 0) {
      earliestFillStartMs = Math.min(earliestFillStartMs, pp.fillStartMs);
      scheduled.push({
        ...fillDef,
        id: `filling_${p.id}`,
        sourceStepId: 'filling',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: `Pipe & Fill · ${p.name}`,
        track: 'filling',
        duration: pp.fillMins,
        formulaNote: pp.fillFormula,
        notes: `Fill ${p.waveFilledBreads ?? p.filledBreads} flavored breads for ${pBadge}.`,
        startMs: pp.fillStartMs,
        endMs: pp.fillEndMs,
        isParallel: false,
        overlapsWith: [],
      });
    }

    if (pp.packFlavMins > 0) {
      scheduled.push({
        ...packDef,
        id: `packing_flav_${p.id}`,
        sourceStepId: 'packing',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: p.trayPlan.splitWaves ? `Pack Flavored · ${p.name}` : `Pack Boxes · ${p.name}`,
        track: 'packing',
        duration: pp.packFlavMins,
        formulaNote: `${pp.packFlavMins}m (${p.boxLabel})`,
        notes: `Box breads for ${pBadge}.`,
        startMs: pp.packFlavStartMs,
        endMs: pp.packFlavEndMs,
        isParallel: false,
        overlapsWith: [],
      });
    }

    if (pp.origSlot) {
      const sid = `baking_orig_${p.id}`;
      const dur = pp.origRounds * roundMins;
      totalOvenRounds += pp.origRounds;
      earliestBakeStartMs = Math.min(earliestBakeStartMs, pp.origSlot.startMs);
      if (firstOrigBakeStartMs === null) firstOrigBakeStartMs = pp.origSlot.startMs;

      const rounds = buildRoundsForWave(
        p.trayPlan.originalTrays,
        pp.origSlot.startMs,
        roundMins,
        traysPerOvenLoad,
        offsetByWaveKey.get(`orig_${p.id}`) || 0,
        'original'
      );
      roundsByStepId[sid] = rounds;
      allBakeRounds.push(...rounds);
      originalBakeRounds.push(...rounds);

      scheduled.push({
        ...bakeDef,
        id: sid,
        sourceStepId: 'baking',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: `Bake Original (Fresh) · ${p.name}`,
        track: 'oven',
        duration: dur,
        formulaNote: `${pp.origRounds} ${pp.origRounds === 1 ? 'round' : 'rounds'} × ${roundMins}m (${p.trayPlan.originalLayoutLabel} · ${p.trayPlan.originalWaveBreads} breads)`,
        notes: `Fresh Original wave finishing right before ${pBadge} packing.`,
        startMs: pp.origSlot.startMs,
        endMs: pp.origSlot.endMs,
        isParallel: p.trayPlan.splitWaves,
        anchorLabel: `Fresh for ${formatClock(p.finishMs)}`,
        overlapsWith: [],
      });
    }

    if (pp.packOrigMins > 0) {
      scheduled.push({
        ...packDef,
        id: `packing_orig_${p.id}`,
        sourceStepId: 'packing',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: p.trayPlan.splitWaves ? `Pack Original (Fresh) · ${p.name}` : `Pack Boxes · ${p.name}`,
        track: 'packing',
        duration: pp.packOrigMins,
        formulaNote: `${pp.packOrigMins}m (${p.boxLabel})`,
        notes: `Final fresh packing for ${pBadge}.`,
        startMs: pp.packOrigStartMs,
        endMs: pp.packOrigEndMs,
        isParallel: false,
        overlapsWith: [],
      });
    }

    if (pp.bufferMins > 0) {
      const busyEndLabel = busyEndMs ? formatClock(busyEndMs) : '';
      const bufFormula =
        pp.trimmedBufferMins > 0
          ? `${pp.bufferMins}m buffer (−${pp.trimmedBufferMins}m trimmed after ${busyEndLabel} pickups)`
          : `${pp.bufferMins}m buffer before ${formatClock(p.finishMs)}`;
      const bufNote =
        pp.trimmedBufferMins > 0
          ? `Trimmed from ${pp.origBufferMins}m so baking waits until after the ${formatClock(busyStartMs)}–${busyEndLabel} pickup window.`
          : `Packing finishes ${pp.bufferMins}m early for ${pBadge}.`;
      scheduled.push({
        id: `pickup_buffer_${p.id}`,
        sourceStepId: 'pickup_buffer',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: `Ready / Pickup Buffer · ${p.name}`,
        track: 'packing',
        duration: pp.bufferMins,
        formulaNote: bufFormula,
        notes: bufNote,
        startMs: pp.packOrigEndMs,
        endMs: p.finishMs,
        isParallel: false,
        isBuffer: true,
        overlapsWith: [],
      });
    }

    if (busyStartMs !== null && p.finishMs === busyStartMs) {
      scheduled.push({
        id: `pickup_window_${p.id}`,
        sourceStepId: 'pickup_window',
        pickupId: p.id,
        pickupBadge: pBadge,
        name: `Pickup Window (Busy) · ${p.name}`,
        track: 'packing',
        duration: pickupWindowMins,
        formulaNote: `${pickupWindowMins}m busy doing pickups`,
        notes: `Busy handling ${formatClock(busyStartMs)} pickups — later pickup bakes wait until ${formatClock(busyEndMs)}.`,
        startMs: busyStartMs,
        endMs: busyEndMs,
        isParallel: false,
        isPickupWindow: true,
        overlapsWith: [],
      });
    }
  }

  if (!Number.isFinite(earliestBakeStartMs)) {
    earliestBakeStartMs = earliestFinishMs;
  }

  // 4. Shared pre-bake dough chain (scaled to ALL breads across all pickups)
  const totalCtx = {
    totalBreads,
    filledBreads,
    creamBreads,
    ovenRounds: totalOvenRounds,
    mixerBatches: mixerSplit.batchCount,
    trayPlan,
    traysPerOvenLoad,
    fermentation,
    equipment,
  };
  const scheduledPre = buildPreBakeDoughSteps(state, totalCtx, earliestBakeStartMs, true);
  scheduled.push(...scheduledPre);

  // 5. Shared parallel steps (Preheat before earliest bake; Whip Cream once before earliest fill)
  for (const step of steps) {
    if (!step.enabled || step.anchor === 'dough_chain') continue;
    if (step.requiresCream && creamBreads === 0) continue;
    if (step.requiresFilled && filledBreads === 0) continue;

    const { duration, formulaNote } = computeStepDuration(step, totalCtx);
    if (duration <= 0) continue;

    let endMs = earliestFinishMs;
    let anchorLabel = 'Parallel';
    let notes = step.notes;

    if (step.anchor === 'before_bake') {
      endMs = earliestBakeStartMs;
      anchorLabel = step.id === 'whip_cream' ? 'During Final Proof' : 'Before First Bake';
      if (step.id === 'whip_cream') {
        notes = 'Whip full cream base during final proof for all pickups, fold in flavorings, and chill until filling.';
      }
    } else if (step.anchor === 'before_fill') {
      endMs = Number.isFinite(earliestFillStartMs) ? earliestFillStartMs : earliestFinishMs;
      anchorLabel = 'Before First Filling';
      notes = 'Whip full cream base once for all pickups; chill remaining cream for later pickups.';
    }

    const startMs = endMs - duration * MS_PER_MIN;
    const overlapsWith = scheduled
      .filter((m) => m.startMs < endMs && m.endMs > startMs)
      .map((m) => m.name)
      .slice(0, 2);

    scheduled.push({
      ...step,
      sourceStepId: step.id,
      duration,
      formulaNote,
      notes,
      startMs,
      endMs,
      isParallel: true,
      anchorLabel,
      overlapsWith,
    });
  }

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

  return {
    empty: false,
    multiPickup: true,
    pickupCount: activePickups.length,
    splitWaves: activePickups.some((p) => p.trayPlan.splitWaves),
    earliestFinishMs,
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
    roundsByStepId,
    steps: allSteps,
    milestones: {
      startMixMs: mixStep?.startMs ?? scheduleStartMs,
      bakeStartMs: earliestBakeStartMs,
      bakeEndMs: occupiedOven
        .filter((s) => !s.isBusyBlock)
        .reduce((m, s) => Math.max(m, s.endMs), earliestBakeStartMs),
      originalBakeStartMs: firstOrigBakeStartMs,
      fillStartMs: Number.isFinite(earliestFillStartMs) ? earliestFillStartMs : null,
    },
  };
}
