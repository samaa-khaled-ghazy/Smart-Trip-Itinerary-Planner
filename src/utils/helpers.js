/**
 * Pure helpers: ids, time & money formatting, budget rollups, filter helpers.
 * Nothing in here touches React or browser storage so it can be reused by the
 * reducer, components, MSW handlers and the Node seeding script.
 */

/* ------------------------------------------------------------------ ids -- */

/** RFC 4122 UUID v4. Uses the native generator when available. */
export function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback (older browsers / non-secure contexts): still a valid v4 layout.
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/* ------------------------------------------------------------- currency -- */

/** All costs are stored in the base currency (Egyptian pound). */
export const BASE_CURRENCY = 'EGP';

/** Display currencies. `rate` = how many L.E. one unit of the currency costs. */
export const CURRENCIES = {
  EGP: { code: 'EGP', label: 'L.E.', name: 'Egyptian pound', rate: 1 },
  USD: { code: 'USD', label: 'USD', name: 'US dollar', rate: 48.5 },
  EUR: { code: 'EUR', label: 'EUR', name: 'Euro', rate: 52.75 },
};

export function convertFromBase(amount, currency = BASE_CURRENCY) {
  const rate = CURRENCIES[currency]?.rate ?? 1;
  return (Number(amount) || 0) / rate;
}

const moneyFormatters = new Map();
function getFormatter(currency) {
  if (!moneyFormatters.has(currency)) {
    moneyFormatters.set(
      currency,
      new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    );
  }
  return moneyFormatters.get(currency);
}

/** Formats a base-currency amount in the active display currency. */
export function formatMoney(amountInBase, currency = BASE_CURRENCY) {
  const value = convertFromBase(amountInBase, currency);
  const n = getFormatter(currency).format(value);
  if (currency === 'USD') return `$${n}`;
  if (currency === 'EUR') return `€${n}`;
  return `${n} L.E.`;
}

/* ----------------------------------------------------------------- time -- */

export const OVERPACKED_MINUTES = 12 * 60; // 720

/** 90 -> "1h 30m", 45 -> "45m", 0 -> "0m" */
export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  if (rest === 0) return `${h}h`;
  return `${h}h ${rest}m`;
}

/** Long form used for screen readers: "1 hour 30 minutes". */
export function formatDurationLong(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const parts = [];
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (rest || !h) parts.push(`${rest} minute${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
}

export function formatRelativeTime(iso) {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 10_000) return 'just now';
  if (diff < 60_000) return `${Math.round(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/* --------------------------------------------------------- categories -- */

export const CATEGORY_TAGS = ['Transit', 'Food', 'Sightseeing', 'Hotel', 'Activity', 'Shopping'];

/** Tailwind classes per tag — every pair is WCAG AA (>= 4.5:1) in both themes. */
export const TAG_STYLES = {
  Transit: 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100',
  Food: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100',
  Sightseeing: 'bg-violet-100 text-violet-900 dark:bg-violet-900/50 dark:text-violet-100',
  Hotel: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100',
  Activity: 'bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100',
  Shopping: 'bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-100',
};

export const TAG_DOTS = {
  Transit: 'bg-sky-500',
  Food: 'bg-amber-500',
  Sightseeing: 'bg-violet-500',
  Hotel: 'bg-emerald-500',
  Activity: 'bg-rose-500',
  Shopping: 'bg-orange-500',
};

export const tagStyle = (tag) =>
  TAG_STYLES[tag] ?? 'bg-stone-200 text-stone-900 dark:bg-slate-700 dark:text-slate-100';

/* ------------------------------------------------------------ rollups -- */

/** Total scheduled duration / cost of one column (ignores filters on purpose). */
export function computeColumnTotals(column, activities) {
  let duration = 0;
  let cost = 0;
  for (const id of column.activityIds) {
    const a = activities[id];
    if (!a) continue;
    duration += Number(a.duration) || 0;
    cost += Number(a.cost) || 0;
  }
  return {
    duration,
    cost,
    count: column.activityIds.length,
    overpacked: duration > OVERPACKED_MINUTES,
  };
}

/** Trip-wide totals across visible (non-archived) day columns. */
export function computeTripTotals(data) {
  let cost = 0;
  let duration = 0;
  let count = 0;
  for (const colId of data.trip.columnOrder) {
    const col = data.columns[colId];
    if (!col || col.archived) continue;
    const t = computeColumnTotals(col, data.activities);
    cost += t.cost;
    duration += t.duration;
    count += t.count;
  }
  const budget = Number(data.trip.budget) || 0;
  return {
    cost,
    duration,
    count,
    budget,
    remaining: budget - cost,
    ratio: budget > 0 ? cost / budget : 0,
    overBudget: budget > 0 && cost > budget,
  };
}

/* ------------------------------------------------------------ filters -- */

export const EMPTY_FILTERS = Object.freeze({ q: '', tags: [] });

export function hasActiveFilters(filters) {
  return Boolean(filters.q.trim()) || filters.tags.length > 0;
}

/** Card matches when it contains the query AND has at least one selected tag. */
export function matchesFilters(activity, filters) {
  if (filters.tags.length && !activity.tags.some((t) => filters.tags.includes(t))) return false;
  const q = filters.q.trim().toLowerCase();
  if (!q) return true;
  return (
    activity.title.toLowerCase().includes(q) ||
    activity.notes.toLowerCase().includes(q) ||
    activity.tags.some((t) => t.toLowerCase().includes(q))
  );
}

/** `?tag=Food&tag=Hotel&q=museum` -> { q: 'museum', tags: ['Food','Hotel'] } */
export function parseFiltersFromSearch(search) {
  const params = new URLSearchParams(search);
  const tags = params
    .getAll('tag')
    .flatMap((t) => t.split(','))
    .map((t) => t.trim())
    .filter(Boolean);
  return { q: params.get('q') ?? '', tags: [...new Set(tags)] };
}

/** Writes the filters into an existing query string, keeping unrelated params. */
export function filtersToSearch(filters, currentSearch = '') {
  const params = new URLSearchParams(currentSearch);
  params.delete('q');
  params.delete('tag');
  if (filters.q.trim()) params.set('q', filters.q);
  filters.tags.forEach((t) => params.append('tag', t));
  const s = params.toString();
  return s ? `?${s}` : '';
}

/**
 * When a column is filtered, the drop index refers to the *visible* list.
 * Convert it to an index in the full `activityIds` array.
 */
export function mapVisibleIndexToFull(fullIds, visibleIds, visibleIndex) {
  if (visibleIds.length === fullIds.length) return visibleIndex;
  if (visibleIndex < visibleIds.length) return fullIds.indexOf(visibleIds[visibleIndex]);
  if (visibleIds.length === 0) return fullIds.length;
  return fullIds.indexOf(visibleIds[visibleIds.length - 1]) + 1;
}

/** Moves an item inside an array, returning a new array. */
export function moveInArray(list, from, to) {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/* ---------------------------------------------------------------- sync -- */

const META_KEYS = new Set(['version', 'lastModifiedAt']);

/** True when two entity copies hold the same user data (ignores sync metadata). */
export function sameContent(a, b) {
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (META_KEYS.has(k)) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false;
  }
  return true;
}

/* ---------------------------------------------------------------- misc -- */

/** True if keyboard shortcuts should be ignored because the user is typing. */
export function isEditableTarget(el) {
  if (!el || !(el instanceof Element)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color'].includes(type);
  }
  return false;
}

export const isMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

export function pluralize(n, word, plural = `${word}s`) {
  return `${n} ${n === 1 ? word : plural}`;
}

/** Fixed row height used by the card list + custom windowing (px, incl. gap). */
export const CARD_ROW_HEIGHT = 118;
export const VIRTUALIZE_THRESHOLD = 30;
