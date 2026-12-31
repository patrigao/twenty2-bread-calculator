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

export function getDefaultPacificFinishDateTimeLocal(hour24 = 17, offsetDays = 1) {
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
