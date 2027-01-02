// Reactive state store with hybrid disk persistence (/api/state + /api/days/YYYY-MM-DD)
// and automatic localStorage fallback (for GitHub Pages / static hosting).
// Supports per-day separate saves and historical day viewing with frozen recipe snapshots.

import {
  createBox,
  createDayRecord,
  createDefaultState,
  createRecipeSnapshot,
  getDateKeyFromDateTimeLocal,
  packCountsIntoBoxes,
  SCHEMA_VERSION,
} from '../data/defaults.js';

const STORAGE_KEY = 'twenty2_bread_planner_v1';
const DAYS_STORAGE_KEY = 'twenty2_bread_days_v1';

function migrateState(parsed) {
  const fallback = createDefaultState();
  if (!parsed || typeof parsed !== 'object') return fallback;

  const prevVersion = Number(parsed.schemaVersion) || 1;

  const mergedEquipment = { ...fallback.equipment, ...(parsed.equipment || {}) };
  if (!Array.isArray(mergedEquipment.traySizes) || mergedEquipment.traySizes.length === 0) {
    mergedEquipment.traySizes = [...fallback.equipment.traySizes];
  }
  if (typeof mergedEquipment.bakeOriginalLast !== 'boolean') {
    mergedEquipment.bakeOriginalLast = true;
  }
  if (typeof mergedEquipment.delayOriginalAt5pmOnly !== 'boolean') {
    mergedEquipment.delayOriginalAt5pmOnly = true;
  }
  if (typeof mergedEquipment.poolLatePickupsAfter5pm !== 'boolean') {
    mergedEquipment.poolLatePickupsAfter5pm = true;
  }
  if (!Number.isFinite(Number(mergedEquipment.pickupBufferMinutes))) {
    mergedEquipment.pickupBufferMinutes = 15;
  }
  if (!Number.isFinite(Number(mergedEquipment.pickupWindowMinutes))) {
    mergedEquipment.pickupWindowMinutes = 20;
  }
  const mergedFermentation = { ...fallback.fermentation, ...(parsed.fermentation || {}) };
  if (typeof mergedFermentation.sealedProofBox !== 'boolean') {
    mergedFermentation.sealedProofBox = true;
  }
  // Keep mode button consistent with yeastPercent (same_day is strictly 100% yeast)
  if (mergedFermentation.mode === 'same_day' && Number(mergedFermentation.yeastPercent) !== 100) {
    mergedFermentation.mode = 'custom';
  }
  if (prevVersion < 13) {
    if (Number(mergedEquipment.referenceHumidityPct) === 60) {
      mergedEquipment.referenceHumidityPct = 73;
    }
    if (Number(mergedFermentation.ambientHumidityPct) === 60) {
      mergedFermentation.ambientHumidityPct = 73;
    }
  }
  delete mergedEquipment.traySize;

  let targetFinish = parsed.targetFinish || fallback.targetFinish;
  if (prevVersion < 2 && typeof targetFinish === 'string' && targetFinish.endsWith('T11:00')) {
    targetFinish = targetFinish.replace(/T11:00$/, 'T17:00');
  }

  const mergedSteps =
    Array.isArray(parsed.steps) && parsed.steps.length > 0 ? structuredClone(parsed.steps) : fallback.steps;
  if (prevVersion < 3) {
    const cool = mergedSteps.find((s) => s.id === 'cooling');
    if (cool && cool.baseMinutes === 20) {
      cool.baseMinutes = 60;
    }
  }
  if (prevVersion < 7) {
    const whip = mergedSteps.find((s) => s.id === 'whip_cream');
    if (whip && whip.anchor === 'before_fill') {
      whip.anchor = 'before_bake';
      whip.notes =
        'Whip full heavy cream + condensed milk base during final proof, fold in flavorings, and chill until filling.';
    }
  }
  if (prevVersion < 15) {
    const fp = mergedSteps.find((s) => s.id === 'final_proof');
    if (fp && /100% yeast|overnight chill/i.test(fp.notes || '')) {
      fp.notes = 'Scales automatically with room temp, proofing box / humidity, and yeast %.';
    }
  }

  const mergedFlavors =
    Array.isArray(parsed.flavors) && parsed.flavors.length > 0 ? parsed.flavors : fallback.flavors;

  // v5 migration: convert legacy batchCounts into individual boxes (preserving custom flavors & counts!)
  let mergedBoxes;
  if (Array.isArray(parsed.boxes)) {
    mergedBoxes = parsed.boxes.map((b, idx) =>
      createBox({
        id: b.id || `box_${idx + 1}`,
        name: b.name || `Box ${idx + 1}`,
        orderNumber: b.orderNumber || '',
        notes: b.notes || '',
        size: Number(b.size) === 4 ? 4 : 6,
        pickupTime: b.pickupTime || targetFinish,
        items: b.items || {},
      })
    );
  } else if (parsed.batchCounts && typeof parsed.batchCounts === 'object') {
    mergedBoxes = packCountsIntoBoxes(parsed.batchCounts, mergedFlavors, targetFinish);
  } else {
    mergedBoxes = fallback.boxes;
  }

  // v6 migration: bakeDate + enabledFlavorIds (include any flavors used in boxes or custom-added!)
  const bakeDate =
    typeof parsed.bakeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.bakeDate)
      ? parsed.bakeDate
      : getDateKeyFromDateTimeLocal(targetFinish);

  let enabledFlavorIds;
  if (Array.isArray(parsed.enabledFlavorIds)) {
    const validSet = new Set(mergedFlavors.map((f) => f.id));
    enabledFlavorIds = parsed.enabledFlavorIds.filter((id) => validSet.has(id));
  } else {
    // Default enabled menu: all configured (non-placeholder) flavors + any flavor currently used in boxes
    const usedIds = new Set();
    for (const b of mergedBoxes) {
      for (const [fid, qty] of Object.entries(b.items || {})) {
        if ((Number(qty) || 0) > 0) usedIds.add(fid);
      }
    }
    enabledFlavorIds = mergedFlavors
      .filter((f) => {
        if (usedIds.has(f.id) || !f.needsFilling) return true;
        const nonOpt = (f.ingredients || []).filter((i) => !i.optional);
        return nonOpt.some((i) => (Number(i.gramsPerBread) || 0) > 0);
      })
      .map((f) => f.id);
  }

  const mergedCustomTrayPlan =
    Array.isArray(parsed.customTrayPlan) && parsed.customTrayPlan.length > 0
      ? parsed.customTrayPlan
          .map((t, idx) => ({
            id: typeof t?.id === 'string' && t.id ? t.id : `ct_${idx + 1}`,
            size: Math.max(1, Math.min(36, Math.floor(Number(t?.size) || 9))),
            wave: t?.wave === 'original' ? 'original' : 'flavored',
            pickupTime:
              typeof t?.pickupTime === 'string' && t.pickupTime.includes('T')
                ? t.pickupTime
                : targetFinish,
          }))
      : null;

  return {
    ...fallback,
    ...parsed,
    schemaVersion: SCHEMA_VERSION,
    bakeDate,
    dayLabel: typeof parsed.dayLabel === 'string' ? parsed.dayLabel : '',
    dayLocked: Boolean(parsed.dayLocked),
    targetFinish,
    enabledFlavorIds,
    boxes: mergedBoxes,
    customTrayPlan: mergedCustomTrayPlan,
    dayNotes: typeof parsed.dayNotes === 'string' ? parsed.dayNotes : '',
    ongoingNotes: typeof parsed.ongoingNotes === 'string' ? parsed.ongoingNotes : '',
    doughRecipe: {
      ...fallback.doughRecipe,
      ...(parsed.doughRecipe || {}),
      ingredients: Array.isArray(parsed.doughRecipe?.ingredients)
        ? parsed.doughRecipe.ingredients
        : fallback.doughRecipe.ingredients,
    },
    flavors: mergedFlavors,
    equipment: mergedEquipment,
    fermentation: mergedFermentation,
    steps: mergedSteps,
    ui: { ...fallback.ui, ...(parsed.ui || {}) },
  };
}

function loadLocalStorageState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    return migrateState(JSON.parse(raw));
  } catch {
    return createDefaultState();
  }
}

function loadLocalDaysMap() {
  try {
    const raw = localStorage.getItem(DAYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveLocalDaysMap(map) {
  try {
    localStorage.setItem(DAYS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function summarizeDayRecord(day) {
  return {
    date: day.date,
    label: day.label || '',
    savedAt: day.savedAt || new Date().toISOString(),
    boxCount: Array.isArray(day.boxes) ? day.boxes.length : 0,
    totalBreads:
      typeof day.summaryTotalBreads === 'number'
        ? day.summaryTotalBreads
        : (day.boxes || []).reduce(
            (sum, b) =>
              sum + Object.values(b.items || {}).reduce((s, q) => s + Math.max(0, Number(q) || 0), 0),
            0
          ),
    locked: Boolean(day.locked),
  };
}

function buildDayListFromMap(map) {
  return Object.values(map)
    .filter((d) => d && d.date)
    .map(summarizeDayRecord)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function createStore() {
  let state = loadLocalStorageState();
  let localDaysMap = loadLocalDaysMap();
  let daysList = buildDayListFromMap(localDaysMap);
  let viewingDay = null; // null = active day; otherwise full historical DayRecord

  const listeners = new Set();
  const statusListeners = new Set();

  let storageStatus = {
    mode: 'local', // 'local' | 'disk'
    saving: false,
    error: null,
    updatedAt: null,
    lanUrls: [],
  };

  let saveTimer = null;
  let pendingWrite = false;
  let inflightWrite = false;
  let shouldAlsoSaveActiveDay = false;

  function notify() {
    for (const fn of listeners) fn(state);
  }

  function notifyStatus() {
    for (const fn of statusListeners) fn({ ...storageStatus });
  }

  function setStatus(patch) {
    storageStatus = { ...storageStatus, ...patch };
    notifyStatus();
  }

  function persistLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function buildActiveDayRecord(forceLock = null) {
    const existing = localDaysMap[state.bakeDate];
    const locked = forceLock !== null ? Boolean(forceLock) : Boolean(state.dayLocked);
    // Keep existing recipeSnapshot if the day is locked; otherwise capture live master recipes
    const snapshot =
      locked && existing?.recipeSnapshot ? existing.recipeSnapshot : createRecipeSnapshot(state);

    return createDayRecord({
      date: state.bakeDate,
      label: state.dayLabel,
      targetFinish: state.targetFinish,
      fermentation: state.fermentation,
      enabledFlavorIds: state.enabledFlavorIds,
      boxes: state.boxes,
      customTrayPlan: state.customTrayPlan,
      dayNotes: state.dayNotes,
      checkedIngredients: state.ui.checkedIngredients,
      checkedSteps: state.ui.checkedSteps,
      locked,
      recipeSnapshot: snapshot,
    });
  }

  function upsertDayInLocalCache(dayRecord) {
    localDaysMap[dayRecord.date] = dayRecord;
    saveLocalDaysMap(localDaysMap);
    // Merge into daysList
    const idx = daysList.findIndex((d) => d.date === dayRecord.date);
    const summary = summarizeDayRecord(dayRecord);
    if (idx >= 0) daysList[idx] = summary;
    else daysList.push(summary);
    daysList.sort((a, b) => b.date.localeCompare(a.date));
  }

  async function saveDayToDisk(dayRecord) {
    upsertDayInLocalCache(dayRecord);
    if (storageStatus.mode !== 'disk') return;
    const res = await fetch(`./api/days/${encodeURIComponent(dayRecord.date)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dayRecord, null, 2),
    });
    if (!res.ok) throw new Error(`Day save HTTP ${res.status}`);
  }

  async function refreshDaysListFromDisk() {
    if (storageStatus.mode !== 'disk') return;
    try {
      const res = await fetch('./api/days', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.days)) {
        daysList = data.days.sort((a, b) => b.date.localeCompare(a.date));
        notify();
      }
    } catch {
      // Ignore transient network errors
    }
  }

  async function flushDiskSave() {
    if (storageStatus.mode !== 'disk') return;
    if (inflightWrite) {
      pendingWrite = true;
      return;
    }
    inflightWrite = true;
    const saveDayToo = shouldAlsoSaveActiveDay;
    shouldAlsoSaveActiveDay = false;
    setStatus({ saving: true, error: null });
    try {
      const res = await fetch('./api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state, null, 2),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (saveDayToo && !state.dayLocked) {
        const dayRec = buildActiveDayRecord(false);
        await saveDayToDisk(dayRec);
      }

      setStatus({ saving: false, error: null, updatedAt: data.updatedAt || new Date().toISOString() });
    } catch {
      setStatus({ saving: false, error: 'Disk save failed — saved in browser' });
    } finally {
      inflightWrite = false;
      if (pendingWrite) {
        pendingWrite = false;
        flushDiskSave();
      }
    }
  }

  function scheduleDiskSave(includeActiveDay = true) {
    if (includeActiveDay && !state.dayLocked) {
      upsertDayInLocalCache(buildActiveDayRecord(false));
      shouldAlsoSaveActiveDay = true;
    }
    if (storageStatus.mode !== 'disk') return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      flushDiskSave();
    }, 150);
  }

  async function initDiskSync() {
    try {
      const [healthRes, stateRes] = await Promise.all([
        fetch('./api/health', { cache: 'no-store' }),
        fetch('./api/state', { cache: 'no-store' }),
      ]);
      if (!healthRes.ok || !stateRes.ok) return;

      const health = await healthRes.json();
      if (health?.storage !== 'disk') return;

      const payload = await stateRes.json();
      setStatus({
        mode: 'disk',
        saving: false,
        error: null,
        lanUrls: Array.isArray(health.lanUrls) ? health.lanUrls : [],
      });

      if (payload?.exists && payload.state) {
        state = migrateState(payload.state);
        persistLocal();
        setStatus({ updatedAt: payload.updatedAt || null });
        notify();
      } else {
        shouldAlsoSaveActiveDay = true;
        await flushDiskSave();
      }

      // Ensure active bake day exists in data/days/ and load full history list
      await refreshDaysListFromDisk();
      if (!daysList.some((d) => d.date === state.bakeDate)) {
        await saveDayToDisk(buildActiveDayRecord(state.dayLocked));
        await refreshDaysListFromDisk();
      }
    } catch {
      // Static hosting (GitHub Pages): ensure current day is indexed in localStorage
      if (!localDaysMap[state.bakeDate]) {
        upsertDayInLocalCache(buildActiveDayRecord(state.dayLocked));
        notify();
      }
    }
  }

  async function pullFromDisk() {
    if (storageStatus.mode !== 'disk' || inflightWrite || pendingWrite) return;
    try {
      const res = await fetch('./api/state', { cache: 'no-store' });
      if (!res.ok) return;
      const payload = await res.json();
      if (payload?.exists && payload.state && payload.updatedAt !== storageStatus.updatedAt) {
        const currentTab = state.ui?.activeTab || 'planner';
        const collapseFlags = [
          'boxesCollapsed',
          'notesCollapsed',
          'controlsCollapsed',
          'menuCollapsed',
          'scheduleCollapsed',
          'ingredientsCollapsed',
        ].map((k) => [k, state.ui?.[k]]);
        state = migrateState(payload.state);
        state.ui.activeTab = currentTab;
        for (const [k, v] of collapseFlags) {
          if (typeof v === 'boolean') state.ui[k] = v;
        }
        persistLocal();
        setStatus({ updatedAt: payload.updatedAt, error: null });
        notify();
      }
      await refreshDaysListFromDisk();
    } catch {
      // Ignore transient hiccups
    }
  }

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    // Ensure active day exists in local history immediately
    if (!localDaysMap[state.bakeDate]) {
      upsertDayInLocalCache(buildActiveDayRecord(state.dayLocked));
    }
    initDiskSync();
    window.addEventListener('focus', () => pullFromDisk());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') pullFromDisk();
    });
  }

  return {
    getState() {
      return state;
    },
    getDaysList() {
      return [...daysList];
    },
    getViewingDay() {
      return viewingDay ? structuredClone(viewingDay) : null;
    },
    /**
     * Returns the state object to feed into calculateIngredients / calculateSchedule:
     * when viewing a historical day, overlays that day's boxes, flavor menu, fermentation,
     * and frozen recipeSnapshot onto the view state!
     */
    getEffectiveViewState() {
      if (!viewingDay) return state;
      const snap = viewingDay.recipeSnapshot || {};
      return {
        ...state,
        bakeDate: viewingDay.date,
        dayLabel: viewingDay.label || '',
        dayLocked: true,
        targetFinish: viewingDay.targetFinish || `${viewingDay.date}T17:00`,
        fermentation: snap ? viewingDay.fermentation || state.fermentation : state.fermentation,
        enabledFlavorIds: Array.isArray(viewingDay.enabledFlavorIds)
          ? viewingDay.enabledFlavorIds
          : state.enabledFlavorIds,
        boxes: Array.isArray(viewingDay.boxes) ? viewingDay.boxes : [],
        customTrayPlan:
          Array.isArray(viewingDay.customTrayPlan) && viewingDay.customTrayPlan.length > 0
            ? viewingDay.customTrayPlan
            : null,
        dayNotes: typeof viewingDay.dayNotes === 'string' ? viewingDay.dayNotes : '',
        ongoingNotes: typeof state.ongoingNotes === 'string' ? state.ongoingNotes : '',
        doughRecipe: snap.doughRecipe || state.doughRecipe,
        flavors: Array.isArray(snap.flavors) && snap.flavors.length > 0 ? snap.flavors : state.flavors,
        equipment: snap.equipment || state.equipment,
        steps: Array.isArray(snap.steps) && snap.steps.length > 0 ? snap.steps : state.steps,
        ui: {
          ...state.ui,
          checkedIngredients: viewingDay.checkedIngredients || {},
          checkedSteps: viewingDay.checkedSteps || {},
        },
      };
    },
    getStorageStatus() {
      return { ...storageStatus };
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    subscribeStatus(fn) {
      statusListeners.add(fn);
      fn({ ...storageStatus });
      return () => statusListeners.delete(fn);
    },
    update(mutator, { affectsDay = true } = {}) {
      const next = structuredClone(state);
      mutator(next);
      state = next;
      persistLocal();
      notify();
      scheduleDiskSave(affectsDay);
    },
    updateSilent(mutator, { affectsDay = true } = {}) {
      const next = structuredClone(state);
      mutator(next);
      state = next;
      persistLocal();
      scheduleDiskSave(affectsDay);
    },
    async saveDaySnapshot({ lock = false } = {}) {
      const next = structuredClone(state);
      next.dayLocked = Boolean(lock);
      state = next;
      persistLocal();
      const rec = buildActiveDayRecord(lock);
      await saveDayToDisk(rec);
      if (storageStatus.mode === 'disk') {
        await flushDiskSave();
        await refreshDaysListFromDisk();
      }
      notify();
      return rec;
    },
    async openDay(dateKey) {
      if (!dateKey || dateKey === state.bakeDate) {
        viewingDay = null;
        notify();
        return;
      }
      let record = null;
      if (storageStatus.mode === 'disk') {
        try {
          const res = await fetch(`./api/days/${encodeURIComponent(dateKey)}`, { cache: 'no-store' });
          if (res.ok) {
            const payload = await res.json();
            if (payload?.exists && payload.day) {
              record = payload.day;
              upsertDayInLocalCache(record);
            }
          }
        } catch {
          // Fall back to local cache
        }
      }
      if (!record && localDaysMap[dateKey]) {
        record = structuredClone(localDaysMap[dateKey]);
      }
      if (!record) throw new Error(`Could not load bake day ${dateKey}.`);
      viewingDay = record;
      state.ui.showRecipeRef = false;
      notify();
    },
    returnToActiveDay() {
      viewingDay = null;
      notify();
    },
    async startNewDay(newDate, { label = '', cloneFrom = null } = {}) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
        throw new Error('Please choose a valid YYYY-MM-DD date.');
      }
      // 1. Archive/save current active day first with its current recipeSnapshot
      const prevRec = buildActiveDayRecord(state.dayLocked);
      await saveDayToDisk(prevRec);

      // 2. Check if target date already exists in saved days (unless explicitly cloning)
      const defaultFinish = `${newDate}T17:00`;
      const next = structuredClone(state);
      next.bakeDate = newDate;
      next.dayLabel = label;
      next.dayLocked = false;
      next.targetFinish = defaultFinish;
      next.dayNotes = '';
      next.ui.checkedIngredients = {};
      next.ui.checkedSteps = {};

      if (cloneFrom) {
        // Clone boxes & menu from a historical day onto newDate using CURRENT master recipes!
        const masterFlavorIds = new Set(next.flavors.map((f) => f.id));
        next.enabledFlavorIds = (cloneFrom.enabledFlavorIds || []).filter((id) => masterFlavorIds.has(id));
        if (next.enabledFlavorIds.length === 0) {
          next.enabledFlavorIds = next.flavors.map((f) => f.id);
        }
        next.boxes = (cloneFrom.boxes || []).map((b, idx) => {
          const [, timePart = '17:00'] = (b.pickupTime || '').split('T');
          return createBox({
            id: `box_${Date.now()}_${idx}`,
            name: b.name || `Box ${idx + 1}`,
            size: b.size,
            pickupTime: `${newDate}T${timePart}`,
            items: { ...(b.items || {}) },
          });
        });
        next.customTrayPlan =
          Array.isArray(cloneFrom.customTrayPlan) && cloneFrom.customTrayPlan.length > 0
            ? cloneFrom.customTrayPlan.map((t, idx) => {
                const [, timePart = '17:00'] = (t.pickupTime || '').split('T');
                return {
                  id: `ct_${Date.now()}_${idx}`,
                  size: Math.max(1, Math.min(36, Math.floor(Number(t.size) || 9))),
                  wave: t.wave === 'original' ? 'original' : 'flavored',
                  pickupTime: `${newDate}T${timePart}`,
                };
              })
            : null;
      } else {
        // Start fresh empty day keeping the day's flavor menu
        next.boxes = [];
        next.customTrayPlan = null;
      }

      viewingDay = null;
      state = next;
      persistLocal();
      const newRec = buildActiveDayRecord(false);
      await saveDayToDisk(newRec);
      if (storageStatus.mode === 'disk') {
        await flushDiskSave();
        await refreshDaysListFromDisk();
      }
      notify();
    },
    async activateHistoricalDayForEditing() {
      if (!viewingDay) return;
      // Archive current active day first
      await saveDayToDisk(buildActiveDayRecord(state.dayLocked));

      const target = structuredClone(viewingDay);
      const next = structuredClone(state);
      next.bakeDate = target.date;
      next.dayLabel = target.label || '';
      next.dayLocked = false;
      next.targetFinish = target.targetFinish || `${target.date}T17:00`;
      next.fermentation = target.fermentation || next.fermentation;
      next.enabledFlavorIds = Array.isArray(target.enabledFlavorIds)
        ? target.enabledFlavorIds
        : next.enabledFlavorIds;
      next.boxes = Array.isArray(target.boxes) ? target.boxes : [];
      next.customTrayPlan =
        Array.isArray(target.customTrayPlan) && target.customTrayPlan.length > 0
          ? structuredClone(target.customTrayPlan)
          : null;
      next.dayNotes = typeof target.dayNotes === 'string' ? target.dayNotes : '';
      next.ui.checkedIngredients = target.checkedIngredients || {};
      next.ui.checkedSteps = target.checkedSteps || {};

      viewingDay = null;
      state = next;
      persistLocal();
      await saveDayToDisk(buildActiveDayRecord(false));
      if (storageStatus.mode === 'disk') {
        await flushDiskSave();
        await refreshDaysListFromDisk();
      }
      notify();
    },
    async changeActiveDayDate(newDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate || '')) {
        throw new Error('Please choose a valid YYYY-MM-DD date.');
      }
      const oldDate = state.bakeDate;
      if (newDate === oldDate) return;
      if (daysList.some((d) => d.date === newDate)) {
        throw new Error(`A bake day for ${newDate} already exists — pick it from the dropdown or delete it first.`);
      }

      const replaceDatePrefix = (dtStr) => {
        if (typeof dtStr !== 'string' || !dtStr.includes('T')) return `${newDate}T17:00`;
        const [dPart, tPart = '17:00'] = dtStr.split('T');
        return dPart === oldDate ? `${newDate}T${tPart}` : dtStr;
      };

      const next = structuredClone(state);
      next.bakeDate = newDate;
      const [, tfTime = '17:00'] = String(next.targetFinish || `${oldDate}T17:00`).split('T');
      next.targetFinish = `${newDate}T${tfTime}`;
      next.boxes = (next.boxes || []).map((b) => ({
        ...b,
        pickupTime: replaceDatePrefix(b.pickupTime || next.targetFinish),
      }));
      if (Array.isArray(next.customTrayPlan) && next.customTrayPlan.length > 0) {
        next.customTrayPlan = next.customTrayPlan.map((t) => ({
          ...t,
          pickupTime: replaceDatePrefix(t.pickupTime || next.targetFinish),
        }));
      }

      state = next;
      persistLocal();

      // Write new day record and clean up old date record
      const newRec = buildActiveDayRecord(state.dayLocked);
      await saveDayToDisk(newRec);

      delete localDaysMap[oldDate];
      saveLocalDaysMap(localDaysMap);
      daysList = daysList.filter((d) => d.date !== oldDate);

      if (storageStatus.mode === 'disk') {
        await fetch(`./api/days/${encodeURIComponent(oldDate)}`, { method: 'DELETE' });
        await flushDiskSave();
        await refreshDaysListFromDisk();
      }
      notify();
      return newRec;
    },
    async deleteSavedDay(dateKey) {
      if (dateKey === state.bakeDate && !viewingDay) {
        throw new Error('Switch to another day before deleting the active day.');
      }
      delete localDaysMap[dateKey];
      saveLocalDaysMap(localDaysMap);
      daysList = daysList.filter((d) => d.date !== dateKey);
      if (viewingDay && viewingDay.date === dateKey) {
        viewingDay = null;
      }
      if (storageStatus.mode === 'disk') {
        await fetch(`./api/days/${encodeURIComponent(dateKey)}`, { method: 'DELETE' });
        await refreshDaysListFromDisk();
      }
      notify();
    },
    resetAll() {
      viewingDay = null;
      state = createDefaultState();
      persistLocal();
      notify();
      scheduleDiskSave(true);
    },
    exportJSON() {
      return JSON.stringify(
        {
          ...state,
          savedDays: localDaysMap,
        },
        null,
        2
      );
    },
    importJSON(jsonText) {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || !parsed.doughRecipe || !Array.isArray(parsed.flavors)) {
        throw new Error('Invalid twenty2 Bake Planner configuration file.');
      }
      if (parsed.savedDays && typeof parsed.savedDays === 'object') {
        localDaysMap = { ...localDaysMap, ...parsed.savedDays };
        saveLocalDaysMap(localDaysMap);
        daysList = buildDayListFromMap(localDaysMap);
      }
      viewingDay = null;
      state = migrateState(parsed);
      persistLocal();
      notify();
      scheduleDiskSave(true);
    },
    pullFromDisk,
  };
}
