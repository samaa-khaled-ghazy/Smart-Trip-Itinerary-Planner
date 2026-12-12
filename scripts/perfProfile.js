#!/usr/bin/env node
/**
 * Profiles the 520-activity dataset with React's <Profiler> (dev build) and
 * records a Chrome performance trace.
 *
 *   npm run dev            # in one terminal (Profiler timings need a dev build)
 *   node scripts/perfProfile.js
 *
 * Env: APP_URL (default http://localhost:5173/), CHROME_PATH (optional).
 * Writes docs/performance/{react-profile.json, chrome-trace.json, summary.json, *.png}
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const URL_ = process.env.APP_URL || 'http://localhost:5173/';
const OUT = 'docs/performance';
mkdirSync(OUT, { recursive: true });

const launchOpts = process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] }
  : { channel: 'chrome' };
const browser = await chromium.launch(launchOpts).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

await page.goto(URL_);
await page.waitForSelector('[data-activity-id]');
await page.getByRole('button', { name: /Dev tools/ }).click();
await page
  .getByLabel('Latency: 600 ms')
  .fill('0')
  .catch(() => {});
await page.getByRole('button', { name: 'Seed 520 activities' }).click();
await page.getByRole('alertdialog').getByRole('button', { name: 'Seed data' }).click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /Dev tools/ }).click();
await page.waitForTimeout(500);

const reset = () => page.evaluate(() => window.__stpProfiler.resetProfile());
const collect = () => page.evaluate(() => window.__stpProfiler.getProfileSamples());
const domCards = () => page.locator('[data-activity-id]').count();

function summarize(name, samples, extra = {}) {
  const board = samples.filter((s) => s.id === 'ItineraryBoard');
  const columns = samples.filter((s) => s.id.startsWith('DayColumn:'));
  const sum = (arr) => arr.reduce((t, s) => t + s.actualDuration, 0);
  return {
    scenario: name,
    boardCommits: board.length,
    boardTotalMs: +sum(board).toFixed(2),
    boardMaxCommitMs: +Math.max(0, ...board.map((s) => s.actualDuration)).toFixed(2),
    boardBaseDurationMs: +Math.max(0, ...board.map((s) => s.baseDuration)).toFixed(2),
    // A memo bail-out still fires onRender with ~0 ms; count only real work.
    columnsActuallyRendered: [
      ...new Set(columns.filter((s) => s.actualDuration > 0.05).map((s) => s.id)),
    ].length,
    columnsSkippedByMemo: [
      ...new Set(columns.filter((s) => s.actualDuration <= 0.05).map((s) => s.id)),
    ].filter((id) => !columns.some((s) => s.id === id && s.actualDuration > 0.05)).length,
    ...extra,
  };
}

const scenarios = [];
const allSamples = {};

// 1. Initial state
scenarios.push({ scenario: 'after seeding', domCards: await domCards(), totalActivities: 520 });

// 2. Single card edit
await reset();
await page
  .getByRole('button', { name: /^Edit /i })
  .nth(2)
  .click();
await page.getByLabel('Title').fill('Edited during profiling');
await page.getByRole('button', { name: 'Save changes' }).click();
await page.waitForTimeout(600);
allSamples.singleEdit = await collect();
scenarios.push(summarize('single-card edit', allSamples.singleEdit));

// 3. Filter typing (Chrome trace recorded here)
await reset();
await browser.startTracing(page, { path: `${OUT}/chrome-trace.json`, screenshots: true });
await page.getByLabel('Search activities').pressSequentially('lunch', { delay: 120 });
await page.waitForTimeout(800);
await browser.stopTracing();
allSamples.filterTyping = await collect();
scenarios.push(
  summarize('filter typing "lunch"', allSamples.filterTyping, { domCardsAfter: await domCards() }),
);
await page.screenshot({ path: `${OUT}/filtered-520.png` });
await page.getByLabel('Search activities').fill('');
await page.waitForTimeout(600);

// 4. Cross-column drag & drop
await reset();
const cols = page.locator('section[data-column-id]');
await cols
  .nth(1)
  .locator('article')
  .first()
  .dragTo(cols.nth(2).locator('ul'), { targetPosition: { x: 60, y: 10 } });
await page.waitForTimeout(600);
allSamples.drag = await collect();
scenarios.push(summarize('cross-column drag', allSamples.drag));

// 5. Scrolling a virtualized column
await reset();
const scroller = page.locator('[data-column-scroll]').nth(3);
for (let i = 1; i <= 20; i += 1) {
  await scroller.evaluate((el, y) => (el.scrollTop = y), i * 150);
  await page.waitForTimeout(30);
}
allSamples.scroll = await collect();
scenarios.push(
  summarize('scroll windowed column (20 steps)', allSamples.scroll, {
    domCardsAfter: await domCards(),
  }),
);

await page.screenshot({ path: `${OUT}/seeded-520.png` });
await browser.close();

writeFileSync(
  `${OUT}/react-profile.json`,
  JSON.stringify({ url: URL_, date: new Date().toISOString(), samples: allSamples }, null, 2),
);
writeFileSync(`${OUT}/summary.json`, JSON.stringify(scenarios, null, 2));
console.table(scenarios);
