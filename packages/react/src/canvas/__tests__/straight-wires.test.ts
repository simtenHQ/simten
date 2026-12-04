/**
 * Near-level wires draw straight. Layout centres parts of different heights,
 * so two pins that line up by eye can sit a few pixels apart, and a step wire
 * turns that into a small jog halfway along.
 */

import { describe, expect, it } from 'vitest';
import { drawsStraight, STRAIGHT_WIRE_TOLERANCE } from '../WireEdge';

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
