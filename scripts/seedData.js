#!/usr/bin/env node
/**
 * Generates the 500+ activity performance dataset as public/seed-data.json.
 *
 *   npm run seed                 # 520 activities over 8 days + Unscheduled
 *   npm run seed -- 1000 12      # custom count / number of days
 *
 * Then open the app with  ?seed  (e.g. http://localhost:5173/?seed) — the app
 * loads the file and writes it into IndexedDB, replacing the current trip.
 * (The same generator also runs in-app: Dev tools → "Seed 520 activities".)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSeedData } from '../src/utils/seed.js';

const [count = 520, dayCount = 8] = process.argv.slice(2).map(Number);
const data = generateSeedData({ count, dayCount });

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(root, 'public', 'seed-data.json');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(data));

const perColumn = data.trip.columnOrder.map((id) => data.columns[id].activityIds.length);
console.log(
  `✔ Wrote ${Object.keys(data.activities).length} activities in ${perColumn.length} columns`,
);
console.log(`  cards per column: ${perColumn.join(', ')} (columns > 30 cards are virtualized)`);
console.log(`  → ${file}`);
console.log('  Open the app with ?seed to load it into IndexedDB.');
