import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173/';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack || err.message}`));

const state = () => page.evaluate(() => window.__ORBITAL_SIEGE__.getState());
const evalGame = (fn, arg) => page.evaluate(fn, arg);
async function waitForMode(mode, timeout = 20000) {
  await page.waitForFunction((m) => window.__ORBITAL_SIEGE__.getState().mode === m, mode, { timeout });
}

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
assert.equal((await state()).mode, 'intro');
await page.click('#startBtn');
await page.waitForTimeout(500);
assert.equal((await state()).mode, 'overview');
await evalGame(() => { window.__ORBITAL_GAME__.nextAttackAt = 9999; });

// Real selection click on a player satellite.
const aegisPos = await evalGame(() => window.__ORBITAL_SIEGE__.screenOf('aegis-03'));
await page.mouse.click(aegisPos.x, aegisPos.y);
await page.waitForTimeout(250);
assert.equal((await state()).selected, 'aegis-03', 'selection click works');

// Real RMB hold enters FPV.
await page.mouse.move(aegisPos.x, aegisPos.y);
await page.mouse.down({ button: 'right' });
await page.waitForFunction(
  () => ['entering', 'fpv'].includes(window.__ORBITAL_SIEGE__.getState().mode),
  null,
  { timeout: 25000 },
);
await page.mouse.up({ button: 'right' });
await waitForMode('fpv');
assert.equal((await state()).piloted, 'aegis-03');
console.log('PASS: RMB hold -> FPV');

// Aim and charge with held LMB. Advance game clock so the 3s charge completes.
const enemyId = 'wraith-01';
await page.mouse.move(640, 400);
await page.waitForTimeout(150);
await evalGame((id) => window.__ORBITAL_SIEGE__.aimAt(id), enemyId);
await page.waitForTimeout(250);
await page.mouse.down({ button: 'left' });
await page.waitForTimeout(200);
assert.equal((await state()).laser.charging, true, 'LMB starts charge');
await evalGame(() => window.__ORBITAL_SIEGE__.addTime(3.05));
await page.waitForTimeout(500);
await page.mouse.up({ button: 'left' });
let s = await state();
assert.equal(s.laser.charging, false, 'charge auto fires');
assert.ok(s.laser.cooldownRemaining > 1.5, 'laser cooldown started');
assert.equal(s.entities.find((e) => e.id === enemyId).paralyzed, true, 'enemy paralyzed');
console.log('PASS: 3s charge -> laser -> paralyze', s.laser.cooldownRemaining);

// Capture with the white ring at coincidence.
await evalGame(() => window.__ORBITAL_SIEGE__.setLaserReady());
await evalGame((id) => window.__ORBITAL_SIEGE__.aimAt(id), enemyId);
await page.waitForTimeout(250);
s = await state();
assert.equal(s.capture.target, enemyId, 'capture ring active on paralyzed target');
await evalGame(() => { window.__ORBITAL_GAME__.capture.cycleStart = window.__ORBITAL_GAME__.time - 2.06; });
await page.waitForTimeout(200);
await page.keyboard.press('Space');
await page.waitForTimeout(400);
s = await state();
assert.equal(s.entities.find((e) => e.id === enemyId).faction, 'player', 'capture changes ownership');
assert.equal(s.playerCount, 5);
console.log('PASS: capture ring -> Space -> ownership');

// Defense perfect counter.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.nextAttackAt = 9999;
  g.attack = null;
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.piloted);
  // Put the clock inside the perfect window.
  g.time = g.attack.fireAt - 0.04;
});
await page.waitForTimeout(120);
s = await state();
assert.ok(s.attack?.defenseActive, 'defense ring active for piloted lock');
await page.keyboard.press('Space');
await page.waitForTimeout(250);
s = await state();
assert.equal(s.attack, null, 'perfect counter cancels attack');
assert.equal(s.defense.counters, 1, 'counter counted');
assert.ok(s.defense.cooldownRemaining > 9, 'defense cooldown started at 10s');
assert.equal(s.piloted, 'aegis-03', 'still piloting after counter');
console.log('PASS: perfect counter, CD', s.defense.cooldownRemaining);

// Defense cooldown suppresses the ring.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.attack = null;
  g.startEnemyAttack(g.piloted);
});
await page.waitForTimeout(250);
s = await state();
assert.ok(s.attack, 'attack started');
assert.equal(s.attack.defenseActive, false, 'no defense while cooling down');
assert.equal(s.defense.active, false, 'defense UI inactive while cooling');
console.log('PASS: defense CD suppresses ring');

// Let the attack hit the piloted ship: forced exit + paralysis.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.time = g.attack.impactAt + 0.01;
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode !== 'fpv', null, { timeout: 8000 });
await page.waitForTimeout(200);
s = await state();
console.log('after hit state', s.mode, s.piloted, s.entities.find((e) => e.id === 'aegis-03').paralyzed);
assert.ok(['leaving', 'overview'].includes(s.mode), 'hit forces out of FPV');
assert.equal(s.piloted, null, 'piloted cleared after hit');
assert.equal(s.entities.find((e) => e.id === 'aegis-03').paralyzed, true, 'piloted ship paralyzed');
console.log('PASS: FPV hit -> forced exit + paralysis', s.mode);

// Short RMB exits FPV.
await waitForMode('overview');
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.entities.forEach((e) => { e.paralyzed = false; e.paralyzedUntil = 0; g.world.setParalyzed(e, false, 0); });
  g.time = Math.max(g.time, 1);
  g.selectEntity(g.entities.find((e) => e.id === 'aegis-03'));
  g.beginEnterFPV();
  if (g.entering) g.entering.start = g.time - 10;
});
await waitForMode('fpv');
await page.mouse.move(640, 400);
await page.mouse.down({ button: 'right' });
await page.waitForTimeout(80);
await page.mouse.up({ button: 'right' });
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode !== 'fpv', null, { timeout: 5000 });
console.log('PASS: short RMB exits FPV');

console.log('errors:', errors);
assert.deepEqual(errors, []);
await browser.close();
console.log('ALL E2E PASS');
