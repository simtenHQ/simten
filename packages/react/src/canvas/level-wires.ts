/**
 * Levelling wires after layout.
 *
 * Layout centres parts of different heights on each other, so a wire from a
 * NAND's output to a NOT's input runs a few pixels off level and draws with a
 * jog. Pin positions are only exact once the parts have rendered, so this runs
 * on measured pins: a part fed by one wire moves up or down until its pin is
 * level with the pin feeding it. Left to right, so a chain lines up end to end.
 */

/** A pin on a part, as React Flow names its handle. */
export interface PinRef {
  node: string;
  handle: string;
}

export interface WireEnds {
  source: PinRef;
  target: PinRef;
}

/**
 * Further than this and the part stays put: the wire is meant to climb or
 * drop, and moving the part that far would push it into its neighbours.
 */
export const MAX_LEVEL_SHIFT = 24;

/**
 * How far to move each part, by id, so the single wire into it runs level.
 *
 * `pinY` gives a pin's measured height on the canvas, or undefined if it
 * hasn't rendered. `order` is every part that may move, left to right, so a
 * part's source has already moved by the time the part itself is levelled; a
 * part left out of it stays put. Parts with more than one wire in stay put
 * too: they can't be level with all of them.
 */
export function levelShifts(
  wires: readonly WireEnds[],
  pinY: (pin: PinRef) => number | undefined,
  order: readonly string[],
  maxShift = MAX_LEVEL_SHIFT,
): Map<string, number> {
  const into = new Map<string, WireEnds[]>();
  for (const wire of wires) {
    const list = into.get(wire.target.node) ?? [];
    list.push(wire);
    into.set(wire.target.node, list);
  }

  const shifts = new Map<string, number>();
  for (const node of order) {
    const feeding = into.get(node);
    if (feeding?.length !== 1) continue;
    const [wire] = feeding;
    if (wire.source.node === node) continue;
    const from = pinY(wire.source);
    const to = pinY(wire.target);
    if (from === undefined || to === undefined) continue;
    const dy = from + (shifts.get(wire.source.node) ?? 0) - to;
    if (dy !== 0 && Math.abs(dy) <= maxShift) shifts.set(node, dy);
  }
  return shifts;
}
