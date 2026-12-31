// Application entry point: connects state store, calculation engine, and interactive DOM events.

import { calculateIngredients, calculateSchedule } from './engine/calculator.js';
import { createStore } from './state/store.js';
import { buildBakeSheetText } from './ui/exportText.js';
import { renderConfigView, renderPlannerView } from './ui/renderers.js';

const store = createStore();
const root = document.getElementById('app-root');
const toastEl = document.getElementById('toast');
const tabPlannerBtn = document.getElementById('tab-planner');
const tabConfigBtn = document.getElementById('tab-config');
const copyBtn = document.getElementById('btn-copy-sheet');
const printBtn = document.getElementById('btn-print-sheet');
const storagePillEl = document.getElementById('storage-pill');

const uiLocal = {
  viewPerMixerBatch: false,
  highlightFlavorId: null,
};

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2400);
}

function render() {
  const state = store.getState();
  const ing = calculateIngredients(state);
  const schedule = calculateSchedule(state, ing);

  const activeTab = state.ui.activeTab || 'planner';
  tabPlannerBtn.classList.toggle('is-active', activeTab === 'planner');
  tabPlannerBtn.setAttribute('aria-selected', String(activeTab === 'planner'));
  tabConfigBtn.classList.toggle('is-active', activeTab === 'config');
  tabConfigBtn.setAttribute('aria-selected', String(activeTab === 'config'));

  if (activeTab === 'config') {
    root.innerHTML = renderConfigView(state, uiLocal.highlightFlavorId);
  } else {
    root.innerHTML = renderPlannerView(state, ing, schedule, uiLocal);
  }
}

store.subscribe(render);

if (storagePillEl) {
  store.subscribeStatus((st) => {
    storagePillEl.classList.remove('is-disk', 'is-saving', 'is-error');
    if (st.mode === 'disk') {
      const lanInfo = st.lanUrls?.length ? ` · Wi-Fi: ${st.lanUrls.join(', ')}` : '';
      if (st.error) {
        storagePillEl.classList.add('is-error');
        storagePillEl.textContent = 'Save error';
        storagePillEl.title = st.error;
      } else if (st.saving) {
        storagePillEl.classList.add('is-disk', 'is-saving');
        storagePillEl.textContent = 'Saving to disk…';
        storagePillEl.title = `Writing to data/state.json${lanInfo}`;
      } else {
        storagePillEl.classList.add('is-disk');
        storagePillEl.textContent = 'Saved to disk';
        storagePillEl.title = `Persisted to data/state.json${lanInfo} (click to sync from disk)`;
      }
    } else {
      storagePillEl.textContent = 'Browser storage';
      storagePillEl.title = 'Saved locally in this browser (no disk server detected)';
    }
  });

  storagePillEl.addEventListener('click', async () => {
    if (store.getStorageStatus().mode === 'disk') {
      await store.pullFromDisk();
      showToast('Synced latest data from disk');
    }
  });
}

// Top-level navigation tabs
for (const btn of [tabPlannerBtn, tabConfigBtn]) {
  btn.addEventListener('click', () => {
    const nextTab = btn.dataset.tab;
    uiLocal.highlightFlavorId = null;
    store.update((s) => {
      s.ui.activeTab = nextTab;
    });
  });
}

// Copy & Print Bake Sheet
copyBtn.addEventListener('click', async () => {
  const state = store.getState();
  const ing = calculateIngredients(state);
  if (ing.totalBreads <= 0) {
    showToast('Add at least 1 bread to copy a bake sheet.');
    return;
  }
  const schedule = calculateSchedule(state, ing);
  const text = buildBakeSheetText(state, ing, schedule);
  try {
    await navigator.clipboard.writeText(text);
    showToast('Bake sheet copied to clipboard!');
  } catch {
    // Fallback download/prompt
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'twenty2-bake-sheet.txt';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded bake sheet as text file.');
  }
});

printBtn.addEventListener('click', () => {
  const state = store.getState();
  if (state.ui.activeTab !== 'planner') {
    store.update((s) => {
      s.ui.activeTab = 'planner';
    });
  }
  setTimeout(() => window.print(), 60);
});

// Helper: apply a total batch preset proportionally (or distribute across classic + cream flavors)
function applyBatchPreset(state, targetTotal) {
  const presets = {
    18: { original: 6, hojicha: 6, ube: 6 },
    30: { original: 6, hojicha: 6, cookie_butter: 6, ube: 6, black_sesame: 6 },
    48: { original: 12, hojicha: 12, cookie_butter: 6, ube: 6, black_sesame: 6, milk_cream: 6 },
    61: { original: 13, hojicha: 12, cookie_butter: 12, ube: 12, black_sesame: 12 },
  };
  for (const f of state.flavors) {
    state.batchCounts[f.id] = 0;
  }
  const map = presets[targetTotal];
  if (map) {
    for (const [fid, qty] of Object.entries(map)) {
      if (state.flavors.some((f) => f.id === fid)) {
        state.batchCounts[fid] = qty;
      }
    }
  } else if (state.flavors.length > 0) {
    state.batchCounts[state.flavors[0].id] = targetTotal;
  }
}

// Delegated click handler
root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'set-ferment-mode') {
    const mode = el.dataset.mode;
    store.update((s) => {
      s.fermentation.mode = mode;
      if (mode === 'same_day') {
        s.fermentation.yeastPercent = 100;
        s.fermentation.ambientTempF = s.equipment.referenceTempF || 73;
        s.fermentation.ambientHumidityPct = s.equipment.referenceHumidityPct ?? 60;
      } else if (mode === 'overnight') {
        s.fermentation.yeastPercent = 25;
      }
    });
    return;
  }

  if (action === 'toggle-tray-size') {
    const size = Number(el.dataset.size);
    store.update((s) => {
      const current = Array.isArray(s.equipment.traySizes) ? [...s.equipment.traySizes] : [9, 12];
      const exists = current.includes(size);
      if (exists && current.length <= 1) {
        showToast('At least one tray size must stay enabled.');
        return;
      }
      s.equipment.traySizes = exists
        ? current.filter((n) => n !== size)
        : [...current, size].sort((a, b) => a - b);
    });
    return;
  }

  if (action === 'delta-flavor') {
    const fid = el.dataset.flavorId;
    const delta = Number(el.dataset.delta);
    store.update((s) => {
      const current = Math.max(0, Math.floor(Number(s.batchCounts[fid]) || 0));
      s.batchCounts[fid] = Math.max(0, current + delta);
    });
    return;
  }

  if (action === 'apply-preset') {
    const total = Number(el.dataset.preset);
    store.update((s) => applyBatchPreset(s, total));
    showToast(`Loaded ${total}-bread batch preset`);
    return;
  }

  if (action === 'clear-batch') {
    store.update((s) => {
      for (const f of s.flavors) s.batchCounts[f.id] = 0;
    });
    return;
  }

  if (action === 'set-rounding') {
    const rounding = el.dataset.rounding;
    store.update((s) => {
      s.ui.rounding = rounding;
    });
    return;
  }

  if (action === 'set-mixer-view') {
    uiLocal.viewPerMixerBatch = el.dataset.perBatch === 'true';
    render();
    return;
  }

  if (action === 'clear-step-checks') {
    store.update((s) => {
      s.ui.checkedSteps = {};
    });
    return;
  }

  if (action === 'jump-config-flavor') {
    const fid = el.dataset.flavorId;
    uiLocal.highlightFlavorId = fid;
    store.update((s) => {
      s.ui.activeTab = 'config';
    });
    requestAnimationFrame(() => {
      const card = document.getElementById(`cfg-flavor-${fid}`);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return;
  }

  if (action === 'cfg-add-flavor') {
    const newId = `custom_${Date.now()}`;
    uiLocal.highlightFlavorId = newId;
    store.update((s) => {
      s.flavors.push({
        id: newId,
        name: 'New Flavor',
        category: 'cream',
        accent: '#5B7553',
        usesCreamBase: true,
        needsFilling: true,
        description: 'Custom flavor variation',
        ingredients: [
          { id: `hc_${Date.now()}`, name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
          { id: `cm_${Date.now() + 1}`, name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
          { id: `fl_${Date.now() + 2}`, name: 'Flavoring', gramsPerBread: 5, unit: 'g', isCreamBase: false },
        ],
      });
      s.batchCounts[newId] = 0;
    });
    showToast('Added new flavor');
    return;
  }

  if (action === 'cfg-delete-flavor') {
    const fid = el.dataset.flavorId;
    store.update((s) => {
      s.flavors = s.flavors.filter((f) => f.id !== fid);
      delete s.batchCounts[fid];
    });
    showToast('Removed flavor');
    return;
  }

  if (action === 'cfg-add-flavor-ing') {
    const fid = el.dataset.flavorId;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl) {
        fl.ingredients.push({
          id: `ing_${Date.now()}`,
          name: 'New Ingredient',
          gramsPerBread: 0,
          unit: 'g',
          isCreamBase: false,
        });
      }
    });
    return;
  }

  if (action === 'cfg-remove-flavor-ing') {
    const fid = el.dataset.flavorId;
    const idx = Number(el.dataset.idx);
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl) fl.ingredients.splice(idx, 1);
    });
    return;
  }

  if (action === 'export-json') {
    const blob = new Blob([store.exportJSON()], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'twenty2-bread-planner-config.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported configuration JSON');
    return;
  }

  if (action === 'reset-defaults') {
    if (window.confirm('Reset all recipes, flavors, and timing settings back to twenty2 defaults?')) {
      uiLocal.highlightFlavorId = null;
      store.resetAll();
      showToast('Reset to twenty2 defaults');
    }
  }
});

// Delegated change handler for inputs, selects, checkboxes, and file imports
root.addEventListener('change', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'set-finish') {
    store.update((s) => {
      s.targetFinish = el.value;
    });
    return;
  }

  if (action === 'set-ferment-field') {
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      if (field === 'ambientHumidityPct') {
        s.fermentation[field] = Math.min(100, Math.max(10, Math.round(val)));
      } else {
        s.fermentation[field] = val;
      }
    });
    return;
  }

  if (action === 'toggle-auto-proof') {
    store.update((s) => {
      s.fermentation.autoAdjustProof = el.checked;
    });
    return;
  }

  if (action === 'toggle-auto-fill-trays') {
    store.update((s) => {
      s.equipment.autoFillTrays = el.checked;
    });
    return;
  }

  if (action === 'toggle-bake-original-last') {
    store.update((s) => {
      s.equipment.bakeOriginalLast = el.checked;
    });
    return;
  }

  if (action === 'set-buffer-flavor') {
    store.update((s) => {
      s.equipment.bufferFlavorId = el.value;
    });
    return;
  }

  if (action === 'cfg-tray-sizes-list') {
    const parsed = Array.from(
      new Set(
        el.value
          .split(/[,\s]+/)
          .map((v) => Math.floor(Number(v)))
          .filter((n) => Number.isFinite(n) && n > 0 && n <= 100)
      )
    ).sort((a, b) => a - b);
    if (parsed.length === 0) {
      showToast('Enter at least one valid tray size (e.g. 9, 12).');
      render();
      return;
    }
    store.update((s) => {
      s.equipment.traySizes = parsed;
    });
    return;
  }

  if (action === 'set-equip-field') {
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      s.equipment[field] = Math.max(field === 'mixerMaxBreads' ? 0 : 1, val);
    });
    return;
  }

  if (action === 'set-flavor-count') {
    const fid = el.dataset.flavorId;
    const val = Math.max(0, Math.floor(Number(el.value) || 0));
    store.update((s) => {
      s.batchCounts[fid] = val;
    });
    return;
  }

  if (action === 'toggle-bakers-pct') {
    store.update((s) => {
      s.ui.showBakersPercent = el.checked;
    });
    return;
  }

  if (action === 'toggle-ing-check') {
    const key = el.dataset.ingKey;
    store.update((s) => {
      s.ui.checkedIngredients[key] = el.checked;
    });
    return;
  }

  if (action === 'toggle-step-check') {
    const sid = el.dataset.stepId;
    store.update((s) => {
      s.ui.checkedSteps[sid] = el.checked;
    });
    return;
  }

  // Config editors
  if (action === 'cfg-step-bool') {
    const sid = el.dataset.stepId;
    const field = el.dataset.field;
    store.update((s) => {
      const step = s.steps.find((st) => st.id === sid);
      if (step) step[field] = el.checked;
    });
    return;
  }

  if (action === 'cfg-step-text') {
    const sid = el.dataset.stepId;
    const field = el.dataset.field;
    store.update((s) => {
      const step = s.steps.find((st) => st.id === sid);
      if (step) step[field] = el.value;
    });
    return;
  }

  if (action === 'cfg-step-num') {
    const sid = el.dataset.stepId;
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      const step = s.steps.find((st) => st.id === sid);
      if (step) step[field] = Math.max(0, val);
    });
    return;
  }

  if (action === 'cfg-dough-meta') {
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      s.doughRecipe[field] = Math.max(field === 'baseBatchSize' ? 1 : 0, val);
    });
    return;
  }

  if (action === 'cfg-dough-text') {
    const ingId = el.dataset.ingId;
    const field = el.dataset.field;
    store.update((s) => {
      const ing = s.doughRecipe.ingredients.find((i) => i.id === ingId);
      if (ing) ing[field] = el.value;
    });
    return;
  }

  if (action === 'cfg-dough-num') {
    const ingId = el.dataset.ingId;
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      const ing = s.doughRecipe.ingredients.find((i) => i.id === ingId);
      if (ing) ing[field] = Math.max(0, val);
    });
    return;
  }

  if (action === 'cfg-flavor-text') {
    const fid = el.dataset.flavorId;
    const field = el.dataset.field;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl) fl[field] = el.value;
    });
    return;
  }

  if (action === 'cfg-flavor-bool') {
    const fid = el.dataset.flavorId;
    const field = el.dataset.field;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl) fl[field] = el.checked;
    });
    return;
  }

  if (action === 'cfg-flavor-ing-text') {
    const fid = el.dataset.flavorId;
    const idx = Number(el.dataset.idx);
    const field = el.dataset.field;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl && fl.ingredients[idx]) fl.ingredients[idx][field] = el.value;
    });
    return;
  }

  if (action === 'cfg-flavor-ing-num') {
    const fid = el.dataset.flavorId;
    const idx = Number(el.dataset.idx);
    const field = el.dataset.field;
    const val = Number(el.value);
    if (!Number.isFinite(val)) return;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl && fl.ingredients[idx]) fl.ingredients[idx][field] = Math.max(0, val);
    });
    return;
  }

  if (action === 'cfg-flavor-ing-bool') {
    const fid = el.dataset.flavorId;
    const idx = Number(el.dataset.idx);
    const field = el.dataset.field;
    store.update((s) => {
      const fl = s.flavors.find((f) => f.id === fid);
      if (fl && fl.ingredients[idx]) fl.ingredients[idx][field] = el.checked;
    });
    return;
  }

  if (action === 'import-json') {
    const file = el.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        store.importJSON(String(reader.result || ''));
        showToast('Imported configuration!');
      } catch (err) {
        showToast(err.message || 'Could not import JSON file.');
      }
    };
    reader.readAsText(file);
  }
});

// Initial render
render();
