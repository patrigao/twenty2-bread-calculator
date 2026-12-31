// Reactive state store with localStorage persistence and safe schema migration.

import { createDefaultState, SCHEMA_VERSION } from '../data/defaults.js';

const STORAGE_KEY = 'twenty2_bread_planner_v1';

function loadInitialState() {
  const fallback = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    const prevVersion = Number(parsed.schemaVersion) || 1;
    const isOldSchema = prevVersion < SCHEMA_VERSION;

    // Shallow-safe merge so any newly added keys still get defaults while preserving user edits
    const mergedEquipment = { ...fallback.equipment, ...(parsed.equipment || {}) };
    if (!Array.isArray(mergedEquipment.traySizes) || mergedEquipment.traySizes.length === 0) {
      mergedEquipment.traySizes = [...fallback.equipment.traySizes];
    }
    if (typeof mergedEquipment.bakeOriginalLast !== 'boolean') {
      mergedEquipment.bakeOriginalLast = true;
    }
    delete mergedEquipment.traySize;

    // Migrate old default finish (11:00 -> 17:00) from v1
    let targetFinish = parsed.targetFinish || fallback.targetFinish;
    if (prevVersion < 2 && typeof targetFinish === 'string' && targetFinish.endsWith('T11:00')) {
      targetFinish = targetFinish.replace(/T11:00$/, 'T17:00');
    }

    // Migrate old default cooling duration (20m -> 60m) from v1/v2
    const mergedSteps =
      Array.isArray(parsed.steps) && parsed.steps.length > 0 ? structuredClone(parsed.steps) : fallback.steps;
    if (prevVersion < 3) {
      const cool = mergedSteps.find((s) => s.id === 'cooling');
      if (cool && cool.baseMinutes === 20) {
        cool.baseMinutes = 60;
      }
    }

    return {
      ...fallback,
      ...parsed,
      schemaVersion: SCHEMA_VERSION,
      targetFinish,
      batchCounts: { ...fallback.batchCounts, ...(parsed.batchCounts || {}) },
      doughRecipe: {
        ...fallback.doughRecipe,
        ...(parsed.doughRecipe || {}),
        ingredients: Array.isArray(parsed.doughRecipe?.ingredients)
          ? parsed.doughRecipe.ingredients
          : fallback.doughRecipe.ingredients,
      },
      flavors: Array.isArray(parsed.flavors) && parsed.flavors.length > 0 ? parsed.flavors : fallback.flavors,
      equipment: mergedEquipment,
      fermentation: { ...fallback.fermentation, ...(parsed.fermentation || {}) },
      steps: mergedSteps,
      ui: { ...fallback.ui, ...(parsed.ui || {}) },
    };
  } catch {
    return fallback;
  }
}

export function createStore() {
  let state = loadInitialState();
  const listeners = new Set();

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  function notify() {
    for (const fn of listeners) fn(state);
  }

  return {
    getState() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    update(mutator) {
      const next = structuredClone(state);
      mutator(next);
      state = next;
      persist();
      notify();
    },
    resetAll() {
      state = createDefaultState();
      persist();
      notify();
    },
    exportJSON() {
      return JSON.stringify(state, null, 2);
    },
    importJSON(jsonText) {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || !parsed.doughRecipe || !Array.isArray(parsed.flavors)) {
        throw new Error('Invalid twenty2 Bake Planner configuration file.');
      }
      const fallback = createDefaultState();
      state = {
        ...fallback,
        ...parsed,
        schemaVersion: SCHEMA_VERSION,
        ui: { ...fallback.ui, ...(parsed.ui || {}) },
      };
      persist();
      notify();
    },
  };
}
