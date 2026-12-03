/**
 * Placements: where someone dragged parts to, by node label (or id). They win
 * over the layout engine for those parts, so a part stays where it was put
 * while everything around it is laid out again.
 */

import type { CircuitLayout, DrawnCircuit, Positions } from './types';

export type Placements = Record<string, { x: number; y: number }>;

/** Positions by node id from positions by label, then by id. A node missing from them is left out. */
export function positionsFromLayout(circuit: DrawnCircuit, layout: CircuitLayout): Positions {
  const positions: Positions = {};
  for (const node of circuit.nodes) {
    const position = layout[node.label || node.id] ?? layout[node.id];
    if (position) positions[node.id] = position;
  }
  return positions;
}

/**
 * `placements` with `moved` written over them, keeping only those whose key
 * is in `keys`, the parts still drawn. A part renamed or deleted is forgotten
 * here, the next time anything is placed.
 */
export function updatePlacements(
  placements: Placements,
  keys: ReadonlySet<string>,
  moved: Placements,
): Placements {
  const kept = Object.entries(placements).filter(([key]) => keys.has(key));
  return { ...Object.fromEntries(kept), ...moved };
}
