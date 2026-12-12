/**
 * Starter itinerary + a deterministic generator for the 500+ activity
 * performance dataset. Pure JS (no browser APIs) so `scripts/seedData.js`
 * can import it from Node as well.
 */
import { uuid } from './helpers.js';

function makeActivity(columnId, a, now) {
  return {
    id: uuid(),
    title: a.title,
    notes: a.notes ?? '',
    duration: a.duration,
    cost: a.cost,
    tags: a.tags,
    columnId,
    version: 1,
    createdAt: now,
    lastModifiedAt: now,
  };
}

function makeColumn(title, now) {
  return { id: uuid(), title, archived: false, activityIds: [], version: 1, lastModifiedAt: now };
}

function assemble(name, budget, days, now) {
  const columns = {};
  const activities = {};
  const columnOrder = [];
  for (const day of days) {
    const col = makeColumn(day.title, now);
    for (const a of day.items) {
      const act = makeActivity(col.id, a, now);
      activities[act.id] = act;
      col.activityIds.push(act.id);
    }
    columns[col.id] = col;
    columnOrder.push(col.id);
  }
  return {
    trip: { id: uuid(), name, budget, columnOrder, version: 1, lastModifiedAt: now },
    columns,
    activities,
  };
}

/** The small, hand-written itinerary every new user starts with. */
export function createStarterTrip(now = new Date().toISOString()) {
  return assemble(
    'Cairo & Luxor Getaway',
    25000,
    [
      {
        title: 'Unscheduled Ideas',
        items: [
          {
            title: 'Felucca ride at sunset',
            notes: 'Ask the hotel concierge for a trusted captain.',
            duration: 60,
            cost: 400,
            tags: ['Activity'],
          },
          {
            title: 'Khan el-Khalili souvenir hunt',
            notes: 'Bargain for lanterns and spices.',
            duration: 120,
            cost: 900,
            tags: ['Shopping'],
          },
        ],
      },
      {
        title: 'Day 1: Arrival',
        items: [
          {
            title: 'Airport transfer to Zamalek',
            notes: 'Driver waiting at Terminal 3 arrivals.',
            duration: 60,
            cost: 650,
            tags: ['Transit'],
          },
          {
            title: 'Check in — Nile-view hotel',
            notes: 'Early check-in requested.',
            duration: 30,
            cost: 6500,
            tags: ['Hotel'],
          },
          {
            title: 'Koshary lunch at Abou Tarek',
            notes: 'Cash only.',
            duration: 60,
            cost: 180,
            tags: ['Food'],
          },
          {
            title: 'Cairo Tower at golden hour',
            notes: '',
            duration: 90,
            cost: 350,
            tags: ['Sightseeing'],
          },
        ],
      },
      {
        title: 'Day 2: Giza & Museums',
        items: [
          {
            title: 'Pyramids of Giza & Sphinx',
            notes: 'Arrive at 8:00 to beat the heat and the crowds.',
            duration: 240,
            cost: 1400,
            tags: ['Sightseeing'],
          },
          {
            title: 'Grand Egyptian Museum',
            notes: 'Book timed tickets online. Tutankhamun galleries first.',
            duration: 210,
            cost: 1700,
            tags: ['Sightseeing'],
          },
          {
            title: 'Dinner cruise on the Nile',
            notes: 'Tanoura show included.',
            duration: 150,
            cost: 2200,
            tags: ['Food', 'Activity'],
          },
        ],
      },
      {
        title: 'Day 3: Luxor',
        items: [
          {
            title: 'Morning flight CAI → LXR',
            notes: 'Gate closes 30 min before departure.',
            duration: 75,
            cost: 3200,
            tags: ['Transit'],
          },
          {
            title: 'Karnak Temple complex',
            notes: 'Hire a licensed Egyptologist at the gate.',
            duration: 180,
            cost: 900,
            tags: ['Sightseeing'],
          },
          {
            title: 'Luxor Temple by night',
            notes: '',
            duration: 90,
            cost: 600,
            tags: ['Sightseeing'],
          },
        ],
      },
    ],
    now,
  );
}

/* ------------------------------------------------- 500+ performance set -- */

const TEMPLATES = [
  ['Breakfast at', ['Food'], [30, 60], [80, 400]],
  ['Lunch at', ['Food'], [45, 90], [150, 800]],
  ['Dinner at', ['Food'], [60, 150], [300, 2500]],
  ['Coffee break at', ['Food'], [20, 45], [60, 200]],
  ['Guided tour of', ['Sightseeing'], [90, 240], [300, 2000]],
  ['Photo walk around', ['Sightseeing', 'Activity'], [45, 120], [0, 150]],
  ['Visit', ['Sightseeing'], [60, 180], [200, 1500]],
  ['Taxi to', ['Transit'], [15, 60], [80, 450]],
  ['Metro ride to', ['Transit'], [15, 45], [10, 30]],
  ['Train to', ['Transit'], [90, 600], [300, 2500]],
  ['Shopping at', ['Shopping'], [45, 150], [200, 3000]],
  ['Snorkelling near', ['Activity'], [120, 240], [600, 2400]],
  ['Hot-air balloon over', ['Activity', 'Sightseeing'], [180, 240], [3500, 6000]],
  ['Check in at hotel near', ['Hotel'], [20, 40], [2500, 9000]],
];

const PLACES = [
  'Khan el-Khalili',
  'Al-Azhar Park',
  'Coptic Cairo',
  'the Citadel',
  'Zamalek',
  'Downtown Cairo',
  'Saqqara',
  'Dahshur',
  'Karnak',
  'the Valley of the Kings',
  'Hatshepsut Temple',
  'Aswan Corniche',
  'Philae Temple',
  'Nubian Village',
  'Abu Simbel',
  'Alexandria Corniche',
  'Bibliotheca Alexandrina',
  'Siwa Oasis',
  'Dahab Blue Hole',
  'Mount Sinai',
  'Hurghada Marina',
  'El Gouna',
  'Fayoum Wadi El Rayan',
  'Sharm El Sheikh',
];

const NOTES = [
  'Bring cash for tips.',
  'Book tickets the day before.',
  'Wear comfortable shoes.',
  'Sunscreen and water!',
  'Great spot for photos.',
  'Recommended by a friend.',
  '',
  '',
];

/** Small deterministic PRNG so every seed run produces the same dataset. */
function mulberry32(seed) {
  let t = seed;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates `count` realistic activities spread across `dayCount` days plus an
 * "Unscheduled Ideas" column. Default: 520 activities over 9 columns, so every
 * column holds 50+ cards and is virtualized.
 */
export function generateSeedData({ count = 520, dayCount = 8, seed = 2026 } = {}) {
  const rand = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = ([min, max]) => min + Math.floor(rand() * (max - min + 1));
  const now = new Date().toISOString();

  const days = [{ title: 'Unscheduled Ideas', items: [] }];
  for (let d = 1; d <= dayCount; d += 1)
    days.push({ title: `Day ${d}: ${pick(PLACES)}`, items: [] });

  for (let i = 0; i < count; i += 1) {
    const [verb, tags, dur, cost] = pick(TEMPLATES);
    const duration = Math.round(between(dur) / 5) * 5;
    days[i % days.length].items.push({
      title: `${verb} ${pick(PLACES)}`,
      notes: pick(NOTES),
      duration,
      cost: Math.round(between(cost) / 10) * 10,
      tags,
    });
  }
  return assemble('Grand Egypt Tour (500+ seed)', 400000, days, now);
}
