/**
 * Parses ISO dates ("2026-12-14"), human dates ("2 Dec 2026", "5 Dec 2026, 11:24:18 AM"),
 * or numeric timestamps into epoch milliseconds for reliable newest-first sorting.
 */
export function parseFlexibleDateMs(
  dateInput?: string | number | null,
  fallbackMs = 0
): number {
  if (typeof dateInput === 'number' && Number.isFinite(dateInput)) {
    return dateInput;
  }
  if (!dateInput || typeof dateInput !== 'string') {
    return fallbackMs;
  }
  const trimmed = dateInput.trim();
  if (!trimmed) return fallbackMs;

  // Pure YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isNaN(ms) ? fallbackMs : ms;
  }

  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) {
    return direct;
  }

  // Fallback for locale strings like "13 Dec 2026, 01:24:18 pm"
  const normalized = trimmed.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  const retry = Date.parse(normalized);
  return Number.isNaN(retry) ? fallbackMs : retry;
}

export function sortByDateDesc<T>(
  items: T[],
  getDate: (item: T) => string | number | null | undefined
): T[] {
  return [...items].sort((a, b) => {
    const msA = parseFlexibleDateMs(getDate(a), 0);
    const msB = parseFlexibleDateMs(getDate(b), 0);
    return msB - msA;
  });
}
