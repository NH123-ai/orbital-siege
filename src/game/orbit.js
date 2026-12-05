import * as THREE from 'three';

const TAU = Math.PI * 2;

export function normalizeAngle(angle) {
  const wrapped = angle % TAU;
  return wrapped < 0 ? wrapped + TAU : wrapped;
}

/**
 * Solve Kepler's equation for a low-eccentricity orbit.
 * M = E - e sin(E)
 */
export function solveKepler(meanAnomaly, eccentricity, iterations = 6) {
  const M = normalizeAngle(meanAnomaly);
  let E = M;
  for (let i = 0; i < iterations; i += 1) {
    const f = E - eccentricity * Math.sin(E) - M;
    const fp = 1 - eccentricity * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

/**
 * Position on a focus-at-origin, inclined 3D ellipse.
 * Returns a new vector unless `out` is supplied.
 */
export function orbitalPosition(orbit, time, out = new THREE.Vector3()) {
  const e = orbit.e ?? 0;
  const a = orbit.a;
  const b = a * Math.sqrt(Math.max(0, 1 - e * e));
  const M = (orbit.phase ?? 0) + (TAU * time) / orbit.period;
  const E = solveKepler(M, e);

  const px = a * (Math.cos(E) - e);
  const pz = b * Math.sin(E);

  const arg = orbit.arg ?? 0;
  const cosArg = Math.cos(arg);
  const sinArg = Math.sin(arg);
  const x1 = px * cosArg - pz * sinArg;
  const z1 = px * sinArg + pz * cosArg;

  const inc = orbit.inc ?? 0;
  const cosInc = Math.cos(inc);
  const sinInc = Math.sin(inc);
  const y = z1 * sinInc;
  const z2 = z1 * cosInc;

  const node = orbit.node ?? 0;
  const cosNode = Math.cos(node);
  const sinNode = Math.sin(node);

  out.set(x1 * cosNode + z2 * sinNode, y, -x1 * sinNode + z2 * cosNode);
  return out;
}

export function sampleOrbitPoints(orbit, segments = 256, out = []) {
  const points = out;
  points.length = 0;
  const e = orbit.e ?? 0;
  const a = orbit.a;
  const b = a * Math.sqrt(Math.max(0, 1 - e * e));
  const arg = orbit.arg ?? 0;
  const inc = orbit.inc ?? 0;
  const node = orbit.node ?? 0;

  const cosArg = Math.cos(arg);
  const sinArg = Math.sin(arg);
  const cosInc = Math.cos(inc);
  const sinInc = Math.sin(inc);
  const cosNode = Math.cos(node);
  const sinNode = Math.sin(node);

  for (let i = 0; i < segments; i += 1) {
    const E = (i / segments) * TAU;
    const px = a * (Math.cos(E) - e);
    const pz = b * Math.sin(E);
    const x1 = px * cosArg - pz * sinArg;
    const z1 = px * sinArg + pz * cosArg;
    const y = z1 * sinInc;
    const z2 = z1 * cosInc;
    points.push(new THREE.Vector3(x1 * cosNode + z2 * sinNode, y, -x1 * sinNode + z2 * cosNode));
  }
  return points;
}

export function orbitalPeriodFor(a, base = 95, reference = 30) {
  return base * Math.pow(a / reference, 1.5);
}

export function orbitalNormal(orbit, out = new THREE.Vector3()) {
  const inc = orbit.inc ?? 0;
  const node = orbit.node ?? 0;
  const sinInc = Math.sin(inc);
  out
    .set(Math.sin(node) * sinInc, -Math.cos(inc), Math.cos(node) * sinInc)
    .normalize();
  return out;
}
