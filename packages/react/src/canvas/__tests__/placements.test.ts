/**
 * Placements: positions people dragged parts to, read by label then id, and
 * forgotten for parts no longer drawn the next time any are written.
 */

import { bit, circuit } from '@simten/core';
import { internalsOf } from '@simten/core/internal';
import { And, Not } from '@simten/core/std';
import { describe, expect, it } from 'vitest';
import { positionsFromLayout, updatePlacements } from '../placements';

const Pair = circuit('Pair', {
  inputs: { a: bit },
  outputs: { y: bit },
  nodes: { g: And, n: Not },
  connect: ({ inputs, outputs, nodes: { g, n } }) => [
    inputs.a.to(g.a, g.b),
    g.out.to(n.in),
    n.out.to(outputs.y),
  ],
});
const { ir } = internalsOf(Pair);

describe('positionsFromLayout', () => {
  it('reads each node by label, then id, and leaves out nodes it has no position for', () => {
    const [g, n] = ir.nodes;
    const positions = positionsFromLayout(ir, {
      [g.label || g.id]: { x: 1, y: 2 },
      gone: { x: 9, y: 9 },
    });
    expect(positions).toEqual({ [g.id]: { x: 1, y: 2 } });
    expect(positions[n.id]).toBeUndefined();
  });
});

describe('updatePlacements', () => {
  it('writes the moved parts over the rest and drops parts no longer drawn', () => {
    const next = updatePlacements(
      { g: { x: 0, y: 0 }, n: { x: 5, y: 5 }, removed: { x: 9, y: 9 } },
      new Set(['g', 'n']),
      { n: { x: 50, y: 60 } },
    );
    expect(next).toEqual({ g: { x: 0, y: 0 }, n: { x: 50, y: 60 } });
  });
});
