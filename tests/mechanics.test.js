import { describe, expect, it } from 'vitest';
import { CFG, FACTION, MODE } from '../src/game/constants.js';
import {
  canTriggerDefense,
  captureRingDiameter,
  captureTiming,
  chooseTargetEntity,
  defenseTiming,
  defenseRingDiameter,
  formatClock,
  formatCountdown,
  isDefenseReady,
  nextAttackDelay,
} from '../src/game/mechanics.js';

const piloted = { id: 'aegis-01', faction: FACTION.PLAYER, paralyzed: false };
const target = piloted;
const other = { id: 'aegis-02', faction: FACTION.PLAYER, paralyzed: false };

describe('defense gate', () => {
  const base = {
    mode: MODE.FPV,
    piloted,
    target,
    now: 20,
    readyAt: 0,
    targetParalyzed: false,
  };

  it('only triggers in FPV when the locked target is the piloted ship', () => {
    expect(canTriggerDefense(base)).toBe(true);
    expect(canTriggerDefense({ ...base, mode: MODE.OVERVIEW })).toBe(false);
    expect(canTriggerDefense({ ...base, target: other })).toBe(false);
    expect(canTriggerDefense({ ...base, piloted: null })).toBe(false);
    expect(canTriggerDefense({ ...base, targetParalyzed: true })).toBe(false);
  });

  it('is gated by the independent 10 second cooldown', () => {
    expect(isDefenseReady(10, 10)).toBe(true);
    expect(canTriggerDefense({ ...base, now: 9.99, readyAt: 10 })).toBe(false);
    expect(canTriggerDefense({ ...base, now: 10, readyAt: 10 })).toBe(true);
    expect(CFG.defenseCooldown).toBe(10);
  });
});

describe('perfect timing windows', () => {
  it('classifies early / perfect / late counter presses', () => {
    const fireAt = 30;
    expect(defenseTiming(30 - CFG.defensePerfectWindow - 0.001, fireAt)).toBe('early');
    expect(defenseTiming(30 - CFG.defensePerfectWindow, fireAt)).toBe('perfect');
    expect(defenseTiming(30, fireAt)).toBe('perfect');
    expect(defenseTiming(30 + CFG.defensePerfectWindow, fireAt)).toBe('perfect');
    expect(defenseTiming(30 + CFG.defensePerfectWindow + 0.001, fireAt)).toBe('late');
  });

  it('classifies capture ring phases', () => {
    expect(captureTiming(0).phase).toBe('early');
    expect(captureTiming(1.99).phase).toBe('early');
    expect(captureTiming(2.0).phase).toBe('perfect');
    expect(captureTiming(2.2).phase).toBe('perfect');
    expect(captureTiming(2.21).phase).toBe('late');
    expect(captureTiming(2.39).phase).toBe('reset');
  });

  it('shrinks rings monotonically to the reticle diameter', () => {
    expect(captureRingDiameter(0)).toBe(360);
    expect(captureRingDiameter(1)).toBe(52);
    expect(captureRingDiameter(0.5)).toBeLessThan(360);
    expect(captureRingDiameter(0.5)).toBeGreaterThan(52);
    expect(defenseRingDiameter(1)).toBe(52);
  });
});

describe('AI target selection', () => {
  it('respects the pilot bias and only returns living player assets', () => {
    const entities = [
      piloted,
      other,
      { id: 'wraith-01', faction: FACTION.ENEMY, paralyzed: false },
      { id: 'aegis-03', faction: FACTION.PLAYER, paralyzed: true },
    ];
    expect(chooseTargetEntity(entities, { piloted, mode: MODE.FPV, rng: () => 0.1, bias: 0.68 })).toBe(piloted);
    expect(chooseTargetEntity(entities, { piloted, mode: MODE.OVERVIEW, rng: () => 0.1 })).toBe(piloted);
    expect(chooseTargetEntity(entities, { piloted, mode: MODE.FPV, rng: () => 0.99, bias: 0.68 })).not.toBe(null);
    expect(
      chooseTargetEntity([{ ...piloted, paralyzed: true }], { piloted: null, mode: MODE.OVERVIEW }),
    ).toBe(null);
  });

  it('keeps attack delays inside the configured band', () => {
    expect(nextAttackDelay(() => 0)).toBe(CFG.aiMinGap);
    expect(nextAttackDelay(() => 1)).toBe(CFG.aiMaxGap);
  });
});

describe('formatting', () => {
  it('formats countdowns and mission clocks', () => {
    expect(formatCountdown(10)).toBe('10.0');
    expect(formatCountdown(8.456)).toBe('8.46');
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(65.9)).toBe('01:05');
    expect(formatClock(-3)).toBe('00:00');
  });
});
