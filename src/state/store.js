// Reactive state store with hybrid disk persistence (/api/state when hosted by server.ps1)
// and automatic localStorage fallback (e.g. when hosted statically on GitHub Pages).

import { createBox, createDefaultState, packCountsIntoBoxes, SCHEMA_VERSION } from '../data/defaults.js';

const STORAGE_KEY = 'twenty2_bread_planner_v1';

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

  const mergedFlavors =
    Array.isArray(parsed.flavors) && parsed.flavors.length > 0 ? parsed.flavors : fallback.flavors;

  // v5 migration: convert legacy batchCounts into individual boxes (preserving custom flavors & counts!)
  let mergedBoxes;
  if (Array.isArray(parsed.boxes)) {
    mergedBoxes = parsed.boxes.map((b, idx) =>
      createBox({
        id: b.id || `box_${idx + 1}`,
        name: b.name || `Box ${idx + 1}`,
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

  return {
    ...fallback,
    ...parsed,
    schemaVersion: SCHEMA_VERSION,
    targetFinish,
    boxes: mergedBoxes,
    doughRecipe: {
      ...fallback.doughRecipe,
      ...(parsed.doughRecipe || {}),
      ingredients: Array.isArray(parsed.doughRecipe?.ingredients)
        ? parsed.doughRecipe.ingredients
        : fallback.doughRecipe.ingredients,
    },
    flavors: mergedFlavors,
    equipment: mergedEquipment,
    fermentation: { ...fallback.fermentation, ...(parsed.fermentation || {}) },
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

export function createStore() {
  let state = loadLocalStorageState();
  const listeners = new Set();
  const statusListeners = new Set();

  let storageStatus = {
    mode: 'local',       // 'local' | 'disk'
    saving: false,
    error: null,
    updatedAt: null,
    lanUrls: [],
  };

  let saveTimer = null;
  let pendingWrite = false;
  let inflightWrite = false;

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
      // Ignore storage quota errors in private browsing
    }
  }

  async function flushDiskSave() {
    if (storageStatus.mode !== 'disk') return;
    if (inflightWrite) {
      pendingWrite = true;
      return;
    }
    inflightWrite = true;
    setStatus({ saving: true, error: null });
    try {
      const res = await fetch('./api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state, null, 2),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setStatus({ saving: false, error: null, updatedAt: data.updatedAt || new Date().toISOString() });
    } catch (err) {
      setStatus({ saving: false, error: 'Disk save failed — saved in browser' });
    } finally {
      inflightWrite = false;
      if (pendingWrite) {
        pendingWrite = false;
        flushDiskSave();
      }
    }
  }

  function scheduleDiskSave() {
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
        // Disk is source of truth across all devices on the Wi-Fi network
        state = migrateState(payload.state);
        persistLocal();
        setStatus({ updatedAt: payload.updatedAt || null });
        notify();
      } else {
        // First time running with disk persistence: seed data/state.json from current browser state
        // so any custom flavors already added in this browser are preserved directly on disk!
        await flushDiskSave();
      }
    } catch {
      // No local disk server (e.g. GitHub Pages): stay seamlessly in localStorage mode
    }
  }

  async function pullFromDisk() {
    if (storageStatus.mode !== 'disk' || inflightWrite || pendingWrite) return;
    try {
      const res = await fetch('./api/state', { cache: 'no-store' });
      if (!res.ok) return;
      const payload = await res.json();
      if (payload?.exists && payload.state && payload.updatedAt !== storageStatus.updatedAt) {
        // Preserve which tab this device is currently viewing
        const currentTab = state.ui?.activeTab || 'planner';
        state = migrateState(payload.state);
        state.ui.activeTab = currentTab;
        persistLocal();
        setStatus({ updatedAt: payload.updatedAt, error: null });
        notify();
      }
    } catch {
      // Ignore transient network hiccups
    }
  }

  // Probe local disk server automatically on startup & refresh when returning to the tab
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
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
    update(mutator) {
      const next = structuredClone(state);
      mutator(next);
      state = next;
      persistLocal();
      notify();
      scheduleDiskSave();
    },
    resetAll() {
      state = createDefaultState();
      persistLocal();
      notify();
      scheduleDiskSave();
    },
    exportJSON() {
      return JSON.stringify(state, null, 2);
    },
    importJSON(jsonText) {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || !parsed.doughRecipe || !Array.isArray(parsed.flavors)) {
        throw new Error('Invalid twenty2 Bake Planner configuration file.');
      }
      state = migrateState(parsed);
      persistLocal();
      notify();
      scheduleDiskSave();
    },
    pullFromDisk,
  };
}
