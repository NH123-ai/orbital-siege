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
async function waitMode(mode, timeout = 12000) {
  await page.waitForFunction((m) => window.__ORBITAL_SIEGE__.getState().mode === m, mode, { timeout });
}
async function enterFpv(id = 'aegis-03') {
  await evalGame((entityId) => {
    const g = window.__ORBITAL_GAME__;
    g.entities.forEach((e) => {
      if (e.paralyzed) {
        e.paralyzed = false;
        e.paralyzedUntil = 0;
        g.world.setParalyzed(e, false, 0);
      }
    });
    window.__ORBITAL_SIEGE__.enterFpv(entityId);
    if (g.entering) g.entering.start = g.time - 10;
  }, id);
  await waitMode('fpv');
  await page.waitForTimeout(150);
}
async function clearAttacks() {
  await evalGame(() => {
    const g = window.__ORBITAL_GAME__;
    if (g.attack) g.cancelAttack('test');
    g.attack = null;
    g.defense.active = false;
    g.defense.attack = null;
    g.defense.readyAt = 0;
    g.nextAttackAt = 9999;
  });
}

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await page.click('#startBtn');
await page.waitForTimeout(300);
await clearAttacks();
await enterFpv();

// Laser cooldown blocks a new charge.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  window.__ORBITAL_SIEGE__.aimAt('wraith-01');
  g.laser.cooldownUntil = g.time + 2.5;
  g.beginCharge();
});
let s = await state();
assert.equal(s.laser.charging, false, 'cannot charge during laser cooldown');
await evalGame(() => { window.__ORBITAL_GAME__.laser.cooldownUntil = 0; });
await evalGame(() => window.__ORBITAL_GAME__.beginCharge());
s = await state();
assert.equal(s.laser.charging, true, 'can charge when laser ready');

// Charge locks mouse look.
const beforeLook = await evalGame(() => { const g = window.__ORBITAL_GAME__; return { yaw: g.fpvYaw, pitch: g.fpvPitch }; });
await evalGame(() => window.__ORBITAL_GAME__.look(100, 100));
const afterLook = await evalGame(() => { const g = window.__ORBITAL_GAME__; return { yaw: g.fpvYaw, pitch: g.fpvPitch }; });
assert.deepEqual(afterLook, beforeLook, 'mouse look locked during charge');
await evalGame(() => window.__ORBITAL_GAME__.releaseCharge());
console.log('PASS: laser cooldown gate + camera lock');

// Paralyzed enemy auto-recovers after 10s.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.paralyzeEntity(g.entities.find((e) => e.id === 'wraith-02'), { cancelAttack: false });
  g.time += 10.1;
});
await page.waitForTimeout(500);
s = await state();
assert.equal(s.entities.find((e) => e.id === 'wraith-02').paralyzed, false, '10s recovery');
console.log('PASS: paralysis auto recovery');

// Wrong capture timing resets the ring, does not capture.
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  const target = g.entities.find((e) => e.id === 'wraith-01');
  g.paralyzeEntity(target, { cancelAttack: false });
  target.paralyzedUntil = g.time + 100;
  window.__ORBITAL_SIEGE__.aimAt('wraith-01');
});
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().capture.target === 'wraith-01', null, { timeout: 8000 });
await evalGame(() => { window.__ORBITAL_GAME__.capture.cycleStart = window.__ORBITAL_GAME__.time - 0.3; });
await page.waitForTimeout(100);
await page.keyboard.press('Space');
await page.waitForTimeout(200);
s = await state();
assert.equal(s.entities.find((e) => e.id === 'wraith-01').faction, 'enemy', 'early space does not capture');
console.log('PASS: mistimed capture resets / preserves ownership');

// Early defense input fails, does not start cooldown.
await clearAttacks();
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.piloted);
  g.time = g.attack.fireAt - 1.0;
});
await page.waitForTimeout(120);
await page.keyboard.press('Space');
await page.waitForTimeout(200);
s = await state();
assert.ok(s.attack, 'attack survives an early counter');
assert.equal(s.defense.active, false, 'defense window closed after early fail');
assert.equal(s.defense.cooldownRemaining, 0, 'failed defense does not start cooldown');
assert.equal(s.defense.counters, 0);
console.log('PASS: early counter fails with no cooldown');

// Let that attack hit; verify forced exit and then recovery.
await evalGame(() => { const g = window.__ORBITAL_GAME__; g.time = g.attack.impactAt + 0.01; });
await page.waitForFunction(() => window.__ORBITAL_SIEGE__.getState().mode === 'leaving', null, { timeout: 6000 });
await waitMode('overview');
s = await state();
assert.equal(s.piloted, null);
assert.equal(s.entities.find((e) => e.id === 'aegis-03').paralyzed, true);
await evalGame(() => { window.__ORBITAL_GAME__.time += 10.1; });
await page.waitForTimeout(400);
s = await state();
assert.equal(s.entities.find((e) => e.id === 'aegis-03').paralyzed, false, 'player asset recovers');
console.log('PASS: failed defense -> hit -> forced exit -> recovery');

// Attack on a non-piloted asset must not trigger defense and must not eject the pilot.
await enterFpv('aegis-03');
await clearAttacks();
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.entities.find((e) => e.id === 'aegis-01'));
});
s = await state();
assert.equal(s.attack.defenseActive, false, 'no defense for another satellite');
assert.equal(s.defense.active, false);
await evalGame(() => { const g = window.__ORBITAL_GAME__; g.time = g.attack.impactAt + 0.01; });
await page.waitForTimeout(700);
s = await state();
assert.equal(s.mode, 'fpv', 'pilot stays in FPV when another asset is hit');
assert.equal(s.entities.find((e) => e.id === 'aegis-01').paralyzed, true);
console.log('PASS: attack on other asset -> no defense, no ejection');

// Perfect counter starts only the defense cooldown; laser remains independent.
await clearAttacks();
await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  g.entities.forEach((e) => {
    if (e.paralyzed) { e.paralyzed = false; e.paralyzedUntil = 0; g.world.setParalyzed(e, false, 0); }
  });
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.piloted);
  g.time = g.attack.fireAt - 0.02;
});
await page.waitForTimeout(100);
await page.keyboard.press('Space');
await page.waitForTimeout(250);
s = await state();
assert.equal(s.attack, null);
assert.ok(s.defense.cooldownRemaining > 9.5);
assert.equal(s.laser.cooldownRemaining, 0, 'laser cooldown unaffected by defense');
await evalGame(() => { window.__ORBITAL_GAME__.laser.cooldownUntil = 0; window.__ORBITAL_GAME__.beginCharge(); });
s = await state();
assert.equal(s.laser.charging, true, 'laser can charge during defense cooldown');
await evalGame(() => window.__ORBITAL_GAME__.releaseCharge());
console.log('PASS: independent defense / laser cooldowns');

// Space priority: defense window wins even if a capture target is present.
await clearAttacks();
const priority = await evalGame(() => {
  const g = window.__ORBITAL_GAME__;
  const enemy = g.entities.find((e) => e.id === 'wraith-03');
  g.paralyzeEntity(enemy, { cancelAttack: false });
  enemy.paralyzedUntil = g.time + 100;
  g.capture.target = enemy;
  g.capture.cycleStart = g.time - 2.05;
  g.defense.readyAt = 0;
  g.startEnemyAttack(g.piloted);
  g.time = g.attack.fireAt - 0.02;
  g.capture.target = enemy;
  g.capture.cycleStart = g.time - 2.05;
  g.defense.active = true;
  g.defense.attack = g.attack;
  g.attack.defenseActive = true;
  return { enemyFaction: enemy.faction };
});
await page.waitForTimeout(100);
await page.keyboard.press('Space');
await page.waitForTimeout(350);
s = await state();
assert.equal(s.defense.counters, 2, 'Space performs defense while defense ring is active');
assert.equal(s.entities.find((e) => e.id === 'wraith-03').faction, 'enemy', 'capture not consumed while defense active');
console.log('PASS: Space priority (defense > capture)');

console.log('errors:', errors);
assert.deepEqual(errors, []);
await browser.close();
console.log('ALL RULE TESTS PASS');
