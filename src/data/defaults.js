// Default recipes, flavor variations, equipment, and timing rules
// Derived from the twenty2 spreadsheet (70g salt bread recipe) + baker specifications.

import { getDefaultPacificFinishDateTimeLocal } from '../engine/time.js';

export const SCHEMA_VERSION = 14;

export const DEFAULT_DOUGH_RECIPE = {
  name: '70g Salt Bread Dough',
  baseBatchSize: 8,
  // Grams per baseBatchSize (8 breads) — exact values from twenty2 "recipe caluclator"
  ingredients: [
    { id: 'bread_flour', name: 'Bread Flour', gramsPerBase: 250, role: 'flour' },
    { id: 'cake_flour', name: 'Cake Flour', gramsPerBase: 50, role: 'flour' },
    { id: 'sugar', name: 'Sugar', gramsPerBase: 15, role: 'dry' },
    { id: 'salt', name: 'Salt', gramsPerBase: 6, role: 'dry' },
    { id: 'yeast', name: 'Yeast', gramsPerBase: 6, role: 'yeast' },
    { id: 'unsalted_butter', name: 'Unsalted Butter (dough)', gramsPerBase: 15, role: 'fat' },
    { id: 'cold_milk', name: 'Cold Milk', gramsPerBase: 225, role: 'liquid' },
    { id: 'dough_conditioner', name: 'Dough Conditioner', gramsPerBase: 5, role: 'dry' },
  ],
  // Rolled inside each salt bread during shaping
  saltedButterPerBread: 12.5,
  butterStickGrams: 113.4,
};

export const DEFAULT_FLAVORS = [
  {
    id: 'original',
    name: 'Original',
    category: 'classic',
    accent: '#C87D32',
    usesCreamBase: false,
    needsFilling: false,
    description: 'Classic salted butter core, flaky crust, no filling',
    ingredients: [],
  },
  {
    id: 'hojicha',
    name: 'Hojicha',
    category: 'cream',
    accent: '#8B5E3C',
    usesCreamBase: true,
    needsFilling: true,
    description: 'Roasted green tea whipped cream filling',
    ingredients: [
      { id: 'heavy_cream', name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
      { id: 'condensed_milk', name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
      { id: 'hojicha', name: 'Hojicha Powder', gramsPerBread: 2.5, unit: 'g', isCreamBase: false },
    ],
  },
  {
    id: 'cookie_butter',
    name: 'Cookie Butter',
    category: 'cream',
    accent: '#B86B27',
    usesCreamBase: true,
    needsFilling: true,
    description: 'Speculoos cookie butter whipped cream filling',
    ingredients: [
      { id: 'heavy_cream', name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
      { id: 'condensed_milk', name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
      { id: 'cookie_butter', name: 'Cookie Butter', gramsPerBread: 10, unit: 'g', isCreamBase: false },
    ],
  },
  {
    id: 'ube',
    name: 'Ube',
    category: 'cream',
    accent: '#7B4FA3',
    usesCreamBase: true,
    needsFilling: true,
    description: 'Purple yam whipped cream filling',
    ingredients: [
      { id: 'heavy_cream', name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
      { id: 'condensed_milk', name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
      { id: 'ube', name: 'Ube Extract / Halaya', gramsPerBread: 1.5, unit: 'g', isCreamBase: false },
    ],
  },
  {
    id: 'black_sesame',
    name: 'Black Sesame',
    category: 'cream',
    accent: '#3F3D42',
    usesCreamBase: true,
    needsFilling: true,
    description: 'Toasted black sesame whipped cream filling',
    ingredients: [
      { id: 'heavy_cream', name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
      { id: 'condensed_milk', name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
      { id: 'black_sesame', name: 'Black Sesame Powder', gramsPerBread: 10, unit: 'g', isCreamBase: false },
      { id: 'black_sesame_seeds', name: 'Black Sesame Seeds (topping)', gramsPerBread: 0, unit: 'g', isCreamBase: false, optional: true },
    ],
  },
  {
    id: 'milk_cream',
    name: 'Milk Cream',
    category: 'cream',
    accent: '#D1A054',
    usesCreamBase: true,
    needsFilling: true,
    description: 'Sweet condensed milk whipped cream filling',
    ingredients: [
      { id: 'heavy_cream', name: 'Heavy Cream', gramsPerBread: 110, unit: 'g', isCreamBase: true },
      { id: 'condensed_milk', name: 'Condensed Milk', gramsPerBread: 20, unit: 'g', isCreamBase: true },
    ],
  },
  {
    id: 'corn',
    name: 'Corn',
    category: 'specialty',
    accent: '#D6A11E',
    usesCreamBase: false,
    needsFilling: true,
    isPlaceholder: true,
    description: 'Sweet corn custard filling (configure per-bread amounts)',
    ingredients: [
      { id: 'canned_corn', name: 'Canned Corn', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'granulated_sugar', name: 'Granulated Sugar', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'milk', name: 'Milk', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'egg', name: 'Egg', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'heavy_cream_corn', name: 'Heavy Cream', gramsPerBread: 0, unit: 'g', isCreamBase: false },
    ],
  },
  {
    id: 'egg_sando',
    name: 'Egg Sando',
    category: 'savory',
    accent: '#D98E2B',
    usesCreamBase: false,
    needsFilling: true,
    isPlaceholder: true,
    description: 'Japanese egg salad filling (configure per-bread amounts)',
    ingredients: [
      { id: 'eggs', name: 'Eggs', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'kewpie_mayo', name: 'Kewpie Mayo', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'egg_salt', name: 'Salt', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'pepper', name: 'Black Pepper', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'parsley', name: 'Parsley', gramsPerBread: 0, unit: 'g', isCreamBase: false },
    ],
  },
  {
    id: 'ebtb',
    name: 'EBTB',
    category: 'savory',
    accent: '#5B7553',
    usesCreamBase: false,
    needsFilling: true,
    isPlaceholder: true,
    description: 'Everything But The Bagel cream cheese & scallion (configure amounts)',
    ingredients: [
      { id: 'cream_cheese', name: 'Cream Cheese', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'ebtb_seasoning', name: 'EBTB Seasoning', gramsPerBread: 0, unit: 'g', isCreamBase: false },
      { id: 'scallion', name: 'Scallion', gramsPerBread: 0, unit: 'g', isCreamBase: false },
    ],
  },
];

export const DEFAULT_EQUIPMENT = {
  traySizes: [9, 12],             // allowed full-tray sizes (optimizer prefers fewer trays, then smallest buffer)
  autoFillTrays: true,            // buffer extra breads so every tray is completely full
  bakeOriginalLast: true,         // delay full pure-Original trays to bake right before packing
  delayOriginalAt5pmOnly: true,   // apply fresh-Original delay ONLY to 5:00 PM & pooled late pickups
  poolLatePickupsAfter5pm: true,  // pool orders after 5:00 PM into the 5:00 PM batch to minimize extra buffer breads
  pickupBufferMinutes: 15,        // finish packing this many minutes before pickup time
  pickupWindowMinutes: 20,        // busy doing pickups at default pickup time (e.g. 5:00–5:20 PM)
  bufferFlavorId: 'original',     // which flavor receives any extra buffer breads
  traysPerOvenLoad: 1,            // how many trays bake simultaneously
  mixerMaxBreads: 0,              // 0 = no split (single mixer batch); >0 splits dough & scales mixing
  referenceTempF: 73,             // baseline ambient temperature for the 2.5h final proof
  referenceHumidityPct: 73,       // baseline relative humidity (% RH, Seattle annual average)
  bakeTempF: 400,                 // informational oven temp shown in schedule
};

export const DEFAULT_FERMENTATION = {
  mode: 'same_day',      // 'same_day' | 'overnight' | 'custom'
  ambientTempF: 73,      // actual kitchen temp (°F)
  ambientHumidityPct: 73,// actual kitchen / proofer relative humidity (% RH, Seattle default)
  sealedProofBox: true,  // proofing inside a sealed proofing box (~85%+ RH, prevents skinning & evap. cooling)
  yeastPercent: 100,     // 100% same-day, 25% overnight
  autoAdjustProof: true, // adjust proof duration from temp, humidity, sealed box & yeast %
  overnightChillHours: 10, // manual overnight room-temp proof hours when autoAdjustProof is off
  overnightWarmupMinutes: 0, // unused for room-temp overnight proof (kept 0 for backward compat)
};

// Configurable process steps — supports both sequential and parallel/overlapping tracks.
// scalingMode:
//   'fixed'          -> baseMinutes regardless of batch size
//   'linear_total'   -> baseMinutes * (totalBreads / referenceBatch)
//   'linear_filled'  -> baseMinutes * (filledBreads / referenceBatch)
//   'linear_cream'   -> baseMinutes * (creamBreads / referenceBatch)
//   'per_oven_round' -> baseMinutes * ceil(totalBreads / (traySize * traysPerOvenLoad))
//   'per_mixer_batch'-> baseMinutes * mixerBatches
//
// anchor:
//   'dough_chain'    -> sequential on main dough/bake/pack critical path
//   'before_bake'    -> runs in parallel, ending right when Baking starts (e.g., Oven Preheat)
//   'before_fill'    -> runs in parallel, ending right when Filling starts (e.g., Whipping Cream)
export const DEFAULT_STEPS = [
  {
    id: 'mixing',
    name: 'Mix & Knead Dough',
    track: 'dough',
    enabled: true,
    baseMinutes: 15,
    scalingMode: 'per_mixer_batch',
    referenceBatch: 48,
    minMinutes: 10,
    anchor: 'dough_chain',
    notes: 'Combine flours, milk, sugar, salt, yeast, conditioner, then knead in butter.',
  },
  {
    id: 'bulk_rise',
    name: 'Bulk Rise',
    track: 'dough',
    enabled: true,
    baseMinutes: 60,
    scalingMode: 'fixed',
    referenceBatch: 48,
    minMinutes: 15,
    anchor: 'dough_chain',
    notes: 'First fermentation until doubled and airy.',
  },
  {
    id: 'shaping',
    name: 'Divide & Shape (with Salted Butter)',
    track: 'dough',
    enabled: true,
    baseMinutes: 60,
    scalingMode: 'linear_total',
    referenceBatch: 48,
    minMinutes: 10,
    anchor: 'dough_chain',
    notes: 'Portion dough (~71.5g), rest briefly, roll around 12.5g salted butter.',
  },
  {
    id: 'final_proof',
    name: 'Final Proof',
    track: 'dough',
    enabled: true,
    baseMinutes: 150, // 2.5 hours at 73°F with 100% yeast
    scalingMode: 'fixed',
    referenceBatch: 48,
    minMinutes: 30,
    anchor: 'dough_chain',
    notes: '2.5 hrs at 73°F with 100% yeast. In Overnight mode (25% yeast), proofs overnight at room temperature (~10h at 73°F).',
  },
  {
    id: 'preheat',
    name: 'Preheat Oven',
    track: 'oven',
    enabled: true,
    baseMinutes: 25,
    scalingMode: 'fixed',
    referenceBatch: 48,
    minMinutes: 10,
    anchor: 'before_bake', // Parallel during end of Final Proof
    notes: 'Runs in parallel during the end of final proof.',
  },
  {
    id: 'baking',
    name: 'Bake Trays',
    track: 'oven',
    enabled: true,
    baseMinutes: 30, // 30 mins per tray load (9 or 12 breads per tray)
    scalingMode: 'per_oven_round',
    referenceBatch: 12,
    minMinutes: 15,
    anchor: 'dough_chain',
    notes: '30 min per oven load (9 or 12 breads per tray).',
  },
  {
    id: 'cooling',
    name: 'Cool Before Filling / Packing',
    track: 'dough',
    enabled: true,
    baseMinutes: 60,
    scalingMode: 'fixed',
    referenceBatch: 48,
    minMinutes: 0,
    anchor: 'dough_chain',
    notes: 'Flavored breads cool 1 hour before piping whipped cream. Configurable in settings.',
  },
  {
    id: 'whip_cream',
    name: 'Whip Cream & Mix Flavors',
    track: 'filling',
    enabled: true,
    baseMinutes: 45,
    scalingMode: 'fixed',
    referenceBatch: 48,
    minMinutes: 10,
    anchor: 'before_bake', // Parallel during Final Proof (before Baking)
    requiresCream: true,
    notes: 'Whip full heavy cream + condensed milk base during final proof, fold in flavorings, and chill until filling.',
  },
  {
    id: 'filling',
    name: 'Pipe & Fill Flavored Breads',
    track: 'filling',
    enabled: true,
    baseMinutes: 30,
    scalingMode: 'linear_filled',
    referenceBatch: 48,
    minMinutes: 5,
    anchor: 'dough_chain',
    requiresFilled: true,
    notes: 'Slice and pipe fillings into flavored salt breads (30 min per 48 filled breads).',
  },
  {
    id: 'packing',
    name: 'Pack & Box Breads',
    track: 'packing',
    enabled: true,
    baseMinutes: 15,
    scalingMode: 'linear_total',
    referenceBatch: 48,
    minMinutes: 5,
    anchor: 'dough_chain',
    notes: 'Box, label, and stage for pickup/drop (15 min per 48 breads).',
  },
];

export const DEFAULT_BATCH_COUNTS = {
  original: 12,
  hojicha: 12,
  cookie_butter: 6,
  ube: 6,
  black_sesame: 6,
  milk_cream: 6,
  corn: 0,
  egg_sando: 0,
  ebtb: 0,
};

export function getDefaultFinishDateTimeLocal() {
  // Default to today at 5:00 PM Pacific Time (PST)
  return getDefaultPacificFinishDateTimeLocal(17, 0);
}

export function createBox({
  id = `box_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
  name = 'Box 1',
  orderNumber = '',
  notes = '',
  size = 6,
  pickupTime = getDefaultFinishDateTimeLocal(),
  items = {},
} = {}) {
  return {
    id,
    name,
    orderNumber: String(orderNumber || ''),
    notes: String(notes || ''),
    size: Number(size) === 4 ? 4 : 6,
    pickupTime,
    items: { ...items },
  };
}

/**
 * Packs a legacy flavor count map into clean 6-pack / 4-pack boxes at a given pickup time.
 */
export function packCountsIntoBoxes(batchCounts, flavors, pickupTime) {
  const queue = [];
  for (const f of flavors) {
    const qty = Math.max(0, Math.floor(Number(batchCounts?.[f.id]) || 0));
    for (let i = 0; i < qty; i++) queue.push(f.id);
  }
  if (queue.length === 0) return [];

  // Choose 6-packs and 4-packs cleanly
  let sixCount = Math.floor(queue.length / 6);
  let fourCount = 0;
  let foundExact = false;
  for (let s = sixCount; s >= 0; s--) {
    const rem = queue.length - s * 6;
    if (rem % 4 === 0) {
      sixCount = s;
      fourCount = rem / 4;
      foundExact = true;
      break;
    }
  }
  if (!foundExact) {
    const rem = queue.length - sixCount * 6;
    fourCount = Math.ceil(rem / 4);
  }

  const sizes = [...Array(sixCount).fill(6), ...Array(fourCount).fill(4)];
  const boxes = [];
  let cursor = 0;
  sizes.forEach((sz, idx) => {
    const items = {};
    for (let k = 0; k < sz && cursor < queue.length; k++) {
      const fid = queue[cursor++];
      items[fid] = (items[fid] || 0) + 1;
    }
    boxes.push(
      createBox({
        id: `box_migrated_${idx + 1}`,
        name: `Box ${idx + 1}`,
        size: sz,
        pickupTime,
        items,
      })
    );
  });
  return boxes;
}

export function createDefaultBoxes(pickupTime = getDefaultFinishDateTimeLocal()) {
  // Default 48-bread drop: 6×6-pack + 3×4-pack (12 Orig, 12 Hojicha, 6 CB, 6 Ube, 6 BS, 6 MC)
  return [
    createBox({ id: 'box_1', name: 'Box 1', size: 6, pickupTime, items: { original: 2, hojicha: 2, cookie_butter: 1, ube: 1 } }),
    createBox({ id: 'box_2', name: 'Box 2', size: 6, pickupTime, items: { original: 2, hojicha: 2, black_sesame: 1, milk_cream: 1 } }),
    createBox({ id: 'box_3', name: 'Box 3', size: 6, pickupTime, items: { original: 2, hojicha: 2, cookie_butter: 1, ube: 1 } }),
    createBox({ id: 'box_4', name: 'Box 4', size: 6, pickupTime, items: { original: 2, hojicha: 2, black_sesame: 1, milk_cream: 1 } }),
    createBox({ id: 'box_5', name: 'Box 5', size: 6, pickupTime, items: { original: 2, cookie_butter: 2, ube: 1, black_sesame: 1 } }),
    createBox({ id: 'box_6', name: 'Box 6', size: 6, pickupTime, items: { original: 2, hojicha: 1, ube: 1, black_sesame: 1, milk_cream: 1 } }),
    createBox({ id: 'box_7', name: 'Box 7', size: 4, pickupTime, items: { hojicha: 1, cookie_butter: 1, ube: 1, milk_cream: 1 } }),
    createBox({ id: 'box_8', name: 'Box 8', size: 4, pickupTime, items: { hojicha: 1, cookie_butter: 1, black_sesame: 1, milk_cream: 1 } }),
    createBox({ id: 'box_9', name: 'Box 9', size: 4, pickupTime, items: { hojicha: 1, ube: 1, black_sesame: 1, milk_cream: 1 } }),
  ];
}

export function getDateKeyFromDateTimeLocal(str) {
  if (typeof str === 'string' && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  return getDefaultFinishDateTimeLocal().slice(0, 10);
}

export function createRecipeSnapshot(state) {
  return {
    capturedAt: new Date().toISOString(),
    doughRecipe: structuredClone(state.doughRecipe),
    flavors: structuredClone(state.flavors),
    equipment: structuredClone(state.equipment),
    steps: structuredClone(state.steps),
  };
}

export function createDayRecord({
  date,
  label = '',
  targetFinish,
  fermentation,
  enabledFlavorIds,
  boxes,
  customTrayPlan = null,
  dayNotes = '',
  checkedIngredients = {},
  checkedSteps = {},
  locked = false,
  recipeSnapshot,
} = {}) {
  const safeDate = date || getDateKeyFromDateTimeLocal(targetFinish);
  const safeFinish = targetFinish || `${safeDate}T17:00`;
  const summaryTotalBreads = (Array.isArray(boxes) ? boxes : []).reduce((sum, b) => {
    const items = b.items || {};
    return sum + Object.values(items).reduce((s, q) => s + Math.max(0, Math.floor(Number(q) || 0)), 0);
  }, 0);

  return {
    schemaVersion: SCHEMA_VERSION,
    date: safeDate,
    label,
    savedAt: new Date().toISOString(),
    locked: Boolean(locked),
    targetFinish: safeFinish,
    fermentation: structuredClone(fermentation || DEFAULT_FERMENTATION),
    enabledFlavorIds: Array.isArray(enabledFlavorIds) ? [...enabledFlavorIds] : [],
    boxes: structuredClone(boxes || []),
    customTrayPlan:
      Array.isArray(customTrayPlan) && customTrayPlan.length > 0
        ? structuredClone(customTrayPlan)
        : null,
    dayNotes: typeof dayNotes === 'string' ? dayNotes : '',
    checkedIngredients: { ...checkedIngredients },
    checkedSteps: { ...checkedSteps },
    summaryTotalBreads,
    recipeSnapshot: structuredClone(recipeSnapshot),
  };
}

export function createDefaultState() {
  const defaultFinish = getDefaultFinishDateTimeLocal();
  const defaultDate = getDateKeyFromDateTimeLocal(defaultFinish);
  const defaultEnabledFlavors = ['original', 'hojicha', 'cookie_butter', 'ube', 'black_sesame', 'milk_cream'];
  return {
    schemaVersion: SCHEMA_VERSION,
    bakeDate: defaultDate,
    dayLabel: '',
    dayLocked: false,
    targetFinish: defaultFinish, // default pickup time for new boxes (5:00 PM)
    enabledFlavorIds: [...defaultEnabledFlavors],
    boxes: createDefaultBoxes(defaultFinish),
    customTrayPlan: null,
    dayNotes: '',
    ongoingNotes: '',
    doughRecipe: structuredClone(DEFAULT_DOUGH_RECIPE),
    flavors: structuredClone(DEFAULT_FLAVORS),
    equipment: { ...DEFAULT_EQUIPMENT },
    fermentation: { ...DEFAULT_FERMENTATION },
    steps: structuredClone(DEFAULT_STEPS),
    ui: {
      rounding: '0.1', // 'exact' | '0.1' | '1'
      showBakersPercent: false,
      boxesCollapsed: false,
      notesCollapsed: false,
      controlsCollapsed: false,
      menuCollapsed: false,
      scheduleCollapsed: false,
      ingredientsCollapsed: false,
      showRecipeRef: false,
      checkedIngredients: {},
      checkedSteps: {},
      activeTab: 'planner', // 'planner' | 'config'
    },
  };
}
