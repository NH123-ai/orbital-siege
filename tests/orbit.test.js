import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  normalizeAngle,
  orbitalNormal,
  orbitalPosition,
  sampleOrbitPoints,
  solveKepler,
} from '../src/game/orbit.js';

describe('Kepler orbit math', () => {
  it('solves Kepler equation', () => {
    for (const e of [0, 0.1, 0.25, 0.5]) {
      for (const M of [0, 0.4, 1.7, 3.2, 5.9]) {
        const E = solveKepler(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(normalizeAngle(M), 8);
      }
    }
  });

  it('places a circular orbit at the expected radius', () => {
    const orbit = { a: 30, e: 0, inc: 0, node: 0, arg: 0, phase: 0, period: 100 };
    const p = orbitalPosition(orbit, 12.34);
    expect(p.length()).toBeCloseTo(30, 8);
    expect(p.y).toBeCloseTo(0, 8);
  });

  it('respects eccentricity and orientation', () => {
    const orbit = {
      a: 40,
      e: 0.3,
      inc: Math.PI / 2,
      node: 0,
      arg: 0,
      phase: 0,
      period: 100,
    };
    const p = orbitalPosition(orbit, 0);
    // At E=0 the focus-origin ellipse sits at a(1-e) on the local x axis.
    // A 90 degree inclination about X leaves that x axis untouched.
    expect(Math.abs(p.x)).toBeCloseTo(40 * (1 - 0.3), 8);
    expect(p.y).toBeCloseTo(0, 8);
    expect(p.z).toBeCloseTo(0, 8);
  });

  it('samples a closed orbit and stays on its plane', () => {
    const orbit = { a: 33, e: 0.2, inc: 0.4, node: 1.2, arg: 0.7, phase: 0, period: 100 };
    const points = sampleOrbitPoints(orbit, 64);
    expect(points).toHaveLength(64);
    const normal = orbitalNormal(orbit);
    for (const point of points) {
      expect(Math.abs(point.dot(normal))).toBeLessThan(1e-8);
    }
    const first = points[0];
    const last = points[points.length - 1];
    expect(first.distanceTo(last)).toBeGreaterThan(0);
  });
});
