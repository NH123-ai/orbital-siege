import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const state = () => page.evaluate(() => window.__ORBITAL_SIEGE__.getState());

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

let s = await state();
assert.deepEqual(s.fleetConfig, { playerCount: 4, enemyCount: 4 });
assert.equal(s.entities.length, 8);
console.log('PASS: default roster 4 V 4');

// The focused config button opens with Enter, and the modal blocks the
// global Enter-to-start shortcut.
await page.focus('#fleetConfigBtn');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
assert.equal(await page.evaluate(() => window.__ORBITAL_GAME__.configOpen), true);
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
s = await state();
assert.equal(s.mode, 'intro', 'Enter inside config does not start the battle');
assert.equal(await page.evaluate(() => window.__ORBITAL_GAME__.configOpen), false);
console.log('PASS: config modal blocks start shortcut');

// Asymmetric 6 V 3 roster, applied into the live 3D preview.
await page.click('#fleetConfigBtn');
await page.waitForTimeout(200);
await page.click('#playerPlusBtn');
await page.click('#playerPlusBtn');
await page.click('#enemyMinusBtn');
await page.click('#fleetApplyBtn');
await page.waitForTimeout(500);
s = await state();
assert.deepEqual(s.fleetConfig, { playerCount: 6, enemyCount: 3 });
assert.equal(s.playerCount, 6);
assert.equal(s.enemyCount, 3);
assert.equal(s.entities.length, 9);
assert.equal(await page.locator('#fleetConfigSummary').textContent(), '06 V 03');
assert.equal(await page.locator('#fleetNodes i').count(), 9);
assert.ok((await page.locator('#missionProgressLabel').textContent()).includes('0 / 3'));
console.log('PASS: asymmetric roster applied and preview rebuilt');

await page.click('#startBtn');
await page.waitForTimeout(400);
s = await state();
assert.equal(s.mode, 'overview');
assert.equal(s.playerCount, 6);
assert.equal(s.enemyCount, 3);
await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  g.nextAttackAt = 9999;
  window.__ORBITAL_SIEGE__.enterFpv('aegis-06');
  if (g.entering) g.entering.start = g.time - 10;
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'fpv', null, { timeout: 15000 });
assert.equal((await state()).piloted, 'aegis-06');
console.log('PASS: newly added AEGIS-06 is selectable and pilotable');
await page.evaluate(() => window.__ORBITAL_SIEGE__.exitFpv());
await page.waitForTimeout(500);

// Reload keeps the saved roster.
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(800);
s = await state();
assert.deepEqual(s.fleetConfig, { playerCount: 6, enemyCount: 3 });
assert.equal(s.entities.length, 9);
console.log('PASS: roster persists across reload');

// 1 V 1 duel: one hostile, capture it, victory.
await page.click('#fleetConfigBtn');
await page.waitForTimeout(200);
await page.click('[data-fleet-preset="1:1"]');
await page.click('#fleetApplyBtn');
await page.waitForTimeout(400);
await page.click('#startBtn');
await page.waitForTimeout(300);
s = await state();
assert.deepEqual(s.fleetConfig, { playerCount: 1, enemyCount: 1 });
assert.equal(s.entities.length, 2);
await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  g.nextAttackAt = 9999;
  window.__ORBITAL_SIEGE__.enterFpv('aegis-01');
  if (g.entering) g.entering.start = g.time - 10;
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'fpv', null, { timeout: 15000 });
await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  const enemy = g.entities.find((e) => e.id === 'wraith-01');
  g.paralyzeEntity(enemy, { cancelAttack: false });
  enemy.paralyzedUntil = g.time + 100;
  window.__ORBITAL_SIEGE__.aimAt('wraith-01');
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().capture.target === 'wraith-01', null, { timeout: 8000 });
await page.evaluate(() => { window.__ORBITAL_GAME__.capture.cycleStart = window.__ORBITAL_GAME__.time - 2.04; });
await page.waitForTimeout(100);
await page.keyboard.press('Space');
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'victory', null, { timeout: 10000 });
assert.equal(await page.locator('#victoryCaptured').textContent(), '1 / 1');
assert.equal(await page.evaluate(() => document.querySelector('#victory').classList.contains('is-visible')), true);
console.log('PASS: 1 V 1 capture triggers dynamic victory');

await page.waitForTimeout(1100);
await page.click('#reconfigureBtn');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(600);
s = await state();
assert.equal(s.mode, 'intro');
assert.deepEqual(s.fleetConfig, { playerCount: 1, enemyCount: 1 });
console.log('PASS: victory reconfigure returns to intro with saved roster');

console.log('errors:', errors);
assert.deepEqual(errors, []);
await browser.close();
console.log('ALL FLEET TESTS PASS');
