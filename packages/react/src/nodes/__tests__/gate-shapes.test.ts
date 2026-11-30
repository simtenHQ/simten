/**
 * Gate outlines. What matters is that wires meet the shape: each input pin
 * sits on the gate's back, curved for an OR, and the output pin on its tip or
 * shape. Drawn wrong, a wire stops short of an OR's curved back or runs
 * through it.
 */

import { describe, expect, it } from 'vitest';
import { pinColumnHeight } from '../BaseNode';
import {
  backCurveX,
  GATE_WIDTH,
  gateGeometry,
  gateHeight,
  isShapedGate,
  pinNameInset,
  pinY,
  SHAPED_GATES,
} from '../gate-shapes';

describe('gate shapes', () => {
  it('shapes the eight simple gates and nothing else', () => {
    expect([...SHAPED_GATES].sort()).toEqual(
      ['And', 'Buffer', 'Nand', 'Nor', 'Not', 'Or', 'Xnor', 'Xor'].sort(),
    );
    expect(isShapedGate('Register')).toBe(false);
    expect(isShapedGate('HalfAdder')).toBe(false);
  });

  it('draws an inverting gate the same shape as its plain one, told apart by name', () => {
    expect(gateGeometry('Nand', 2, 48).body).toBe(gateGeometry('And', 2, 48).body);
    expect(gateGeometry('Nor', 2, 48).body).toBe(gateGeometry('Or', 2, 48).body);
    expect(gateGeometry('Not', 1, 48).body).toBe(gateGeometry('Buffer', 1, 48).body);
  });

  it('gives XOR and XNOR their second back curve', () => {
    expect(gateGeometry('Xor', 2, 48).extra).not.toBeNull();
    expect(gateGeometry('Xnor', 2, 48).extra).not.toBeNull();
    expect(gateGeometry('Or', 2, 48).extra).toBeNull();
  });

  it('puts each input pin at its pin height, on the flat back of an AND', () => {
    const height = 48;
    const shape = gateGeometry('And', 2, height);
    expect(shape.inputPins).toEqual([
      { x: 0, y: pinY(0, 2, height), bodyX: 0 },
      { x: 0, y: pinY(1, 2, height), bodyX: 0 },
    ]);
  });

  it('places pins at the same fraction of the height as boxed nodes', () => {
    // BaseNode puts pin i of n at (i + 1) / (n + 1) of its height.
    expect(pinY(0, 2, 48)).toBeCloseTo(16);
    expect(pinY(1, 2, 48)).toBeCloseTo(32);
    expect(pinY(0, 1, 36)).toBeCloseTo(18);
  });

  it("puts an OR's input pins on its curved back, which bows in at the middle", () => {
    const height = 90;
    const shape = gateGeometry('Or', 3, height);
    const [top, middle, bottom] = shape.inputPins;
    // The middle pin sits where the back bows in furthest.
    expect(middle.x).toBeGreaterThan(top.x);
    expect(top.x).toBeCloseTo(bottom.x);
    // The three ends lie on one parabola: x = back + 4t(1 - t) * depth, with
    // t = y / height. Solve for back and depth from the top and middle pins,
    // then the bottom pin must land on the same curve.
    const t = (y: number) => y / height;
    const k = (y: number) => 4 * t(y) * (1 - t(y));
    const depth = (middle.x - top.x) / (k(middle.y) - k(top.y));
    const back = top.x - k(top.y) * depth;
    expect(depth).toBeGreaterThan(0);
    expect(backCurveX(back, depth, bottom.y, height)).toBeCloseTo(bottom.x);
  });

  it("puts all of an AND's input pins on its flat back", () => {
    const shape = gateGeometry('And', 3, 90);
    expect(new Set(shape.inputPins.map((p) => p.x)).size).toBe(1);
  });

  it("puts an XOR's input pins on its outer curve, symmetric about the middle", () => {
    const [top, bottom] = gateGeometry('Xor', 2, 54).inputPins;
    expect(top.x).toBeGreaterThan(0);
    expect(top.x).toBeCloseTo(bottom.x);
  });

  it('bows the back curve in by its depth exactly at the middle', () => {
    expect(backCurveX(10, 8, 0, 40)).toBeCloseTo(10);
    expect(backCurveX(10, 8, 20, 40)).toBeCloseTo(18);
    expect(backCurveX(10, 8, 40, 40)).toBeCloseTo(10);
  });

  it("puts the output pin's edge at the tip, for plain and inverting gates alike", () => {
    expect(gateGeometry('And', 2, 48).outputPin).toEqual({ x: GATE_WIDTH, y: 24 });
    expect(gateGeometry('Nand', 2, 48).outputPin).toEqual({ x: GATE_WIDTH, y: 24 });
  });

  it('grows with its inputs, one pin pitch each, with a floor for a NOT', () => {
    expect(gateHeight(1)).toBe(48);
    expect(gateHeight(2)).toBe(pinColumnHeight(2));
    expect(gateHeight(8)).toBe(pinColumnHeight(8));
    expect(gateHeight(8)).toBeGreaterThan(gateHeight(2));
  });

  it('rejects a component that has no shape', () => {
    expect(() => gateGeometry('Register', 2, 48)).toThrow(/not a shaped gate/);
  });

  it('moves the name right to clear the pin names, and leaves it when there are none', () => {
    const plain = gateGeometry('Nand', 2, 54);
    const named = gateGeometry('Nand', 2, 54, pinNameInset(['a', 'b']));
    expect(named.textX).toBeGreaterThan(plain.textX);
    expect(pinNameInset([])).toBe(0);
  });

  it("starts an XOR's body inside its outer curve, so pin names clear both curves", () => {
    const [pin] = gateGeometry('Xor', 2, 54).inputPins;
    expect(pin.bodyX).toBeGreaterThan(pin.x);
    const [orPin] = gateGeometry('Or', 2, 54).inputPins;
    expect(orPin.bodyX).toBe(orPin.x);
  });
});
