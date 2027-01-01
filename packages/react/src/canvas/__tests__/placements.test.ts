/**
 * Placements: positions people dragged nodes to, read by label then id, and
 * forgotten for nodes no longer drawn the next time any are written.
 */

import { bit, circuit } from '@simten/core';
import { internalsOf } from '@simten/core/internal';
import { And, Not } from '@simten/core/std';
import { describe, expect, it } from 'vitest';
import { freeSpot, positionsFromLayout, updatePlacements } from '../placements';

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
  it('writes the moved nodes over the rest and drops nodes no longer drawn', () => {
    const next = updatePlacements(
      { g: { x: 0, y: 0 }, n: { x: 5, y: 5 }, removed: { x: 9, y: 9 } },
      new Set(['g', 'n']),
      { n: { x: 50, y: 60 } },
    );
    expect(next).toEqual({ g: { x: 0, y: 0 }, n: { x: 50, y: 60 } });
  });
});

describe('freeSpot', () => {
  const size = { width: 80, height: 70 };

  it('centres the node on the point when nothing is there', () => {
    expect(freeSpot({ x: 200, y: 100 }, size, [])).toEqual({ x: 160, y: 65 });
  });

  it('moves off a node in the way, below it first', () => {
    const inTheWay = { x: 160, y: 65, width: 80, height: 70 };
    expect(freeSpot({ x: 200, y: 100 }, size, [inTheWay])).toEqual({ x: 160, y: 65 + 90 });
  });

  it('goes above when below is taken too', () => {
    const taken = [
      { x: 160, y: 65, width: 80, height: 70 },
      { x: 160, y: 155, width: 80, height: 70 },
    ];
    expect(freeSpot({ x: 200, y: 100 }, size, taken)).toEqual({ x: 160, y: 65 - 90 });
  });

  it('falls back to the centre when every spot is taken', () => {
    const wall = [{ x: -1000, y: -5000, width: 3000, height: 10000 }];
    expect(freeSpot({ x: 200, y: 100 }, size, wall)).toEqual({ x: 160, y: 65 });
  });
});
