/**
 * Levelling: after layout, a part fed by one wire moves so its pin is level
 * with the pin feeding it, and a chain of such parts lines up end to end.
 */

import { describe, expect, it } from 'vitest';
import { levelShifts, MAX_LEVEL_SHIFT, type PinRef, type WireEnds } from '../level-wires';

const wire = (from: string, to: string, out = 'out', into = 'in'): WireEnds => ({
  source: { node: from, handle: `out-${out}` },
  target: { node: to, handle: `in-${into}` },
});

/** Pin heights by `node:handle`. */
const heights =
  (ys: Record<string, number>) =>
  (pin: PinRef): number | undefined =>
    ys[`${pin.node}:${pin.handle}`];

describe('levelShifts', () => {
  it("moves a part fed by one wire level with that wire's source", () => {
    const shifts = levelShifts(
      [wire('nand', 'not')],
      heights({ 'nand:out-out': 100, 'not:in-in': 104 }),
      ['nand', 'not'],
    );
    expect(shifts.get('not')).toBe(-4);
    expect(shifts.has('nand')).toBe(false);
  });

  it('lines a chain up end to end, carrying each move to the next part', () => {
    // NAND -> NOT -> LED, the AND level: NOT moves up 4, so its output moves
    // with it, and the LED lines up with where that output ends up.
    const shifts = levelShifts(
      [wire('nand', 'not'), wire('not', 'led')],
      heights({
        'nand:out-out': 100,
        'not:in-in': 104,
        'not:out-out': 104,
        'led:in-in': 109,
      }),
      ['nand', 'not', 'led'],
    );
    expect(shifts.get('not')).toBe(-4);
    expect(shifts.get('led')).toBe(-9);
  });

  it('leaves a part with two wires in where it is', () => {
    const shifts = levelShifts(
      [wire('a', 'nand', 'out', 'a'), wire('b', 'nand', 'out', 'b')],
      heights({ 'a:out-out': 50, 'b:out-out': 200, 'nand:in-a': 120, 'nand:in-b': 140 }),
      ['a', 'b', 'nand'],
    );
    expect(shifts.size).toBe(0);
  });

  it("leaves a wire that's meant to climb or drop alone", () => {
    const shifts = levelShifts(
      [wire('src', 'dst')],
      heights({ 'src:out-out': 100, 'dst:in-in': 100 + MAX_LEVEL_SHIFT + 1 }),
      ['src', 'dst'],
    );
    expect(shifts.size).toBe(0);
  });

  it("skips a pin that hasn't been measured", () => {
    const shifts = levelShifts([wire('src', 'dst')], heights({ 'src:out-out': 100 }), [
      'src',
      'dst',
    ]);
    expect(shifts.size).toBe(0);
  });

  it('leaves a part out of `order` where it is, and levels the next part with it', () => {
    // The NOT was placed by hand: it stays 4 off, and the LED lines up with it there.
    const shifts = levelShifts(
      [wire('nand', 'not'), wire('not', 'led')],
      heights({
        'nand:out-out': 100,
        'not:in-in': 104,
        'not:out-out': 104,
        'led:in-in': 109,
      }),
      ['nand', 'led'],
    );
    expect(shifts.has('not')).toBe(false);
    expect(shifts.get('led')).toBe(-5);
  });
});
