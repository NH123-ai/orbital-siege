import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENEMY_COUNT,
  DEFAULT_PLAYER_COUNT,
  FACTION,
  MAX_FLEET_PER_SIDE,
  MIN_FLEET_PER_SIDE,
  SATELLITE_DEFS,
  createFleetDefinitions,
} from '../src/game/constants.js';
import { normalizeFleetConfig } from '../src/game/fleet-config.js';

describe('fleet configuration', () => {
  it('keeps the default 4 V 4 roster stable', () => {
    const defs = createFleetDefinitions(4, 4);
    expect(defs).toHaveLength(8);
    expect(defs.map((def) => def.id)).toEqual([
      'aegis-01',
      'aegis-02',
      'aegis-03',
      'aegis-04',
      'wraith-01',
      'wraith-02',
      'wraith-03',
      'wraith-04',
    ]);
    expect(SATELLITE_DEFS.map((def) => def.id)).toEqual(defs.map((def) => def.id));
    expect(DEFAULT_PLAYER_COUNT).toBe(4);
    expect(DEFAULT_ENEMY_COUNT).toBe(4);
  });

  it('creates asymmetric fleets with unique orbits and ids', () => {
    const defs = createFleetDefinitions(1, 6);
    expect(defs).toHaveLength(7);
    expect(defs.filter((def) => def.faction === FACTION.PLAYER)).toHaveLength(1);
    expect(defs.filter((def) => def.faction === FACTION.ENEMY)).toHaveLength(6);
    expect(new Set(defs.map((def) => def.id)).size).toBe(7);
    expect(new Set(defs.map((def) => def.slot)).size).toBe(7);
    expect(defs.at(-1).name).toBe('WRAITH-06');
  });

  it('supports the maximum 6 V 6 roster', () => {
    const defs = createFleetDefinitions(6, 6);
    expect(defs).toHaveLength(MAX_FLEET_PER_SIDE * 2);
    expect(defs.filter((def) => def.faction === FACTION.PLAYER)).toHaveLength(6);
    expect(defs.filter((def) => def.faction === FACTION.ENEMY)).toHaveLength(6);
    expect(new Set(defs.map((def) => def.slot)).size).toBe(12);
    expect(defs.find((def) => def.id === 'aegis-06').name).toBe('AEGIS-06');
    expect(defs.find((def) => def.id === 'wraith-06').name).toBe('WRAITH-06');
  });

  it('clamps out-of-range requests to the supported band', () => {
    const low = createFleetDefinitions(0, 0);
    expect(low).toHaveLength(MIN_FLEET_PER_SIDE * 2);
    const high = createFleetDefinitions(99, 99);
    expect(high).toHaveLength(MAX_FLEET_PER_SIDE * 2);
  });

  it('normalizes persisted configuration values', () => {
    expect(normalizeFleetConfig()).toEqual({ playerCount: 4, enemyCount: 4 });
    expect(normalizeFleetConfig({ playerCount: 0, enemyCount: 99 })).toEqual({
      playerCount: 1,
      enemyCount: 6,
    });
    expect(normalizeFleetConfig({ playerCount: '3', enemyCount: 2.6 })).toEqual({
      playerCount: 3,
      enemyCount: 3,
    });
  });

  it('keeps orbital parameters in a playable range', () => {
    for (const def of createFleetDefinitions(6, 6)) {
      expect(def.a).toBeGreaterThan(20);
      expect(def.a).toBeLessThan(70);
      expect(def.e).toBeGreaterThanOrEqual(0);
      expect(def.e).toBeLessThan(1);
      expect(def.period).toBeGreaterThan(100);
      expect(Number.isFinite(def.inc)).toBe(true);
    }
  });
});
