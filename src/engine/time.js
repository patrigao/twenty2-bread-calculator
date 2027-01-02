// Pacific Time (America/Los_Angeles — PST/PDT) date & time utilities.
// Ensures all bake schedules, clocks, and saved timestamps render consistently in Pacific Time
// regardless of the viewing device's system timezone.

export const PACIFIC_TIMEZONE = 'America/Los_Angeles';

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

const clockFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const shortDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

const prettyDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const dateTimeWithTzFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZoneName: 'short',
});

const fullDateTimeWithTzFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TIMEZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZoneName: 'short',
});

export function getPacificParts(dateOrMs = Date.now()) {
  const dt = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  const parts = partsFormatter.formatToParts(dt);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const rawHour = Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute),
    tzName: map.timeZoneName || 'PST',
  };
}

/**
 * Parses a "YYYY-MM-DDTHH:mm" wall-clock string in Pacific Time into exact UTC epoch milliseconds.
 */
export function parsePacificDateTimeMs(str) {
  if (!str) return Date.now();
  const [datePart, timePart = '17:00'] = String(str).split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const targetAsUtc = Date.UTC(y || 2026, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);

  let guess = targetAsUtc + 8 * 60 * 60 * 1000;
  for (let i = 0; i < 2; i++) {
    const p = getPacificParts(guess);
    const shownAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    guess += targetAsUtc - shownAsUtc;
  }
  return guess;
}

export function getPacificDateKey(offsetDays = 0, baseMs = Date.now()) {
  const p = getPacificParts(baseMs);
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day + offsetDays, 12, 0, 0));
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function getDefaultPacificFinishDateTimeLocal(hour24 = 17, offsetDays = 0) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${getPacificDateKey(offsetDays)}T${pad(hour24)}:00`;
}

export function formatPacificClock(ms) {
  return clockFormatter.format(new Date(ms));
}

export function formatPacificShortDate(ms) {
  return shortDateFormatter.format(new Date(ms));
}

export function formatPacificPrettyDateKey(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) return dateKey || '';
  return prettyDateFormatter.format(new Date(parsePacificDateTimeMs(`${dateKey}T12:00`)));
}

export function formatPacificDateTimeWithTz(dateOrMs) {
  const dt = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  return dateTimeWithTzFormatter.format(dt);
}

export function formatPacificFullDateTimeWithTz(dateOrMs) {
  const dt = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  return fullDateTimeWithTzFormatter.format(dt);
}

export function getPacificTzLabel(ms = Date.now()) {
  return getPacificParts(ms).tzName;
}

export function getPacificDayOffsetLabel(ms, refFinishMs) {
  const p = getPacificParts(ms);
  const r = getPacificParts(refFinishMs);
  const pDay = Date.UTC(p.year, p.month - 1, p.day);
  const rDay = Date.UTC(r.year, r.month - 1, r.day);
  const diffDays = Math.round((pDay - rDay) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Bake day';
  if (diffDays === -1) return 'Day before';
  if (diffDays < -1) return `${Math.abs(diffDays)} days before`;
  if (diffDays === 1) return 'Next day';
  return `+${diffDays} days`;
}

/**
 * Splits a "YYYY-MM-DDTHH:mm" string into { date, time12 ("05:00"), meridiem ("AM"|"PM"), hour24, minute }.
 */
export function splitDateTimeForSmartInput(dateTimeStr) {
  const [rawDate, rawTime = '17:00'] = String(dateTimeStr || '').split('T');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getPacificDateKey(0);
  const [hRaw, mRaw] = rawTime.split(':').map(Number);
  const hour24 = Number.isFinite(hRaw) ? Math.min(23, Math.max(0, hRaw)) : 17;
  const minute = Number.isFinite(mRaw) ? Math.min(59, Math.max(0, mRaw)) : 0;
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date,
    time12: `${pad(h12)}:${pad(minute)}`,
    meridiem,
    hour24,
    minute,
  };
}

/**
 * Formats digits live as the user types (e.g. "0730" -> "07:30", "830" -> "8:30", "1030" -> "10:30")
 * without fighting explicit colons (e.g. "8:", "8:3", "8:30", "08:30 am").
 */
export function formatSmartTimeLive(raw) {
  const str = String(raw || '');
  // Preserve explicit a/p/am/pm suffix if the user types shorthand like "730a" or "8:30 pm"
  const suffixMatch = str.match(/(\s*[ap]m?)\s*$/i);
  const suffix = suffixMatch ? suffixMatch[1].toLowerCase() : '';
  const core = suffixMatch ? str.slice(0, suffixMatch.index) : str;

  if (core.includes(':')) {
    const colonIdx = core.indexOf(':');
    const hDigits = core.slice(0, colonIdx).replace(/[^0-9]/g, '');
    const mDigits = core.slice(colonIdx + 1).replace(/[^0-9]/g, '');
    // If user explicitly typed a colon and has <= 2 minute digits (e.g. "8:", "8:3", "8:30", "08:30"), preserve as-is!
    if (hDigits.length <= 2 && mDigits.length <= 2) {
      return `${hDigits}:${mDigits}${suffix}`;
    }
    // If user typed a 4th digit after auto-colon turned "103" into "1:03" -> "1:030", reflow to "10:30"
    const allDigits = (hDigits + mDigits).slice(0, 4);
    if (allDigits.length === 4) {
      return `${allDigits.slice(0, 2)}:${allDigits.slice(2)}${suffix}`;
    }
    return `${hDigits.slice(0, 2)}:${mDigits.slice(0, 2)}${suffix}`;
  }

  const digits = core.replace(/[^0-9]/g, '').slice(0, 4);
  if (digits.length <= 2) return digits + suffix;
  if (digits.length === 3) {
    // If starts with 0 (e.g. "073"), format as "07:3"; otherwise "8:30"
    return digits.startsWith('0')
      ? `${digits.slice(0, 2)}:${digits.slice(2)}${suffix}`
      : `${digits.slice(0, 1)}:${digits.slice(1)}${suffix}`;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2)}${suffix}`;
}

/**
 * Parses flexible free-type time input ("0730", "730", "07:30", "1730", "530p", "7a", "5")
 * into { hour24, minute, hhmm ("HH:mm") } or null if invalid.
 */
export function parseSmartTimeInput(rawText, currentMeridiem = 'PM') {
  const text = String(rawText || '').trim().toLowerCase();
  if (!text) return null;

  let explicitMer = null;
  if (/a(m)?$/.test(text)) explicitMer = 'AM';
  else if (/p(m)?$/.test(text)) explicitMer = 'PM';

  const core = text.replace(/\s*(am|pm|a|p)\s*$/i, '').trim();
  let h, m;

  if (core.includes(':')) {
    const [hStr, mStr = '0'] = core.split(':');
    if (!/^\d{1,2}$/.test(hStr) || !/^\d{1,2}$/.test(mStr)) return null;
    h = Number(hStr);
    m = Number(mStr);
  } else {
    const digits = core.replace(/[^0-9]/g, '');
    if (digits.length === 0 || digits.length > 4) return null;
    if (digits.length <= 2) {
      h = Number(digits);
      m = 0;
    } else if (digits.length === 3) {
      h = Number(digits.slice(0, 1));
      m = Number(digits.slice(1));
    } else {
      h = Number(digits.slice(0, 2));
      m = Number(digits.slice(2));
    }
  }

  if (!Number.isFinite(h) || !Number.isFinite(m) || m < 0 || m > 59 || h < 0 || h > 23) {
    return null;
  }

  let hour24;
  if (explicitMer) {
    if (h > 12) return null;
    if (explicitMer === 'AM') hour24 = h === 12 ? 0 : h;
    else hour24 = h === 12 ? 12 : h + 12;
  } else if (h === 0) {
    hour24 = 0;
  } else if (h >= 13) {
    // 24-hour input like "1730" or "1400"
    hour24 = h;
  } else {
    // 1..12 without AM/PM suffix -> keep current AM/PM toggle
    const mer = currentMeridiem === 'AM' ? 'AM' : 'PM';
    hour24 = mer === 'AM' ? (h === 12 ? 0 : h) : h === 12 ? 12 : h + 12;
  }

  const pad = (n) => String(n).padStart(2, '0');
  return {
    hour24,
    minute: m,
    hhmm: `${pad(hour24)}:${pad(m)}`,
  };
}

