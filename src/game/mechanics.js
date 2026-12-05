import { CFG, FACTION, MODE } from './constants.js';

export function isDefenseReady(now, readyAt) {
  return now >= readyAt;
}

/**
 * Timing judgement for the perfect-counter input.
 * The player must press within a small window around the enemy fire instant.
 */
export function defenseTiming(now, fireAt, window = CFG.defensePerfectWindow) {
  if (now < fireAt - window) return 'early';
  if (now <= fireAt + window) return 'perfect';
  return 'late';
}

/**
 * Timing judgement for the capture ring. The ring reaches the reticle at
 * capturePerfectStart and remains overlapping until capturePerfectEnd.
 */
export function captureTiming(
  elapsed,
  {
    perfectStart = CFG.capturePerfectStart,
    perfectEnd = CFG.capturePerfectEnd,
    lateEnd = CFG.captureLateEnd,
  } = {},
) {
  const local = Math.max(0, elapsed);
  if (local < perfectStart) return { phase: 'early', local };
  if (local <= perfectEnd) return { phase: 'perfect', local };
  if (local <= lateEnd) return { phase: 'late', local };
  return { phase: 'reset', local };
}

export function canTriggerDefense({
  mode,
  piloted,
  target,
  now,
  readyAt,
  targetParalyzed = false,
}) {
  if (mode !== MODE.FPV) return false;
  if (!piloted || !target || target !== piloted) return false;
  if (targetParalyzed) return false;
  return isDefenseReady(now, readyAt);
}

export function nextAttackDelay(rng = Math.random) {
  return CFG.aiMinGap + rng() * (CFG.aiMaxGap - CFG.aiMinGap);
}

export function chooseTargetEntity(entities, { piloted, mode, rng = Math.random, bias = CFG.aiPilotBias }) {
  const targets = entities.filter((entity) => entity.faction === FACTION.PLAYER && !entity.paralyzed);
  if (!targets.length) return null;

  if (mode === MODE.FPV && piloted && !piloted.paralyzed && targets.includes(piloted)) {
    if (rng() < bias) return piloted;
  }
  return targets[Math.floor(rng() * targets.length)] ?? targets[0];
}

export function captureRingDiameter(progress, startDiameter = 360, endDiameter = 52) {
  const clamped = Math.max(0, Math.min(1, progress));
  return startDiameter + (endDiameter - startDiameter) * clamped;
}

export function defenseRingDiameter(progress, startDiameter = 360, endDiameter = 52) {
  const clamped = Math.max(0, Math.min(1, progress));
  return startDiameter + (endDiameter - startDiameter) * clamped;
}

export function formatCountdown(seconds) {
  const s = Math.max(0, seconds);
  if (s >= 10) return s.toFixed(1);
  return s.toFixed(2);
}

export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const minutes = String(Math.floor(s / 60)).padStart(2, '0');
  const seconds = String(s % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}
