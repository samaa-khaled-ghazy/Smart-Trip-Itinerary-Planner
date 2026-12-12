#!/usr/bin/env node
/**
 * axe-core WCAG 2.1 AA audit of the running app across its key UI states.
 *
 *   npm run build && npm run preview          # in one terminal
 *   npm run audit:a11y                         # in another
 *
 * Env: APP_URL (default http://localhost:4173), CHROME_PATH (optional —
 * otherwise Playwright's bundled Chromium / installed Chrome channel is used).
 * Writes docs/a11y/axe-report.json + docs/a11y/axe-report.md and exits 1 if any
 * critical or serious violation is found.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

const URL_ = process.env.APP_URL || 'http://localhost:4173/';
const OUT = 'docs/a11y';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

const launchOpts = process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] }
  : { channel: 'chrome' };
const browser = await chromium.launch(launchOpts).catch(() => chromium.launch());
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
});
const page = await context.newPage();

const results = [];
async function audit(name, include) {
  await page.waitForTimeout(500); // let transitions settle before measuring contrast
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (include) builder = builder.include(include);
  const r = await builder.analyze();
  results.push({
    state: name,
    violations: r.violations,
    passes: r.passes.length,
    incomplete: r.incomplete.length,
  });
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`${name.padEnd(22)} violations: ${r.violations.length}  passes: ${r.passes.length}`);
}

mkdirSync(OUT, { recursive: true });
await page.goto(URL_);
await page.evaluate(() => localStorage.setItem('stp:theme', 'light'));
await page.reload();
await page.waitForSelector('[data-activity-id]');
await page.waitForTimeout(800);
await audit('01-board-light');

await page
  .getByRole('button', { name: /^Edit /i })
  .first()
  .click();
await page.waitForSelector('[role=dialog]');
await audit('02-edit-modal', '[role=dialog]');
await page.keyboard.press('Escape');

await page.locator('[data-card-focus]').first().click();
await page.waitForSelector('[role=dialog]');
await audit('03-view-modal', '[role=dialog]');
await page.keyboard.press('Escape');

await page
  .getByRole('button', { name: /^Delete /i })
  .first()
  .click();
await page.waitForSelector('[role=alertdialog]');
await audit('04-confirm-dialog', '[role=alertdialog]');
await page.keyboard.press('Escape');

await page.getByRole('button', { name: /Dev tools/ }).click();
await page.getByLabel('Failure injection').selectOption('409-once');
await page
  .getByRole('button', { name: /^Edit /i })
  .first()
  .click();
await page.getByLabel('Title').fill('Audit conflict');
await page.getByRole('button', { name: 'Save changes' }).click();
await page.waitForSelector('text=Sync conflict', { timeout: 10000 });
await page.waitForTimeout(400);
await audit('05-conflict-modal', '[role=dialog]');
await page.getByRole('button', { name: 'Keep My Version' }).click();
await page.getByRole('button', { name: /Dev tools/ }).click();

await page.getByRole('button', { name: /Switch to dark/ }).click();
await page.waitForTimeout(400);
await audit('06-board-dark');

await page.getByRole('button', { name: 'Food', exact: true }).click();
await page.getByLabel('Search activities').fill('zzz-no-match');
await page.waitForTimeout(700);
await audit('07-empty-filter-dark');

await browser.close();

const blocking = results.flatMap((r) =>
  r.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => ({ ...v, state: r.state })),
);
writeFileSync(
  `${OUT}/axe-report.json`,
  JSON.stringify({ url: URL_, date: new Date().toISOString(), tags: TAGS, results }, null, 2),
);

const lines = [
  '# axe-core accessibility audit',
  '',
  `- **Date:** ${new Date().toISOString()}`,
  `- **URL:** ${URL_}`,
  `- **Engine:** axe-core via @axe-core/playwright · rules: ${TAGS.join(', ')}`,
  `- **Critical / serious violations:** **${blocking.length}**`,
  '',
  '| UI state | Violations (all impacts) | Critical | Serious | Moderate | Minor | Passed rules |',
  '|---|---|---|---|---|---|---|',
  ...results.map((r) => {
    const c = (lvl) => r.violations.filter((v) => v.impact === lvl).length;
    return `| ${r.state} | ${r.violations.length} | ${c('critical')} | ${c('serious')} | ${c('moderate')} | ${c('minor')} | ${r.passes} |`;
  }),
  '',
  ...results.flatMap((r) =>
    r.violations.length
      ? [
          `## ${r.state}`,
          ...r.violations.map(
            (v) => `- **${v.id}** (${v.impact}): ${v.help} — ${v.nodes.length} node(s)`,
          ),
          '',
        ]
      : [],
  ),
  'Screenshots of every audited state are next to this file.',
];
writeFileSync(`${OUT}/axe-report.md`, lines.join('\n') + '\n');
console.log(`\nCritical/serious: ${blocking.length} → ${OUT}/axe-report.md`);
process.exit(blocking.length ? 1 : 0);
