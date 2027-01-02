// Application entry point: connects state store, calculation engine, and interactive DOM events.

import { createBox, createDefaultBoxes } from './data/defaults.js';
import {
  buildEditableTrayPlanFromIngredients,
  calculateIngredients,
  calculateSchedule,
} from './engine/calculator.js';
import { parseOrdersCsv } from './engine/csvImport.js';
import { parseHotplatePdfFile } from './engine/pdfImport.js';
import {
  formatSmartTimeLive,
  getPacificDateKey,
  parseSmartTimeInput,
  splitDateTimeForSmartInput,
} from './engine/time.js';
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
  showNewDayForm: false,
  newDayDate: '',
  newDayLabel: '',
  cloneSourceDate: null,
  pendingCsvImport: null,
  showTrayEditor: false,
};

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2400);
}

function render() {
  const masterState = store.getState();
  const viewingDay = store.getViewingDay();
  const effectiveState = store.getEffectiveViewState();
  const ing = calculateIngredients(effectiveState);
  const schedule = calculateSchedule(effectiveState, ing);

  const activeTab = masterState.ui.activeTab || 'planner';
  tabPlannerBtn.classList.toggle('is-active', activeTab === 'planner');
  tabPlannerBtn.setAttribute('aria-selected', String(activeTab === 'planner'));
  tabConfigBtn.classList.toggle('is-active', activeTab === 'config');
  tabConfigBtn.setAttribute('aria-selected', String(activeTab === 'config'));

  if (activeTab === 'config') {
    root.innerHTML = renderConfigView(masterState, uiLocal.highlightFlavorId);
  } else {
    root.innerHTML = renderPlannerView(effectiveState, ing, schedule, uiLocal, {
      daysList: store.getDaysList(),
      viewingDay,
      masterState,
    });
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

// Copy & Print Bake Sheet (uses effectiveState so historical days copy their exact snapshot!)
copyBtn.addEventListener('click', async () => {
  const state = store.getEffectiveViewState();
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

// Materializes the auto-generated tray plan into state.customTrayPlan on first manual edit
function ensureCustomTrayPlan(s) {
  if (!Array.isArray(s.customTrayPlan) || s.customTrayPlan.length === 0) {
    const curIng = calculateIngredients(s);
    s.customTrayPlan = buildEditableTrayPlanFromIngredients(curIng, s.targetFinish);
  }
  return s.customTrayPlan;
}

function getSuggestedNewDayDate() {
  const todayKey = getPacificDateKey(0);
  const cur = store.getState();
  const exists =
    cur.bakeDate === todayKey || store.getDaysList().some((d) => d.date === todayKey);
  return exists ? getPacificDateKey(1) : todayKey;
}

// Helper: replace the time portion (HH:mm) on an existing datetime-local string
function setHourOnDateTimeLocal(dateTimeStr, hour24) {
  const [datePart] = (dateTimeStr || '').split('T');
  const pad = (n) => String(n).padStart(2, '0');
  const dPart = datePart || getPacificDateKey(0);
  return `${dPart}T${pad(hour24)}:00`;
}

// Live auto-colon formatting ("0730" -> "07:30") & silent debounced auto-save for Bake Notes
let notesSaveTimer = null;
root.addEventListener('input', (e) => {
  const el = e.target;
  if (el?.dataset?.notesField) {
    const field = el.dataset.notesField;
    const val = el.value;
    clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(() => {
      store.updateSilent(
        (s) => {
          s[field] = val;
        },
        { affectsDay: field === 'dayNotes' }
      );
    }, 300);
    return;
  }
  if (!el?.dataset?.smartTime) return;
  // Don't fight Backspace when the user is deleting characters
  if (e.inputType && e.inputType.startsWith('delete')) return;
  const formatted = formatSmartTimeLive(el.value);
  if (formatted !== el.value) {
    el.value = formatted;
  }
});

// Select entire time text on focus so typing "8:30" or "0830" immediately replaces "05:00"
// Prevent immediate mouseup from clearing the selection on initial click, and prevent AM/PM mousedown
// from blurring & re-rendering before click fires!
let justFocusedSmartTime = null;
root.addEventListener('focusin', (e) => {
  const el = e.target;
  if (el?.dataset?.smartTime) {
    justFocusedSmartTime = el;
    el.select();
  }
});

root.addEventListener('mouseup', (e) => {
  const el = e.target;
  if (el && el === justFocusedSmartTime) {
    e.preventDefault();
    justFocusedSmartTime = null;
  }
});

root.addEventListener('mousedown', (e) => {
  const preserveBtn = e.target.closest('[data-action="smart-ampm-toggle"], [data-action="apply-default-time-all"]');
  if (preserveBtn) {
    // Keep any typed time intact until click commits both the live input value and button action together
    e.preventDefault();
  }
});

// Allow pressing Enter inside a smart time input to commit immediately
root.addEventListener('keydown', (e) => {
  const el = e.target;
  if (el?.dataset?.smartTime && e.key === 'Enter') {
    el.blur();
  }
});

// Delegated click handler
root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  // --- Bake Day & History actions ---
  if (action === 'save-day-snapshot') {
    store
      .saveDaySnapshot({ lock: false })
      .then((rec) => showToast(`Saved ${rec.date} snapshot to disk`))
      .catch(() => showToast('Could not save day snapshot'));
    return;
  }

  if (action === 'return-active-day') {
    uiLocal.showNewDayForm = false;
    uiLocal.cloneSourceDate = null;
    store.returnToActiveDay();
    return;
  }

  if (action === 'open-new-day-form') {
    uiLocal.showNewDayForm = true;
    uiLocal.cloneSourceDate = null;
    uiLocal.newDayDate = getSuggestedNewDayDate();
    uiLocal.newDayLabel = '';
    render();
    return;
  }

  if (action === 'clone-historical-day') {
    uiLocal.showNewDayForm = true;
    uiLocal.cloneSourceDate = el.dataset.date;
    uiLocal.newDayDate = getSuggestedNewDayDate();
    const vDay = store.getViewingDay();
    uiLocal.newDayLabel = vDay?.label ? `${vDay.label} (copy)` : '';
    render();
    return;
  }

  if (action === 'cancel-new-day') {
    uiLocal.showNewDayForm = false;
    uiLocal.cloneSourceDate = null;
    render();
    return;
  }

  if (action === 'confirm-new-day') {
    const dateInput = document.getElementById('new-day-date');
    const labelInput = document.getElementById('new-day-label');
    const newDate = dateInput?.value || '';
    const label = (labelInput?.value || '').trim();
    const cloneFrom = uiLocal.cloneSourceDate ? store.getViewingDay() : null;
    uiLocal.showNewDayForm = false;
    uiLocal.cloneSourceDate = null;
    store
      .startNewDay(newDate, { label, cloneFrom })
      .then(() => showToast(cloneFrom ? `Cloned to ${newDate}` : `Started bake day ${newDate}`))
      .catch((err) => showToast(err.message || 'Could not start new day'));
    return;
  }

  if (action === 'toggle-recipe-ref') {
    store.update(
      (s) => {
        s.ui.showRecipeRef = !s.ui.showRecipeRef;
      },
      { affectsDay: false }
    );
    return;
  }

  if (action === 'activate-historical-day') {
    store
      .activateHistoricalDayForEditing()
      .then(() => showToast('Re-opened bake day for editing'))
      .catch((err) => showToast(err.message || 'Could not re-open day'));
    return;
  }

  if (action === 'delete-historical-day') {
    const dKey = el.dataset.date;
    if (window.confirm(`Delete saved bake day ${dKey}? This cannot be undone.`)) {
      store
        .deleteSavedDay(dKey)
        .then(() => showToast(`Deleted bake day ${dKey}`))
        .catch((err) => showToast(err.message || 'Could not delete day'));
    }
    return;
  }

  // --- Day's Flavor Menu & Foldable Order Boxes ---
  if (action === 'toggle-day-flavor') {
    const fid = el.dataset.flavorId;
    store.update((s) => {
      const list = Array.isArray(s.enabledFlavorIds) ? [...s.enabledFlavorIds] : s.flavors.map((f) => f.id);
      if (list.includes(fid)) {
        s.enabledFlavorIds = list.filter((id) => id !== fid);
      } else {
        s.enabledFlavorIds = [...list, fid];
      }
    });
    return;
  }

  if (action === 'menu-select-all') {
    store.update((s) => {
      s.enabledFlavorIds = s.flavors.map((f) => f.id);
    });
    return;
  }

  if (action === 'menu-select-configured') {
    store.update((s) => {
      s.enabledFlavorIds = s.flavors
        .filter((f) => {
          if (!f.needsFilling) return true;
          const nonOpt = (f.ingredients || []).filter((i) => !i.optional);
          return nonOpt.some((i) => (Number(i.gramsPerBread) || 0) > 0);
        })
        .map((f) => f.id);
    });
    return;
  }

  if (action === 'confirm-csv-import') {
    const mode = el.dataset.mode;
    const pending = uiLocal.pendingCsvImport;
    if (!pending) return;
    uiLocal.pendingCsvImport = null;
    store.update((s) => {
      const freshBoxes = pending.boxes.map((b, idx) =>
        createBox({
          ...b,
          id: `csv_${Date.now()}_${idx}`,
        })
      );
      if (mode === 'replace') {
        s.boxes = freshBoxes;
        s.customTrayPlan = null;
        if (pending.uniquePickupTimes?.length > 0) {
          s.targetFinish = pending.uniquePickupTimes[pending.uniquePickupTimes.length - 1];
        }
        if (pending.primaryDate) {
          s.bakeDate = pending.primaryDate;
        }
      } else {
        s.boxes = [...s.boxes, ...freshBoxes];
      }
      // Auto-enable any imported flavors in today's Day's Flavor Menu so they are immediately visible
      if (Array.isArray(s.enabledFlavorIds)) {
        const enabled = new Set(s.enabledFlavorIds);
        for (const box of freshBoxes) {
          for (const [fid, qty] of Object.entries(box.items || {})) {
            if ((Number(qty) || 0) > 0) enabled.add(fid);
          }
        }
        s.enabledFlavorIds = Array.from(enabled);
      }
      s.ui.boxesCollapsed = false;
    });
    showToast(
      mode === 'replace'
        ? `Imported ${pending.boxes.length} boxes (${pending.totalBreads} breads)`
        : `Appended ${pending.boxes.length} boxes (${pending.totalBreads} breads)`
    );
    return;
  }

  if (action === 'cancel-csv-import') {
    uiLocal.pendingCsvImport = null;
    render();
    return;
  }

  if (action === 'toggle-section-collapse') {
    const key = el.dataset.section;
    const allowed = new Set([
      'boxesCollapsed',
      'notesCollapsed',
      'controlsCollapsed',
      'menuCollapsed',
      'scheduleCollapsed',
      'ingredientsCollapsed',
    ]);
    if (!allowed.has(key)) return;
    store.update(
      (s) => {
        s.ui[key] = !s.ui[key];
      },
      { affectsDay: false }
    );
    return;
  }

  if (action === 'toggle-boxes-collapse') {
    store.update(
      (s) => {
        s.ui.boxesCollapsed = !s.ui.boxesCollapsed;
      },
      { affectsDay: false }
    );
    return;
  }

  if (action === 'toggle-notes-collapse') {
    store.update(
      (s) => {
        s.ui.notesCollapsed = !s.ui.notesCollapsed;
      },
      { affectsDay: false }
    );
    return;
  }

  if (action === 'set-ferment-mode') {
    const mode = el.dataset.mode;
    store.update((s) => {
      s.fermentation.mode = mode;
      if (mode === 'same_day') {
        s.fermentation.yeastPercent = 100;
        s.fermentation.ambientTempF = s.equipment.referenceTempF || 73;
        s.fermentation.ambientHumidityPct = s.equipment.referenceHumidityPct ?? 73;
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

  if (action === 'apply-default-time-all') {
    const defInput = root.querySelector('input[data-smart-time="true"][data-kind="default"]');
    const liveRaw = defInput ? defInput.value : '';
    const liveMer = defInput?.dataset?.meridiem || 'PM';
    const liveParsed = liveRaw ? parseSmartTimeInput(liveRaw, liveMer) : null;
    store.update((s) => {
      if (liveParsed) {
        const parts = splitDateTimeForSmartInput(s.targetFinish);
        s.targetFinish = `${parts.date}T${liveParsed.hhmm}`;
      }
      for (const box of s.boxes) {
        box.pickupTime = s.targetFinish;
      }
    });
    showToast('Updated pickup time for all boxes');
    return;
  }

  if (action === 'add-box') {
    const size = Number(el.dataset.size) === 4 ? 4 : 6;
    store.update((s) => {
      const nextNum = s.boxes.length + 1;
      s.boxes.push(
        createBox({
          name: `Box ${nextNum}`,
          size,
          pickupTime: s.targetFinish,
          items: {},
        })
      );
    });
    return;
  }

  if (action === 'duplicate-box') {
    const bid = el.dataset.boxId;
    store.update((s) => {
      const idx = s.boxes.findIndex((b) => b.id === bid);
      if (idx === -1) return;
      const src = s.boxes[idx];
      const copy = createBox({
        name: `${src.name} (copy)`,
        size: src.size,
        pickupTime: src.pickupTime,
        items: { ...src.items },
      });
      s.boxes.splice(idx + 1, 0, copy);
    });
    return;
  }

  if (action === 'delete-box') {
    const bid = el.dataset.boxId;
    store.update((s) => {
      s.boxes = s.boxes.filter((b) => b.id !== bid);
    });
    return;
  }

  if (action === 'clear-box-items') {
    const bid = el.dataset.boxId;
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (box) box.items = {};
    });
    return;
  }

  if (action === 'set-box-size') {
    const bid = el.dataset.boxId;
    const size = Number(el.dataset.size) === 4 ? 4 : 6;
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (box) box.size = size;
    });
    return;
  }

  if (action === 'smart-ampm-toggle') {
    const kind = el.dataset.kind;
    const nextMer = el.dataset.meridiem === 'AM' ? 'AM' : 'PM';
    const bid = el.dataset.boxId;
    const siblingInput = el.closest('.smart-time-wrap')?.querySelector('[data-smart-time]');
    const liveRaw = siblingInput ? siblingInput.value : '';
    store.update((s) => {
      const currentStr =
        kind === 'box'
          ? s.boxes.find((b) => b.id === bid)?.pickupTime || s.targetFinish
          : s.targetFinish;
      const parts = splitDateTimeForSmartInput(currentStr);
      // If user just typed a time (e.g. "8:30") and clicked AM/PM directly, parse their live input with nextMer!
      const liveParsed = liveRaw ? parseSmartTimeInput(liveRaw, nextMer) : null;
      let nextVal;
      if (liveParsed) {
        const pad = (n) => String(n).padStart(2, '0');
        // Respect the explicitly clicked AM/PM button even if input had no suffix
        let h24 = liveParsed.hour24;
        if (h24 >= 1 && h24 <= 12 && nextMer === 'PM' && h24 < 12) h24 += 12;
        else if (h24 >= 13 && nextMer === 'AM') h24 -= 12;
        else if (h24 === 12 && nextMer === 'AM') h24 = 0;
        else if (h24 === 0 && nextMer === 'PM') h24 = 12;
        nextVal = `${parts.date}T${pad(h24)}:${pad(liveParsed.minute)}`;
      } else {
        if (parts.meridiem === nextMer) return;
        const newH24 = nextMer === 'AM' ? parts.hour24 - 12 : parts.hour24 + 12;
        const pad = (n) => String(n).padStart(2, '0');
        nextVal = `${parts.date}T${pad(newH24)}:${pad(parts.minute)}`;
      }
      if (kind === 'box') {
        const box = s.boxes.find((b) => b.id === bid);
        if (box) box.pickupTime = nextVal;
      } else {
        s.targetFinish = nextVal;
      }
    });
    return;
  }

  if (action === 'set-box-hour') {
    const bid = el.dataset.boxId;
    const hour = Number(el.dataset.hour);
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (box) {
        box.pickupTime = setHourOnDateTimeLocal(box.pickupTime || s.targetFinish, hour);
      }
    });
    return;
  }

  if (action === 'delta-box-item') {
    const bid = el.dataset.boxId;
    const fid = el.dataset.flavorId;
    const delta = Number(el.dataset.delta);
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (!box) return;
      if (!box.items) box.items = {};
      const cur = Math.max(0, Math.floor(Number(box.items[fid]) || 0));
      const next = Math.max(0, cur + delta);
      if (next === 0) delete box.items[fid];
      else box.items[fid] = next;
    });
    return;
  }

  if (action === 'toggle-tray-editor') {
    uiLocal.showTrayEditor = !uiLocal.showTrayEditor;
    render();
    return;
  }

  if (action === 'reset-custom-trays') {
    store.update((s) => {
      s.customTrayPlan = null;
    });
    showToast('Restored auto-optimized tray plan');
    return;
  }

  if (action === 'tray-set-size') {
    const tid = el.dataset.trayId;
    const size = Math.max(1, Math.min(36, Math.floor(Number(el.dataset.size) || 9)));
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const item = list.find((t) => t.id === tid);
      if (item) item.size = size;
    });
    return;
  }

  if (action === 'tray-move') {
    const tid = el.dataset.trayId;
    const dir = Number(el.dataset.dir) < 0 ? -1 : 1;
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const idx = list.findIndex((t) => t.id === tid);
      if (idx === -1) return;
      const cur = list[idx];
      const curWave = cur.wave === 'original' ? 'original' : 'flavored';
      const curTime = cur.pickupTime || s.targetFinish;
      // Find the nearest neighbor in the SAME (pickupTime, wave) group
      let neighborIdx = -1;
      for (let i = idx + dir; i >= 0 && i < list.length; i += dir) {
        const cand = list[i];
        const cWave = cand.wave === 'original' ? 'original' : 'flavored';
        const cTime = cand.pickupTime || s.targetFinish;
        if (cWave === curWave && cTime === curTime) {
          neighborIdx = i;
          break;
        }
      }
      if (neighborIdx !== -1) {
        const tmp = list[idx];
        list[idx] = list[neighborIdx];
        list[neighborIdx] = tmp;
      }
    });
    return;
  }

  if (action === 'tray-add') {
    const size = Math.max(1, Math.min(36, Math.floor(Number(el.dataset.size) || 12)));
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const last = list[list.length - 1];
      list.push({
        id: `ct_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        size,
        wave: last?.wave || 'flavored',
        pickupTime: last?.pickupTime || s.targetFinish,
      });
    });
    return;
  }

  if (action === 'tray-remove') {
    const tid = el.dataset.trayId;
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      if (list.length <= 1) {
        showToast('At least one tray is required.');
        return;
      }
      s.customTrayPlan = list.filter((t) => t.id !== tid);
    });
    return;
  }

  if (action === 'load-sample-boxes') {
    store.update((s) => {
      s.boxes = createDefaultBoxes(s.targetFinish);
      s.customTrayPlan = null;
    });
    showToast('Loaded sample 48-bread drop (6×6-pk + 3×4-pk)');
    return;
  }

  if (action === 'clear-all-boxes') {
    store.update((s) => {
      s.boxes = [];
      s.customTrayPlan = null;
    });
    uiLocal.showTrayEditor = false;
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
      if (Array.isArray(s.enabledFlavorIds) && !s.enabledFlavorIds.includes(newId)) {
        s.enabledFlavorIds.push(newId);
      }
    });
    showToast('Added new flavor');
    return;
  }

  if (action === 'cfg-delete-flavor') {
    const fid = el.dataset.flavorId;
    store.update((s) => {
      s.flavors = s.flavors.filter((f) => f.id !== fid);
      for (const box of s.boxes) {
        if (box.items) delete box.items[fid];
      }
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

  if (action === 'select-bake-day') {
    const dKey = el.value;
    uiLocal.showNewDayForm = false;
    uiLocal.cloneSourceDate = null;
    store
      .openDay(dKey)
      .catch((err) => showToast(err.message || 'Could not load bake day'));
    return;
  }

  if (action === 'change-bake-date') {
    const nextDate = el.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      render();
      return;
    }
    store
      .changeActiveDayDate(nextDate)
      .then(() => showToast(`Updated bake day date to ${nextDate}`))
      .catch((err) => {
        showToast(err.message || 'Could not change bake day date');
        render();
      });
    return;
  }

  if (action === 'set-day-label') {
    store.update((s) => {
      s.dayLabel = el.value.trim();
    });
    return;
  }

  if (action === 'edit-day-notes' || action === 'edit-ongoing-notes') {
    clearTimeout(notesSaveTimer);
    const field = el.dataset.notesField;
    const val = el.value;
    store.update(
      (s) => {
        s[field] = val;
      },
      { affectsDay: field === 'dayNotes' }
    );
    return;
  }

  if (action === 'smart-date-change') {
    const kind = el.dataset.kind;
    const bid = el.dataset.boxId;
    const newDate = el.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
    store.update((s) => {
      const currentStr =
        kind === 'box'
          ? s.boxes.find((b) => b.id === bid)?.pickupTime || s.targetFinish
          : s.targetFinish;
      const [, timePart = '17:00'] = String(currentStr).split('T');
      const nextVal = `${newDate}T${timePart}`;
      if (kind === 'box') {
        const box = s.boxes.find((b) => b.id === bid);
        if (box) box.pickupTime = nextVal;
      } else {
        s.targetFinish = nextVal;
      }
    });
    return;
  }

  if (action === 'smart-time-change') {
    const kind = el.dataset.kind;
    const bid = el.dataset.boxId;
    const curMer = el.dataset.meridiem || 'PM';
    const parsed = parseSmartTimeInput(el.value, curMer);
    if (!parsed) {
      showToast('Enter a valid time like 0730, 730a, 530p, or 1730');
      render();
      return;
    }
    store.update((s) => {
      const currentStr =
        kind === 'box'
          ? s.boxes.find((b) => b.id === bid)?.pickupTime || s.targetFinish
          : s.targetFinish;
      const parts = splitDateTimeForSmartInput(currentStr);
      const nextVal = `${parts.date}T${parsed.hhmm}`;
      if (kind === 'box') {
        const box = s.boxes.find((b) => b.id === bid);
        if (box) box.pickupTime = nextVal;
      } else {
        s.targetFinish = nextVal;
      }
    });
    return;
  }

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
    let enabledAuto = false;
    store.update((s) => {
      if (field === 'ambientHumidityPct') {
        s.fermentation[field] = Math.min(100, Math.max(10, Math.round(val)));
      } else if (field === 'yeastPercent') {
        const clamped = Math.min(200, Math.max(5, Math.round(val)));
        s.fermentation.yeastPercent = clamped;
        // Keep active mode button honest: Same-Day preset is 100% yeast, so editing away switches to Custom
        if (s.fermentation.mode === 'same_day' && clamped !== 100) {
          s.fermentation.mode = 'custom';
        }
      } else {
        s.fermentation[field] = val;
      }
      // Automatically turn on proof auto-scaling when user edits temp, humidity, or yeast
      if (
        (field === 'ambientTempF' || field === 'ambientHumidityPct' || field === 'yeastPercent') &&
        !s.fermentation.autoAdjustProof
      ) {
        s.fermentation.autoAdjustProof = true;
        enabledAuto = true;
      }
    });
    if (enabledAuto) {
      showToast('Enabled Auto-scale proof so temp, humidity & yeast update rise times');
    }
    return;
  }

  if (action === 'toggle-auto-proof') {
    store.update((s) => {
      s.fermentation.autoAdjustProof = el.checked;
    });
    return;
  }

  if (action === 'toggle-sealed-proof-box') {
    store.update((s) => {
      s.fermentation.sealedProofBox = el.checked;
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

  if (action === 'toggle-delay-5pm-only') {
    store.update((s) => {
      s.equipment.delayOriginalAt5pmOnly = el.checked;
    });
    return;
  }

  if (action === 'toggle-pool-late-pickups') {
    store.update((s) => {
      s.equipment.poolLatePickupsAfter5pm = el.checked;
    });
    return;
  }

  if (action === 'set-buffer-flavor') {
    store.update((s) => {
      s.equipment.bufferFlavorId = el.value;
    });
    return;
  }

  if (action === 'tray-input-size') {
    const tid = el.dataset.trayId;
    const val = Math.floor(Number(el.value));
    if (!Number.isFinite(val) || val < 1 || val > 36) {
      showToast('Tray size must be between 1 and 36 breads.');
      render();
      return;
    }
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const item = list.find((t) => t.id === tid);
      if (item) item.size = val;
    });
    return;
  }

  if (action === 'tray-set-wave') {
    const tid = el.dataset.trayId;
    const nextWave = el.value === 'original' ? 'original' : 'flavored';
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const item = list.find((t) => t.id === tid);
      if (item) item.wave = nextWave;
    });
    return;
  }

  if (action === 'tray-set-pickup') {
    const tid = el.dataset.trayId;
    const nextPickup = el.value;
    if (!nextPickup || !nextPickup.includes('T')) return;
    store.update((s) => {
      const list = ensureCustomTrayPlan(s);
      const item = list.find((t) => t.id === tid);
      if (item) item.pickupTime = nextPickup;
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
      const minVal =
        field === 'mixerMaxBreads' ||
        field === 'pickupBufferMinutes' ||
        field === 'pickupWindowMinutes'
          ? 0
          : 1;
      s.equipment[field] = Math.max(minVal, val);
    });
    return;
  }

  if (action === 'set-box-name') {
    const bid = el.dataset.boxId;
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (box) box.name = el.value.trim() || 'Box';
    });
    return;
  }

  if (action === 'set-box-time') {
    const bid = el.dataset.boxId;
    store.update((s) => {
      const box = s.boxes.find((b) => b.id === bid);
      if (box && el.value) box.pickupTime = el.value;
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

  if (action === 'import-orders-file') {
    const file = el.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const curState = store.getState();

    if (isPdf) {
      showToast(`Reading ${file.name}…`);
      file
        .arrayBuffer()
        .then((buf) => parseHotplatePdfFile(buf, curState.flavors, curState.targetFinish))
        .then((parsed) => {
          if (parsed.boxes.length === 0) {
            showToast('No 4-pack or 6-pack boxes found in that PDF.');
            return;
          }
          uiLocal.pendingCsvImport = { ...parsed, fileName: file.name };
          render();
          showToast(`Parsed ${parsed.boxes.length} boxes with flavors from PDF`);
        })
        .catch((err) => {
          showToast(err.message || 'Could not parse PDF file.');
        });
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = parseOrdersCsv(String(reader.result || ''), curState.flavors, curState.targetFinish);
          if (parsed.boxes.length === 0) {
            showToast('No 4-pack or 6-pack boxes found in that CSV.');
            return;
          }
          uiLocal.pendingCsvImport = { ...parsed, fileName: file.name };
          render();
        } catch (err) {
          showToast(err.message || 'Could not parse CSV file.');
        }
      };
      reader.readAsText(file);
    }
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
