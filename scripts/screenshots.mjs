import { launchBrowser } from './browser.mjs';
import fs from 'node:fs/promises';

await fs.mkdir('screenshots', { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
await page.screenshot({ path: 'screenshots/intro.png' });
await page.click('#fleetConfigBtn');
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/fleet-config.png' });
await page.click('#fleetCloseBtn');
await page.waitForTimeout(300);
await page.click('#startBtn');
await page.waitForTimeout(250);
await page.evaluate(() => { window.__ORBITAL_GAME__.nextAttackAt = 9999; });
await page.waitForTimeout(4200);
await page.screenshot({ path: 'screenshots/overview.png' });

await page.evaluate(() => window.__ORBITAL_SIEGE__.enterFpv('aegis-03'));
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'fpv', null, { timeout: 15000 });
await page.waitForTimeout(4200);
await page.screenshot({ path: 'screenshots/fpv.png' });

await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.piloted);
  window.__ORBITAL_SIEGE__.freezeTime(g.attack.startTime + 1.2);
});
await page.waitForTimeout(1000);
await page.screenshot({ path: 'screenshots/defense.png' });

await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  window.__ORBITAL_SIEGE__.freezeTime(g.attack.fireAt - 0.03);
});
await page.waitForTimeout(200);
await page.keyboard.press('Space');
await page.waitForTimeout(1400);

await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  g.attack = null;
  g.defense.active = false;
  g.defense.attack = null;
  g.nextAttackAt = 9999;
  const enemy = g.entities.find((e) => e.id === 'wraith-01');
  g.paralyzeEntity(enemy, { cancelAttack: false });
  enemy.paralyzedUntil = g.time + 100;
  window.__ORBITAL_SIEGE__.aimAt('wraith-01');
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().capture.target === 'wraith-01', null, { timeout: 8000 });
await page.evaluate(() => {
  const g = window.__ORBITAL_GAME__;
  window.__ORBITAL_SIEGE__.freezeTime(g.time);
  g.capture.cycleStart = g.time - 2.05;
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/capture.png' });

console.log('screenshots done; errors:', errors);
await browser.close();
