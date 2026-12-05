import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173/';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const state = () => page.evaluate(() => window.__ORBITAL_SIEGE__.getState());
const evalGame = (fn, arg) => page.evaluate(fn, arg);

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await page.click('#startBtn');
await page.waitForTimeout(300);
await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  g.nextAttackAt = 9999;
  window.__ORBITAL_SIEGE__.enterFpv('aegis-03');
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'fpv', null, { timeout: 15000 });
await page.waitForTimeout(300);

const enemies = (await state()).entities.filter((e) => e.faction === 'enemy').map((e) => e.id);
for (const id of enemies) {
  await evalGame((enemyId) => window.__ORBITAL_SIEGE__.paralyze(enemyId, 100), id);
  await page.waitForTimeout(100);
  await evalGame((enemyId) => window.__ORBITAL_SIEGE__.aimAt(enemyId), id);
  await page.waitForFunction((enemyId) => window.__ORBITAL_SIEGE__.getState().capture.target === enemyId, id, { timeout: 8000 });
  let s = await state();
  await evalGame(() => { window.__ORBITAL_GAME__.capture.cycleStart = window.__ORBITAL_GAME__.time - 2.03; });
  await page.waitForTimeout(100);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  s = await state();
  assert.equal(s.entities.find((e) => e.id === id).faction, 'player', `${id} captured`);
  console.log(`captured ${id}, enemies left ${s.enemyCount}`);
}
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'victory', null, { timeout: 10000 });
const final = await state();
assert.equal(final.playerCount, 8);
assert.equal(final.enemyCount, 0);
assert.equal(final.stats.captured, 4);
const overlayVisible = await page.evaluate(() => document.querySelector('#victory').classList.contains('is-visible'));
assert.equal(overlayVisible, true, 'victory overlay visible');
console.log('PASS: all captured -> victory overlay', final.stats);
console.log('errors:', errors);
assert.deepEqual(errors, []);
await browser.close();
