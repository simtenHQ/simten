/**
 * Near-level wires draw straight. Layout centres parts of different heights,
 * so two pins that line up by eye can sit a few pixels apart, and a step wire
 * turns that into a small jog halfway along.
 */

import { describe, expect, it } from 'vitest';
import { assignLanes } from '../circuit-to-flow';
import { drawsStraight, LANE_SPACING, STRAIGHT_WIRE_TOLERANCE, turnX } from '../WireEdge';

describe('straight wires', () => {
  it('draws a wire straight when its ends are within a few pixels vertically', () => {
    expect(drawsStraight(0, 100, 200, 100)).toBe(true);
    expect(drawsStraight(0, 100, 200, 103)).toBe(true);
    expect(drawsStraight(0, 100, 200, 97)).toBe(true);
  });

  it('steps a wire whose ends are further apart than the tolerance', () => {
    expect(drawsStraight(0, 100, 200, 100 + STRAIGHT_WIRE_TOLERANCE)).toBe(false);
    expect(drawsStraight(0, 100, 200, 160)).toBe(false);
  });

  it('steps a wire that runs backwards, which has to route around', () => {
    expect(drawsStraight(200, 100, 0, 100)).toBe(false);
  });
});

describe('wire lanes', () => {
  const into = (id: string, sourceY: number, targetY: number) => ({
    id,
    target: 'gate',
    sourceY,
    targetY,
  });

  it('gives every wire into one part its own lane, spread around the middle', () => {
    const lanes = assignLanes([into('a', 0, 100), into('b', 300, 120)]);
    expect(new Set(lanes.values()).size).toBe(2);
    expect([...lanes.values()].sort()).toEqual([-0.5, 0.5]);
  });

  it('separates a pair that has to cross, which shared one vertical before', () => {
    // The AND level: b drops from above to the lower pin, a climbs from
    // below to the upper one. Same-direction offsets put both on one line.
    const lanes = assignLanes([into('b', 150, 330), into('a', 390, 310)]);
    expect(lanes.get('a')).not.toBe(lanes.get('b'));
    expect(turnX(0, 200, lanes.get('a') ?? 0)).not.toBe(turnX(0, 200, lanes.get('b') ?? 0));
  });

  it('nests dropping wires: the one from lower down turns first', () => {
    const lanes = assignLanes([into('upper', 0, 100), into('lower', 10, 110)]);
    expect(lanes.get('lower') ?? 0).toBeLessThan(lanes.get('upper') ?? 0);
  });

  it('nests climbing wires: the one from higher up turns first', () => {
    const lanes = assignLanes([into('upper', 200, 100), into('lower', 210, 110)]);
    expect(lanes.get('upper') ?? 0).toBeLessThan(lanes.get('lower') ?? 0);
  });

  it('keeps lanes separate per part', () => {
    const lanes = assignLanes([
      { id: 'x', target: 'g1', sourceY: 0, targetY: 50 },
      { id: 'y', target: 'g2', sourceY: 0, targetY: 50 },
    ]);
    expect(lanes.get('x')).toBe(0);
    expect(lanes.get('y')).toBe(0);
  });

  it('turns halfway across for a lone wire', () => {
    expect(turnX(0, 200, 0)).toBe(100);
    expect(turnX(0, 200, 0.5)).toBe(100 + LANE_SPACING / 2);
  });
});
