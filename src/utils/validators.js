import { CATEGORY_TAGS } from './helpers.js';

export const LIMITS = {
  titleMax: 80,
  notesMax: 500,
  durationMax: 24 * 60,
  costMax: 10_000_000,
  columnTitleMax: 40,
  tripNameMax: 60,
};

/**
 * Validates the activity form. Returns `{ valid, errors, value }` where `value`
 * is the normalised activity payload (numbers parsed, strings trimmed).
 */
export function validateActivity(input) {
  const errors = {};
  const title = String(input.title ?? '').trim();
  const notes = String(input.notes ?? '').trim();
  const duration = Number(input.duration);
  const cost = Number(input.cost);
  const tags = Array.isArray(input.tags) ? input.tags.filter((t) => CATEGORY_TAGS.includes(t)) : [];

  if (!title) errors.title = 'Title is required.';
  else if (title.length > LIMITS.titleMax)
    errors.title = `Title must be ${LIMITS.titleMax} characters or fewer.`;

  if (notes.length > LIMITS.notesMax)
    errors.notes = `Notes must be ${LIMITS.notesMax} characters or fewer.`;

  if (input.duration === '' || input.duration === null || Number.isNaN(duration))
    errors.duration = 'Duration is required (in minutes).';
  else if (!Number.isInteger(duration) || duration < 0)
    errors.duration = 'Duration must be a whole number of minutes (0 or more).';
  else if (duration > LIMITS.durationMax)
    errors.duration = 'A single activity cannot exceed 24 hours.';

  if (input.cost === '' || input.cost === null || Number.isNaN(cost))
    errors.cost = 'Estimated cost is required (use 0 for free).';
  else if (cost < 0) errors.cost = 'Cost cannot be negative.';
  else if (cost > LIMITS.costMax) errors.cost = 'Cost is unrealistically high.';
  else if (!/^\d+(\.\d{1,2})?$/.test(String(input.cost).trim()))
    errors.cost = 'Use at most two decimal places (e.g. 450.00).';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: {
      title,
      notes,
      duration: Number.isNaN(duration) ? 0 : duration,
      cost: Number.isNaN(cost) ? 0 : Math.round(cost * 100) / 100,
      tags,
    },
  };
}

export function validateColumnTitle(raw) {
  const title = String(raw ?? '').trim();
  if (!title) return 'Day name cannot be empty.';
  if (title.length > LIMITS.columnTitleMax)
    return `Day name must be ${LIMITS.columnTitleMax} characters or fewer.`;
  return null;
}

export function validateTripName(raw) {
  const name = String(raw ?? '').trim();
  if (!name) return 'Trip name cannot be empty.';
  if (name.length > LIMITS.tripNameMax)
    return `Trip name must be ${LIMITS.tripNameMax} characters or fewer.`;
  return null;
}

export function validateBudget(raw) {
  const n = Number(raw);
  if (raw === '' || Number.isNaN(n)) return 'Budget must be a number.';
  if (n < 0) return 'Budget cannot be negative.';
  if (n > LIMITS.costMax) return 'Budget is unrealistically high.';
  return null;
}

/** Structural check used when hydrating from storage — rejects corrupt data. */
export function isValidTripData(data) {
  return Boolean(
    data &&
    typeof data === 'object' &&
    data.trip &&
    Array.isArray(data.trip.columnOrder) &&
    data.columns &&
    typeof data.columns === 'object' &&
    data.activities &&
    typeof data.activities === 'object',
  );
}
