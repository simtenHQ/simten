/**
 * Wiring on the canvas: what a connection drawn between two pins means as a
 * wire in code, and whether it can be drawn at all.
 *
 * Pins carry their port in their handle id (`out-a`, `in-b`, from
 * `BaseNode`), and on a circuit drawn whole a node's id is its name in
 * `nodes: {}`, so a connection reads straight back as `from.to(to)`.
 *
 * An input that already has a driver isn't refused here: the drop goes
 * through, and `insertWire` says which wire drives it.
 */

import type { CircuitIR } from '@simten/core/internal';

/** One end of a wire: a node by its name in `nodes: {}`, and one of its ports. */
export interface WireEnd {
  node: string;
  port: string;
}

/** A drawn connection, as React Flow reports one or holds it as an edge. */
export interface Drawn {
  source: string | null;
  target: string | null;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

const portOf = (handle: string | null | undefined, side: 'in' | 'out') =>
  handle?.startsWith(`${side}-`) ? handle.slice(side.length + 1) : null;

/** The wire a connection stands for: an output into an input, or null. */
export function wireOf(c: Drawn): { from: WireEnd; to: WireEnd } | null {
  const fromPort = portOf(c.sourceHandle, 'out');
  const toPort = portOf(c.targetHandle, 'in');
  if (!c.source || !c.target || !fromPort || !toPort) return null;
  return { from: { node: c.source, port: fromPort }, to: { node: c.target, port: toPort } };
}

type PortType = CircuitIR['inputs'][number]['portType'];
const widthOf = (t: PortType) => (t.kind === 'bus' ? t.width : 1);

/**
 * Each port's width in `circuit`, as compiled, for `insertWire`'s `widthOf`:
 * a node's own ports (a `Splitter({ width: 4 })` knows it's 4 wide), or with
 * `node: ''` the circuit's inputs as a source and outputs as a target.
 * Undefined for a node or port the compile doesn't have.
 */
export function portWidths(circuit: CircuitIR) {
  return (end: WireEnd, side: 'from' | 'to'): number | undefined => {
    const node = end.node === '' ? null : circuit.nodes.find((n) => n.id === end.node);
    const ports =
      end.node === ''
        ? side === 'from'
          ? circuit.inputs
          : circuit.outputs
        : side === 'from'
          ? node?.outputs
          : node?.inputs;
    const port = ports?.find((p) => p.name === end.port);
    return port ? widthOf(port.portType) : undefined;
  };
}
