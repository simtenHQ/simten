/**
 * Gate outlines: the shapes from a textbook schematic, so an OR reads as an OR
 * at a glance instead of as a box labelled `≥1`.
 *
 * Pure geometry, kept out of the component so the shapes can be tested
 * without a DOM. Everything is in node pixels: the SVG's viewBox is the
 * node's own box, so a pin's handle sits exactly on the outline it's given.
 */

import { LABEL_CHAR_WIDTH, pinColumnHeight } from './BaseNode';

/** Gates drawn as their schematic shape. Everything else stays a box. */
export const SHAPED_GATES = new Set(['And', 'Or', 'Not', 'Nand', 'Nor', 'Xor', 'Xnor', 'Buffer']);

export function isShapedGate(componentRef: string): boolean {
  return SHAPED_GATES.has(componentRef);
}

type Family = 'and' | 'or' | 'xor' | 'not';

interface GateStyle {
  family: Family;
}

const STYLES: Record<string, GateStyle> = {
  And: { family: 'and' },
  Nand: { family: 'and' },
  Or: { family: 'or' },
  Nor: { family: 'or' },
  Xor: { family: 'xor' },
  Xnor: { family: 'xor' },
  Buffer: { family: 'not' },
  Not: { family: 'not' },
};

/**
 * The node's width: the shape fills it, from its back to its tip. Inverting
 * gates draw no bubble: their name says NAND or NOT, and a bubble beside the
 * output pin's dot read as two circles.
 */
export const GATE_WIDTH = 72;
/** A two-input gate's height; more inputs make it taller, one pin per `PIN_PITCH`. */
const GATE_MIN_HEIGHT = 48;
/** Room above the shape for the node's name. */
export const GATE_LABEL_HEIGHT = 16;

/** The extra curve behind an XOR's back sits this far behind it. */
const XOR_GAP = 6;
/** How far an OR's back curves in, as a fraction of the shape's width. */
const BACK_CURVE = 0.22;

export function gateHeight(inputCount: number): number {
  return Math.max(GATE_MIN_HEIGHT, pinColumnHeight(inputCount));
}

/** A pin's height, the same fraction of the node `BaseNode` uses for its pins. */
export function pinY(index: number, count: number, height: number): number {
  return ((index + 1) * height) / (count + 1);
}

export interface GateGeometry {
  /** The body's outline, closed and filled. */
  body: string;
  /** Strokes that aren't part of the fill: the XOR's extra back curve. */
  extra: string | null;
  /**
   * Where each input pin sits: on the shape's back, which for an OR is a
   * curve, so a middle pin sits further in than the outer ones.
   */
  inputPins: { x: number; y: number; bodyX: number }[];
  /** The shape's outer edge at the output: its tip. */
  outputPin: { x: number; y: number };
  /** Where the gate's name sits: the middle of the body. */
  textX: number;
  textY: number;
}

/**
 * Where an OR's curved back is at height `y`. The back is a quadratic from
 * top to bottom with its control point `2 * depth` in, so it bows in by
 * `depth` at the middle: x(t) = back + 4t(1 - t) * depth, with y linear in t.
 */
export function backCurveX(back: number, depth: number, y: number, height: number): number {
  const t = y / height;
  return back + 4 * t * (1 - t) * depth;
}

/** Room inside a gate's back for its pin names: a gap, then the longest name. */
export function pinNameInset(names: string[]): number {
  const longest = names.reduce((max, name) => Math.max(max, name.length), 0);
  return longest === 0 ? 0 : 6 + longest * LABEL_CHAR_WIDTH;
}

/**
 * The outline of `componentRef` at `height` with `inputCount` input pins.
 * Throws for a component that isn't a shaped gate; check `isShapedGate` first.
 */
export function gateGeometry(
  componentRef: string,
  inputCount: number,
  height: number,
  /** Room to keep clear inside the back for pin names, so the gate's name centres in what's left. */
  nameInset = 0,
): GateGeometry {
  const style = STYLES[componentRef];
  if (!style) throw new Error(`${componentRef} is not a shaped gate`);

  const back = style.family === 'xor' ? XOR_GAP : 0;
  const front = GATE_WIDTH;
  const width = front - back;
  const mid = height / 2;
  const depth = width * BACK_CURVE;

  let body: string;
  let extra: string | null = null;
  let backAt: (y: number) => number = () => back;
  // Where the body itself starts at height y. The same as `backAt` except on
  // an XOR, whose pins meet the outer curve while its body starts at the inner.
  let bodyAt: (y: number) => number = () => back;

  switch (style.family) {
    case 'and': {
      // Flat back, straight sides, a half-round front.
      const rx = Math.min(mid, width * 0.6);
      body = `M ${back} 0 H ${front - rx} A ${rx} ${mid} 0 0 1 ${front - rx} ${height} H ${back} Z`;
      break;
    }
    case 'or':
    case 'xor': {
      // Curved back, two curves sweeping to a point at the front.
      const pull = back + width * 0.55;
      body =
        `M ${back} 0 Q ${pull} 0 ${front} ${mid} Q ${pull} ${height} ${back} ${height} ` +
        `Q ${back + 2 * depth} ${mid} ${back} 0 Z`;
      backAt = (y) => backCurveX(back, depth, y, height);
      bodyAt = backAt;
      if (style.family === 'xor') {
        const ghost = back - XOR_GAP;
        extra = `M ${ghost} 0 Q ${ghost + 2 * depth} ${mid} ${ghost} ${height}`;
        // Inputs meet the outer curve, as drawn in textbooks.
        backAt = (y) => backCurveX(ghost, depth, y, height);
      }
      break;
    }
    case 'not': {
      body = `M ${back} 0 L ${front} ${mid} L ${back} ${height} Z`;
      break;
    }
  }

  const inputPins = Array.from({ length: inputCount }, (_, index) => {
    const y = pinY(index, inputCount, height);
    return { x: backAt(y), y, bodyX: bodyAt(y) };
  });

  const outputPin = { x: GATE_WIDTH, y: mid };

  // Centre the name on the body's widest stretch: a triangle's is its back
  // third, an OR's starts where its curved back bows in to.
  const solidFrom =
    (style.family === 'or' || style.family === 'xor' ? back + depth : back) + nameInset;
  const textX = style.family === 'not' ? back + width / 3 : solidFrom + (front - solidFrom) * 0.42;
  return { body, extra, inputPins, outputPin, textX, textY: mid };
}
