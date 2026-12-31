// RFC-4180 CSV parser and Hotplate order-export importer for twenty2 Salt Bread Bake Planner.
// Parses Hotplate order CSVs into individual 4-pack and 6-pack boxes with customer names,
// order numbers, notes, and PST pickup times.

import { createBox } from '../data/defaults.js';

/**
 * Parses RFC-4180 CSV text (handling UTF-8 BOM, quoted commas, escaped quotes, CRLF/LF).
 */
export function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function parseCurrency(val) {
  const num = Number(String(val || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

/**
 * Parses US date ("12/31/2026" or "2026-12-31") + time ("5:00 PM" or "17:00")
 * into datetime-local format ("2026-12-31T17:00").
 */
export function parseCsvDateTime(dateStr, timeStr, fallbackDateTime) {
  const dRaw = String(dateStr || '').trim();
  const tRaw = String(timeStr || '').trim();

  let y, m, d;
  const slashMatch = dRaw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  const isoMatch = dRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (slashMatch) {
    m = Number(slashMatch[1]);
    d = Number(slashMatch[2]);
    y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
  } else if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
  }

  let hh = 17;
  let mm = 0;
  const ampmMatch = tRaw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  const h24Match = tRaw.match(/^(\d{1,2}):(\d{2})$/);

  if (ampmMatch) {
    hh = Number(ampmMatch[1]);
    mm = Number(ampmMatch[2] || 0);
    const mer = ampmMatch[3].toUpperCase();
    if (mer === 'PM' && hh < 12) hh += 12;
    if (mer === 'AM' && hh === 12) hh = 0;
  } else if (h24Match) {
    hh = Number(h24Match[1]);
    mm = Number(h24Match[2]);
  }

  const pad = (n) => String(n).padStart(2, '0');
  if (y && m && d) {
    return `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}`;
  }
  return fallbackDateTime || '';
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
 * Parses a Hotplate (or compatible) order CSV into individual 4-pack and 6-pack box records.
 */
export function parseOrdersCsv(csvText, flavors = [], fallbackDateTime = '') {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV appears empty or missing order rows.');
  }

  const headers = rows[0].map((h) => h.trim());
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const findCol = (candidates) => {
    for (const c of candidates) {
      const idx = lowerHeaders.indexOf(c);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const orderNumIdx = findCol(['order number', 'order #', 'order id', 'order']);
  const notesIdx = findCol(['order notes', 'notes', 'note']);
  const custNameIdx = findCol(['customer name', 'name', 'customer']);
  const nicknameIdx = findCol(['customer nickname', 'nickname']);
  const dateFulfilledIdx = findCol(['date fulfilled', 'pickup date', 'fulfillment date', 'date']);
  const timeFulfilledIdx = findCol(['time fulfilled', 'pickup time', 'fulfillment time', 'time']);
  const revenueIdx = findCol(['total revenue', 'subtotal', 'total']);
  const refundIdx = findCol(['refund total', 'refunded']);
  const canceledIdx = findCol(['canceled payments', 'cancelled payments']);

  // Detect 4-pack and 6-pack box columns dynamically
  const fourPackCols = [];
  const sixPackCols = [];
  const flavorCols = [];

  const flavorByLower = new Map(flavors.map((f) => [f.name.trim().toLowerCase(), f]));

  headers.forEach((h, idx) => {
    const lh = h.toLowerCase();
    if (/(^|\b|\()4\s*[-]?\s*(pack|pk|bread|box)/i.test(lh) || /\(\s*4\s*\)/.test(lh)) {
      fourPackCols.push(idx);
    } else if (/(^|\b|\()6\s*[-]?\s*(pack|pk|bread|box)/i.test(lh) || /\(\s*6\s*\)/.test(lh)) {
      sixPackCols.push(idx);
    } else if (flavorByLower.has(lh)) {
      flavorCols.push({ idx, flavorId: flavorByLower.get(lh).id });
    }
  });

  if (fourPackCols.length === 0 && sixPackCols.length === 0) {
    throw new Error(
      'Could not find 4-pack or 6-pack columns in CSV (expected headers like "build your own (4 pack)" or "build your own box (6 pack)").'
    );
  }

  const boxes = [];
  let ordersProcessed = 0;
  let skippedRefunded = 0;
  let fourPackTotal = 0;
  let sixPackTotal = 0;
  const dateCounts = new Map();

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const orderNum = orderNumIdx >= 0 ? (cells[orderNumIdx] || '').trim() : '';
    const notes = notesIdx >= 0 ? (cells[notesIdx] || '').trim() : '';
    const rawName =
      (custNameIdx >= 0 ? (cells[custNameIdx] || '').trim() : '') ||
      (nicknameIdx >= 0 ? (cells[nicknameIdx] || '').trim() : '') ||
      orderNum ||
      `Order ${r}`;
    const customerName = titleCaseIfLower(rawName);

    // Skip fully refunded / canceled orders
    const rev = revenueIdx >= 0 ? parseCurrency(cells[revenueIdx]) : 0;
    const refund = refundIdx >= 0 ? parseCurrency(cells[refundIdx]) : 0;
    const canceled = canceledIdx >= 0 ? parseCurrency(cells[canceledIdx]) : 0;
    if (rev > 0 && (refund >= rev || canceled >= rev)) {
      skippedRefunded += 1;
      continue;
    }

    const pickupTime = parseCsvDateTime(
      dateFulfilledIdx >= 0 ? cells[dateFulfilledIdx] : '',
      timeFulfilledIdx >= 0 ? cells[timeFulfilledIdx] : '',
      fallbackDateTime
    );

    const fourQty = fourPackCols.reduce((sum, ci) => sum + Math.max(0, Math.floor(Number(cells[ci]) || 0)), 0);
    const sixQty = sixPackCols.reduce((sum, ci) => sum + Math.max(0, Math.floor(Number(cells[ci]) || 0)), 0);
    const orderBoxTotal = fourQty + sixQty;

    if (orderBoxTotal <= 0) continue;

    ordersProcessed += 1;
    fourPackTotal += fourQty;
    sixPackTotal += sixQty;

    const datePart = pickupTime.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
      dateCounts.set(datePart, (dateCounts.get(datePart) || 0) + orderBoxTotal);
    }

    // Optional flavor pre-fill if CSV includes individual flavor columns & 1 box in order
    const rowItems = {};
    if (flavorCols.length > 0 && orderBoxTotal === 1) {
      for (const fc of flavorCols) {
        const q = Math.max(0, Math.floor(Number(cells[fc.idx]) || 0));
        if (q > 0) rowItems[fc.flavorId] = (rowItems[fc.flavorId] || 0) + q;
      }
    }

    const sizesForOrder = [...Array(sixQty).fill(6), ...Array(fourQty).fill(4)];
    sizesForOrder.forEach((sz, idxInOrder) => {
      const suffix = orderBoxTotal > 1 ? ` (${idxInOrder + 1}/${orderBoxTotal})` : '';
      const displayName = `${customerName}${suffix}`;
      boxes.push(
        createBox({
          id: `csv_${Date.now()}_${r}_${idxInOrder}`,
          name: displayName,
          orderNumber: orderNum,
          notes,
          size: sz,
          pickupTime,
          items: { ...rowItems },
        })
      );
    });
  }

  // Primary date (most common fulfillment date in the CSV)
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
    skippedRefunded,
    fourPackTotal,
    sixPackTotal,
    totalBreads,
    primaryDate,
    uniquePickupTimes,
  };
}
