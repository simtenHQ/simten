/**
 * Placements: where someone dragged nodes to, by node label (or id). They win
 * over the layout engine for those nodes, so a node stays where it was put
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
 * is in `keys`, the nodes still drawn. A node renamed or deleted is forgotten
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

/** A node's box on the canvas. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far apart the spots tried for a new node are, and how many tries. */
const SPOT_STEP = 90;
const SPOT_TRIES = 12;
/** Room kept around a node another one is put beside. */
const SPOT_MARGIN = 16;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width + SPOT_MARGIN &&
  b.x < a.x + a.width + SPOT_MARGIN &&
  a.y < b.y + b.height + SPOT_MARGIN &&
  b.y < a.y + a.height + SPOT_MARGIN;

/**
 * Where to put a node of `size` near `centre`, clear of `taken`: the centre
 * itself if it's free, then below it and above it, further each time. The centre
 * when nowhere near it is free, since a node on top of another is still on
 * screen, where the player can drag it.
 */
export function freeSpot(
  centre: { x: number; y: number },
  size: { width: number; height: number },
  taken: readonly Box[],
): { x: number; y: number } {
  const corner = { x: centre.x - size.width / 2, y: centre.y - size.height / 2 };
  for (let i = 0; i < SPOT_TRIES; i++) {
    const shift = Math.ceil(i / 2) * SPOT_STEP * (i % 2 === 0 ? -1 : 1);
    const spot = { x: corner.x, y: corner.y + shift };
    if (!taken.some((box) => overlaps({ ...spot, ...size }, box))) return spot;
  }
  return corner;
}
