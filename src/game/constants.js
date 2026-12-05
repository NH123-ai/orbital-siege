export const FACTION = Object.freeze({
  PLAYER: 'player',
  ENEMY: 'enemy',
});

export const MODE = Object.freeze({
  INTRO: 'intro',
  OVERVIEW: 'overview',
  ENTERING: 'entering',
  FPV: 'fpv',
  LEAVING: 'leaving',
  VICTORY: 'victory',
});

export const COLORS = Object.freeze({
  player: 0x64e9ff,
  playerDeep: 0x1d6bff,
  playerHot: 0xb7f7ff,
  enemy: 0xff924d,
  enemyDeep: 0xff3d18,
  enemyHot: 0xffd0a1,
  star: 0xffc37a,
  white: 0xf4fbff,
  violet: 0x8b7cff,
});

export const CFG = Object.freeze({
  enterHold: 2.0,
  enterTransition: 1.65,
  exitTransition: 0.75,
  forcedExitTransition: 0.4,

  laserCharge: 3.0,
  laserCooldown: 2.5,
  laserLockCone: 0.15,
  laserHitCone: 0.045,
  laserLockKeepCone: 0.48,
  laserRange: 420,

  paralyzeDuration: 10.0,
  captureCycle: 2.2,
  capturePerfectStart: 2.0,
  capturePerfectEnd: 2.2,
  captureLateEnd: 2.38,
  captureCone: 0.1,

  defenseCharge: 3.0,
  defenseCooldown: 10.0,
  defensePerfectWindow: 0.15,
  defenseImpactDelay: 0.15,

  aiFirstAttack: 11.0,
  aiMinGap: 9.0,
  aiMaxGap: 14.0,
  aiPilotBias: 0.68,

  overviewDistance: 118,
  overviewMinDistance: 48,
  overviewMaxDistance: 210,
  overviewMinPitch: 0.16,
  overviewMaxPitch: 1.42,
  overviewPanSpeed: 34,
  overviewPanBounds: 78,
  overviewYaw: 0.42,
  overviewPitch: 0.96,
  fpvFov: 68,
  overviewFov: 47,
  fpvMouseSensitivity: 0.00225,
  fpvPitchLimit: 1.35,
});

export const MIN_FLEET_PER_SIDE = 1;
export const MAX_FLEET_PER_SIDE = 6;
export const DEFAULT_PLAYER_COUNT = 4;
export const DEFAULT_ENEMY_COUNT = 4;

const ORBIT_SLOTS = Object.freeze([
  { a: 27, e: 0.1, inc: 0.34, node: 0.48, arg: 0.2, phase: 0.35, period: 178, spin: 0.24, floatPhase: 0.4, floatAmp: 0.16 },
  { a: 36, e: 0.21, inc: 1.02, node: 2.2, arg: 1.1, phase: 2.15, period: 214, spin: -0.19, floatPhase: 1.6, floatAmp: 0.2 },
  { a: 45, e: 0.16, inc: -0.56, node: 4.05, arg: 2.3, phase: 4.4, period: 246, spin: 0.17, floatPhase: 2.7, floatAmp: 0.18 },
  { a: 52, e: 0.29, inc: 0.18, node: 5.33, arg: 0.7, phase: 1.15, period: 278, spin: -0.13, floatPhase: 4.1, floatAmp: 0.24 },
  { a: 31, e: 0.18, inc: -0.9, node: 1.25, arg: 2.8, phase: 5.25, period: 192, spin: 0.21, floatPhase: 3.2, floatAmp: 0.18 },
  { a: 40, e: 0.27, inc: 0.72, node: 3.1, arg: 0.4, phase: 3.45, period: 226, spin: -0.18, floatPhase: 0.9, floatAmp: 0.22 },
  { a: 48, e: 0.12, inc: -0.31, node: 4.72, arg: 1.9, phase: 0.65, period: 254, spin: 0.15, floatPhase: 5.3, floatAmp: 0.17 },
  { a: 57, e: 0.34, inc: 1.15, node: 0.82, arg: 3.2, phase: 2.6, period: 290, spin: -0.24, floatPhase: 2.1, floatAmp: 0.26 },
  { a: 33, e: 0.13, inc: -0.22, node: 2.72, arg: 1.35, phase: 5.7, period: 200, spin: 0.2, floatPhase: 3.8, floatAmp: 0.19 },
  { a: 42, e: 0.24, inc: 0.93, node: 5.7, arg: 2.6, phase: 1.85, period: 232, spin: -0.16, floatPhase: 1.2, floatAmp: 0.22 },
  { a: 50, e: 0.2, inc: -0.74, node: 1.82, arg: 0.92, phase: 4.55, period: 262, spin: 0.19, floatPhase: 5.9, floatAmp: 0.21 },
  { a: 55, e: 0.11, inc: 0.46, node: 3.92, arg: 3.0, phase: 0.78, period: 286, spin: -0.21, floatPhase: 2.4, floatAmp: 0.16 },
]);

// The first four slots are the default allied orbits; slots 4-7 are the
// default hostile orbits. Slots 8-11 extend either side up to six ships.
const PLAYER_SLOT_ORDER = [0, 1, 2, 3, 8, 9];
const ENEMY_SLOT_ORDER = [4, 5, 6, 7, 10, 11];

function clampFleetCount(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return MIN_FLEET_PER_SIDE;
  return Math.max(MIN_FLEET_PER_SIDE, Math.min(MAX_FLEET_PER_SIDE, Math.round(numeric)));
}

export function createFleetDefinitions(playerCount = DEFAULT_PLAYER_COUNT, enemyCount = DEFAULT_ENEMY_COUNT) {
  const players = clampFleetCount(playerCount);
  const enemies = clampFleetCount(enemyCount);
  const definitions = [];

  const buildSide = (count, faction, callsign, prefix, order) => {
    for (let index = 0; index < count; index += 1) {
      const slot = order[index];
      const orbit = ORBIT_SLOTS[slot];
      const number = String(index + 1).padStart(2, '0');
      definitions.push(
        Object.freeze({
          id: `${prefix}-${number}`,
          name: `${callsign}-${number}`,
          callsign,
          faction,
          slot,
          ...orbit,
        }),
      );
    }
  };

  buildSide(players, FACTION.PLAYER, 'AEGIS', 'aegis', PLAYER_SLOT_ORDER);
  buildSide(enemies, FACTION.ENEMY, 'WRAITH', 'wraith', ENEMY_SLOT_ORDER);
  return Object.freeze(definitions);
}

export const SATELLITE_DEFS = createFleetDefinitions(DEFAULT_PLAYER_COUNT, DEFAULT_ENEMY_COUNT);

export const CSS_COLORS = Object.freeze({
  player: '#64e9ff',
  playerHot: '#b7f7ff',
  enemy: '#ff924d',
  enemyHot: '#ffd0a1',
  white: '#f4fbff',
});
