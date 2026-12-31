// Hotplate Order Ticket PDF importer for twenty2 Salt Bread Bake Planner.
// Uses pdf.js (loaded on demand) to extract positioned text items, separates 2-column
// Hotplate ticket grids accurately by x-coordinate, and parses customer names, order #,
// PST pickup times, 4/6-pack box sizes, and individual flavor modifiers.

import { createBox } from '../data/defaults.js';
import { getPacificDateKey, getPacificParts } from './time.js';

const PDFJS_VERSION = '4.10.38';
const PDFJS_MODULE_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

let pdfjsLibPromise = null;

async function loadPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(PDFJS_MODULE_URL).then((lib) => {
      if (lib.GlobalWorkerOptions) {
        lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      }
      return lib;
    });
  }
  return pdfjsLibPromise;
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // strip parenthetical tags like "(savory)"
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches a Hotplate modifier string (e.g. "mentaiko nori (savory)", "cookie butter", "milk cream")
 * against the bakery's configured flavors list.
 */
export function matchFlavorByName(rawName, flavors = []) {
  const norm = normalizeText(rawName);
  if (!norm) return null;

  const candidates = flavors.map((f) => ({
    flavor: f,
    norm: normalizeText(f.name),
    words: normalizeText(f.name).split(' ').filter(Boolean),
  }));

  // 1. Exact normalized match
  for (const c of candidates) {
    if (c.norm && c.norm === norm) return c.flavor;
  }

  // 2. Flavor name contained as whole phrase/word inside modifier (e.g. "mentaiko" in "mentaiko nori")
  const normPadded = ` ${norm} `;
  let bestContain = null;
  for (const c of candidates) {
    if (c.norm && normPadded.includes(` ${c.norm} `)) {
      if (!bestContain || c.norm.length > bestContain.norm.length) {
        bestContain = c;
      }
    }
  }
  if (bestContain) return bestContain.flavor;

  // 3. Modifier contained inside flavor name (e.g. "orig" or "sesame")
  for (const c of candidates) {
    if (c.norm && c.norm.includes(norm) && norm.length >= 3) {
      return c.flavor;
    }
  }

  // 4. Common bakery aliases
  const aliasMap = {
    orig: 'original',
    plain: 'original',
    biscoff: 'cookie butter',
    speculoos: 'cookie butter',
    sesame: 'black sesame',
    everything: 'ebtb',
    'everything bagel': 'ebtb',
  };
  for (const [alias, target] of Object.entries(aliasMap)) {
    if (norm.includes(alias)) {
      const hit = candidates.find((c) => c.norm === target || c.norm.includes(target));
      if (hit) return hit.flavor;
    }
  }

  return null;
}

/**
 * Resolves "12/31" (no year) to "YYYY-MM-DD" using referenceYear / closest calendar rollover.
 */
function resolveMonthDayToIsoDate(month, day, refDateKey) {
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(refDateKey || '')
    ? refDateKey.split('-').map(Number)
    : (() => {
        const p = getPacificParts();
        return [p.year, p.month, p.day];
      })();

  const [refY, refM] = ref;
  let year = refY;
  // Handle Dec <-> Jan year rollover cleanly
  if (refM === 12 && month === 1) year = refY + 1;
  else if (refM === 1 && month === 12) year = refY - 1;

  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseStartTimeToHhMm(line) {
  // Matches "5:00 PM - 5:15 PM PST" or "5:00 PM" -> "17:00"
  const m = String(line || '').match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2] || 0);
  const mer = m[3].toUpperCase();
  if (mer === 'PM' && hh < 12) hh += 12;
  if (mer === 'AM' && hh === 12) hh = 0;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}`;
}

function titleCaseIfLower(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '';
  if (trimmed === trimmed.toLowerCase()) {
    return trimmed.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return trimmed;
}

/**
 * Parses a bullet-separated Hotplate modifier block like:
 * "2x hojicha • mentaiko nori (savory) • tiramisu • 2x ube"
 */
export function parseModifierText(modText, flavors = []) {
  const items = {};
  const unmatched = [];
  let totalCount = 0;

  // Normalize bullet characters (•, ·, ●, ▪, |) and join line wraps
  const cleaned = String(modText || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return { items, unmatched, totalCount };

  const tokens = cleaned
    .split(/[•·●▪]/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    let qty = 1;
    let namePart = token;

    // Leading multiplier: "2x hojicha" or "2 x hojicha" or "2× hojicha"
    const leadMatch = token.match(/^(\d+)\s*[x×]\s+(.+)$/i);
    // Trailing multiplier: "hojicha x2" or "hojicha (2)"
    const trailMatch = token.match(/^(.+?)\s*[x×]\s*(\d+)$/i);

    if (leadMatch) {
      qty = Math.max(1, Number(leadMatch[1]));
      namePart = leadMatch[2].trim();
    } else if (trailMatch) {
      namePart = trailMatch[1].trim();
      qty = Math.max(1, Number(trailMatch[2]));
    }

    const matched = matchFlavorByName(namePart, flavors);
    if (matched) {
      items[matched.id] = (items[matched.id] || 0) + qty;
      totalCount += qty;
    } else {
      unmatched.push({ raw: namePart, qty });
    }
  }

  return { items, unmatched, totalCount };
}

/**
 * Parses an array of ordered text lines (already column-separated!) from a Hotplate order ticket PDF.
 */
export function parseHotplateTicketLines(lines, flavors = [], fallbackDateTime = '') {
  const fallbackDate = /^\d{4}-\d{2}-\d{2}/.test(fallbackDateTime)
    ? fallbackDateTime.slice(0, 10)
    : getPacificDateKey(0);
  const fallbackTime = fallbackDateTime.includes('T') ? fallbackDateTime.split('T')[1].slice(0, 5) : '17:00';

  const cleanLines = (Array.isArray(lines) ? lines : [])
    .map((l) => String(l || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Locate each ticket start by order number line ("#00833 ...") — header is the line right before it!
  const orderLineIndices = [];
  for (let i = 0; i < cleanLines.length; i++) {
    if (/^#\d{3,}\b/.test(cleanLines[i])) {
      orderLineIndices.push(i);
    }
  }

  if (orderLineIndices.length === 0) {
    throw new Error('Could not find any Hotplate order tickets (lines starting with #00000) in this PDF.');
  }

  const boxes = [];
  const unmatchedSet = new Set();
  let ordersProcessed = 0;
  let fourPackTotal = 0;
  let sixPackTotal = 0;
  const dateCounts = new Map();

  for (let t = 0; t < orderLineIndices.length; t++) {
    const orderIdx = orderLineIndices[t];
    const headerIdx = Math.max(0, orderIdx - 1);
    const nextTicketStart =
      t + 1 < orderLineIndices.length ? Math.max(orderIdx + 1, orderLineIndices[t + 1] - 1) : cleanLines.length;

    const headerLine = orderIdx > 0 ? cleanLines[headerIdx] : '';
    const orderLine = cleanLines[orderIdx];
    const bodyLines = cleanLines.slice(orderIdx + 1, nextTicketStart);

    // Parse customer name & pickup start time from header line ("Fifi Tjok 5:00 PM - 5:15 PM PST")
    const timePart = parseStartTimeToHhMm(headerLine) || parseStartTimeToHhMm(orderLine) || fallbackTime;
    const rawCustName = headerLine
      .replace(/\d{1,2}(?::\d{2})?\s*(?:AM|PM)\s*(?:-\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM))?(?:\s*[A-Z]{2,4})?/gi, '')
      .trim();
    const orderNumMatch = orderLine.match(/^(#\d{3,})\b/);
    const orderNumber = orderNumMatch ? orderNumMatch[1] : '';
    const customerName = titleCaseIfLower(rawCustName || orderNumber || `Order ${t + 1}`);

    // Parse date from orderLine ("#00833 Thu. 12/31")
    let isoDate = fallbackDate;
    const mdMatch = orderLine.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (mdMatch) {
      const m = Number(mdMatch[1]);
      const d = Number(mdMatch[2]);
      if (mdMatch[3]) {
        const yRaw = Number(mdMatch[3]);
        const y = yRaw < 100 ? 2000 + yRaw : yRaw;
        const pad = (n) => String(n).padStart(2, '0');
        isoDate = `${y}-${pad(m)}-${pad(d)}`;
      } else {
        isoDate = resolveMonthDayToIsoDate(m, d, fallbackDate);
      }
    }

    const pickupTime = `${isoDate}T${timePart}`;

    // Skip "Pickup Sitka Apartments" / address / notes lines before the first item line
    let orderNotes = '';
    const itemBlocks = [];
    let currentItem = null;

    for (const line of bodyLines) {
      // Detect box item line: "2 build your own (4 pack)" or "1 build your own box (6 pack)"
      const boxMatch = line.match(/^(\d+)\s+(.+)$/);
      const isFour = /(^|\b|\()4\s*[-]?\s*(pack|pk|bread|box)/i.test(line) || /\(\s*4\s*\)/.test(line);
      const isSix = /(^|\b|\()6\s*[-]?\s*(pack|pk|bread|box)/i.test(line) || /\(\s*6\s*\)/.test(line);

      if (boxMatch && (isFour || isSix)) {
        if (currentItem) itemBlocks.push(currentItem);
        currentItem = {
          qty: Math.max(1, Number(boxMatch[1])),
          size: isFour ? 4 : 6,
          modLines: [],
        };
      } else if (currentItem) {
        // Ignore obvious note prefix or keep modifier lines
        if (/^note\s*:/i.test(line)) {
          orderNotes = line.replace(/^note\s*:/i, '').trim();
        } else {
          currentItem.modLines.push(line);
        }
      } else {
        if (/^note\s*:/i.test(line)) {
          orderNotes = line.replace(/^note\s*:/i, '').trim();
        }
      }
    }
    if (currentItem) itemBlocks.push(currentItem);

    if (itemBlocks.length === 0) continue;

    ordersProcessed += 1;
    const totalBoxesInOrder = itemBlocks.reduce((s, ib) => s + ib.qty, 0);
    dateCounts.set(isoDate, (dateCounts.get(isoDate) || 0) + totalBoxesInOrder);

    let boxIndexInOrder = 0;
    for (const ib of itemBlocks) {
      if (ib.size === 4) fourPackTotal += ib.qty;
      else sixPackTotal += ib.qty;

      const parsedMods = parseModifierText(ib.modLines.join(' '), flavors);
      for (const u of parsedMods.unmatched) {
        unmatchedSet.add(u.raw);
      }

      // If qty > 1 and parsed modifiers total equals qty * size (combined), split evenly;
      // otherwise Hotplate prints per-box modifiers (e.g. qty=2, 4 flavors listed -> each box gets those 4!)
      let perBoxItems = { ...parsedMods.items };
      if (ib.qty > 1 && parsedMods.totalCount === ib.qty * ib.size) {
        const divided = {};
        for (const [fid, q] of Object.entries(parsedMods.items)) {
          divided[fid] = Math.round(q / ib.qty);
        }
        perBoxItems = divided;
      }

      for (let k = 0; k < ib.qty; k++) {
        boxIndexInOrder += 1;
        const suffix = totalBoxesInOrder > 1 ? ` (${boxIndexInOrder}/${totalBoxesInOrder})` : '';
        boxes.push(
          createBox({
            id: `pdf_${Date.now()}_${t}_${boxIndexInOrder}`,
            name: `${customerName}${suffix}`,
            orderNumber,
            notes: orderNotes,
            size: ib.size,
            pickupTime,
            items: { ...perBoxItems },
          })
        );
      }
    }
  }

  let primaryDate = '';
  let maxDateBoxes = 0;
  for (const [dt, cnt] of dateCounts.entries()) {
    if (cnt > maxDateBoxes) {
      maxDateBoxes = cnt;
      primaryDate = dt;
    }
  }

  const totalBreads = fourPackTotal * 4 + sixPackTotal * 6;
  const uniquePickupTimes = Array.from(new Set(boxes.map((b) => b.pickupTime).filter(Boolean))).sort();

  return {
    boxes,
    ordersProcessed,
    skippedRefunded: 0,
    fourPackTotal,
    sixPackTotal,
    totalBreads,
    primaryDate,
    uniquePickupTimes,
    unmatchedFlavors: Array.from(unmatchedSet),
  };
}

/**
 * Groups positioned pdf.js text items within a column into visual top-to-bottom text lines.
 */
function groupItemsIntoLines(items, yTolerance = 4.5) {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const rows = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow.y - item.y) <= yTolerance) {
      lastRow.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  return rows.map((r) => {
    r.items.sort((a, b) => a.x - b.x);
    return r.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
  });
}

/**
 * Extracts ordered ticket lines from a PDF File / ArrayBuffer using pdf.js,
 * automatically detecting 2-column Hotplate ticket sheets vs 1-column receipts.
 */
export async function parseHotplatePdfFile(arrayBuffer, flavors = [], fallbackDateTime = '') {
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const allOrderedLines = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const midX = viewport.width / 2;
    const content = await page.getTextContent();

    const items = content.items
      .filter((it) => typeof it.str === 'string' && it.str.trim() !== '')
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
      }));

    const leftItems = items.filter((it) => it.x < midX);
    const rightItems = items.filter((it) => it.x >= midX);

    const leftHasOrder = leftItems.some((it) => /^#\d{3,}\b/.test(it.str.trim()));
    const rightHasOrder = rightItems.some((it) => /^#\d{3,}\b/.test(it.str.trim()));

    if (leftHasOrder && rightHasOrder) {
      // Standard 2-column Hotplate order ticket grid
      allOrderedLines.push(...groupItemsIntoLines(leftItems));
      allOrderedLines.push(...groupItemsIntoLines(rightItems));
    } else {
      allOrderedLines.push(...groupItemsIntoLines(items));
    }
  }

  return parseHotplateTicketLines(allOrderedLines, flavors, fallbackDateTime);
}
