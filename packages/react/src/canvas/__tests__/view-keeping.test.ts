/**
 * Keeping the view still through edits: a circuit still on screen isn't
 * reframed, and a route the layout made for a node since pinned elsewhere is
 * dropped, so it doesn't widen the frame.
 */

import type { Node } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { onScreen, placedElsewhere, planFor } from '../view-keeping';

describe('onScreen', () => {
  const view = { x: 0, y: 0, zoom: 2 };

  it('is true for a box inside the view', () => {
    expect(onScreen({ x: 10, y: 10, width: 100, height: 100 }, view, 400, 300)).toBe(true);
  });

  it('allows a little past the edge, in screen pixels', () => {
    // The view is 200 by 150 in canvas units; 40px of slack is 20 at zoom 2.
    expect(onScreen({ x: -15, y: 0, width: 230, height: 160 }, view, 400, 300)).toBe(true);
  });

  it('is false for a box well past any edge', () => {
    expect(onScreen({ x: 0, y: 0, width: 100, height: 300 }, view, 400, 300)).toBe(false);
    expect(onScreen({ x: -100, y: 0, width: 50, height: 50 }, view, 400, 300)).toBe(false);
  });

  it('follows the pan', () => {
    const panned = { x: -200, y: 0, zoom: 1 };
    expect(onScreen({ x: 250, y: 10, width: 100, height: 100 }, panned, 400, 300)).toBe(true);
    expect(onScreen({ x: 0, y: 10, width: 50, height: 50 }, panned, 400, 300)).toBe(false);
  });
});

describe('placedElsewhere', () => {
  const node = (id: string, x: number, y: number): Node => ({
    id,
    position: { x, y },
    data: {},
  });

  it('names placed nodes away from where the layout put them', () => {
    const nodes = [node('a', 20, 20), node('g', 212, 100), node('h', 229, 140)];
    const laid = { a: { x: 20, y: 20 }, g: { x: 53, y: 318 }, h: { x: 229, y: 140 } };
    expect(placedElsewhere(nodes, laid, new Set(['a', 'g']))).toEqual(new Set(['g']));
  });

  it('leaves out nodes that are not placed, since the layout moves them', () => {
    const nodes = [node('g', 212, 100)];
    expect(placedElsewhere(nodes, { g: { x: 53, y: 318 } }, new Set())).toEqual(new Set());
  });
});

describe('planFor', () => {
  const edit = (relayout: boolean) => ({ kind: 'edited' as const, relayout, handlesChanged: [] });

  it('lays out a first or replaced drawing, held or not', () => {
    expect(planFor({ kind: 'first' }, true)).toEqual({ relayout: true, pin: false });
    expect(planFor({ kind: 'replaced' }, true)).toEqual({ relayout: true, pin: false });
  });

  it('lays out an edit to the structure when nothing holds the nodes', () => {
    expect(planFor(edit(true), false)).toEqual({ relayout: true, pin: false });
  });

  it('pins the nodes instead when they are held, so a typed wire moves nothing', () => {
    expect(planFor(edit(true), true)).toEqual({ relayout: false, pin: true });
  });

  it('does nothing for an edit that changes no structure', () => {
    expect(planFor(edit(false), true)).toEqual({ relayout: false, pin: false });
    expect(planFor(edit(false), false)).toEqual({ relayout: false, pin: false });
  });
});
