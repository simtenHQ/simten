/**
 * What kind of change a new drawing is, which decides what the canvas keeps.
 *
 * - `first`: there was nothing drawn before. Draw it.
 * - `replaced`: a different circuit (a new name, or fewer than half the nodes
 *   survive). Start React Flow over, so nothing of the old one lingers.
 * - `edited`: the same circuit, edited. Lay it out again if its structure
 *   changed at all, a node, a pin or a wire, or when `force`d by a layout
 *   reset (`relayout`); an edit that changed none of them, a comment, say,
 *   keeps every position. Nodes someone dragged keep their places either way. Re-measure the nodes whose pins
 *   changed (`handlesChanged`).
 */

/** What the change is decided on: the circuit's name, each node's pins by id, and its wires. */
export interface Shape {
  name: string | null;
  /** Node id to its pins, `in1|in2>out1`. */
  pins: ReadonlyMap<string, string>;
  /** Every wire, `node.pin>node.pin`, sorted, so the same wires read the same. */
  wires: string;
}

export type Change =
  | { kind: 'first' }
  | { kind: 'replaced' }
  | { kind: 'edited'; relayout: boolean; handlesChanged: string[] };

export function classifyChange(prev: Shape, next: Shape, force = false): Change {
  if (prev.pins.size === 0) return { kind: 'first' };

  let survived = 0;
  for (const id of next.pins.keys()) if (prev.pins.has(id)) survived++;
  const added = next.pins.size - survived;
  const removed = prev.pins.size - survived;

  // Fewer than half the ids survive on the larger side. Using the larger side
  // makes it symmetric: a small to big swap (undo restoring a larger circuit)
  // scores the same as big to small, so a few survivors don't keep stale
  // positions while the new nodes land in a fresh layout, which overlapped
  // switches on undo. A rename or two stays above the line, an edit.
  const replaced = survived / Math.max(prev.pins.size, next.pins.size) < 0.5;
  if (prev.name !== next.name || replaced) return { kind: 'replaced' };

  const handlesChanged: string[] = [];
  for (const [id, pins] of next.pins) {
    const before = prev.pins.get(id);
    if (before !== undefined && before !== pins) handlesChanged.push(id);
  }
  // Laid out for different nodes or wires, the kept positions draw the new
  // ones badly: a wire typed in after its nodes took a stepped detour across
  // a column laid out with no wires at all. Placed nodes stay put regardless.
  const relayout =
    force || added > 0 || removed > 0 || handlesChanged.length > 0 || prev.wires !== next.wires;
  return { kind: 'edited', relayout, handlesChanged };
}
