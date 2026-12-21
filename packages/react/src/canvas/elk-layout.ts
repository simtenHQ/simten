/**
 * ELK layout: parts in columns with the circuit's inputs down the left and its
 * outputs down the right, each in the order they were declared, and every wire
 * routed at right angles in a track of its own.
 *
 * It runs on the parts as React Flow measured them, so each pin is exactly
 * where its dot is drawn and a wire ends on it, whatever kind of part it is.
 * ELK itself is about 470 KB, so it loads on first use (`loadElk`), which the
 * canvas starts as it mounts, while the sandbox compiles the circuit.
 */

import type { ELK, ElkNode } from 'elkjs/lib/elk-api';
import type { Positions } from './types';

export interface XY {
  x: number;
  y: number;
}

/** A part as drawn: its size, and where each pin's wire ends, from its top left. */
export interface MeasuredPart {
  id: string;
  width: number;
  height: number;
  /** A circuit input goes in the first column, an output in the last. */
  rail?: 'first' | 'last';
  pins: { handle: string; side: 'in' | 'out'; at: XY }[];
}

export interface LaidWire {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface Laid {
  positions: Positions;
  /** Each wire's corners, from its source pin to its target pin. */
  routes: Record<string, XY[]>;
}

/** Room between columns. */
const LAYER_GAP = 70;

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  // One set of columns for the whole circuit, wired up or not, so the rails hold.
  'elk.separateConnectedComponents': 'false',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': String(LAYER_GAP),
  'elk.spacing.edgeEdge': '10',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  'elk.spacing.edgeNode': '16',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.padding': '[top=20,left=20,bottom=20,right=20]',
};

const RAIL = { first: 'FIRST', last: 'LAST' } as const;

const portId = (part: string, handle: string) => `${part}\u0000${handle}`;

/**
 * The graph ELK lays out. Parts keep their circuit order down each column,
 * so the rails read in the order the ports were declared, as a truth table does.
 */
export function elkGraph(parts: readonly MeasuredPart[], wires: readonly LaidWire[]): ElkNode {
  const ports = new Set<string>();
  const children = parts.map((part) => ({
    id: part.id,
    width: part.width,
    height: part.height,
    layoutOptions: {
      'elk.portConstraints': 'FIXED_POS',
      ...(part.rail && { 'elk.layered.layering.layerConstraint': RAIL[part.rail] }),
    },
    ports: part.pins.map((pin) => {
      const id = portId(part.id, pin.handle);
      ports.add(id);
      return {
        id,
        ...pin.at,
        width: 0,
        height: 0,
        layoutOptions: { 'elk.port.side': pin.side === 'in' ? 'WEST' : 'EAST' },
      };
    }),
  }));
  const edges = wires.flatMap((wire) => {
    const source = portId(wire.source, wire.sourceHandle);
    const target = portId(wire.target, wire.targetHandle);
    return ports.has(source) && ports.has(target)
      ? [{ id: wire.id, sources: [source], targets: [target] }]
      : [];
  });
  return { id: 'root', layoutOptions: OPTIONS, children, edges };
}

/**
 * Positions and wire routes from ELK's answer. ELK moves a pin drawn outside
 * its part onto the part's edge, at the same height, so a route keeps ELK's
 * corners but starts and ends on the pins as drawn.
 */
export function fromElk(
  laid: ElkNode,
  parts: readonly MeasuredPart[],
  wires: readonly LaidWire[],
): Laid {
  const positions: Positions = {};
  for (const child of laid.children ?? [])
    positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  const pin = (part: string, handle: string): XY | undefined => {
    const at = parts.find((p) => p.id === part)?.pins.find((p) => p.handle === handle)?.at;
    const origin = positions[part];
    return at && origin && { x: origin.x + at.x, y: origin.y + at.y };
  };
  const bends = new Map((laid.edges ?? []).map((e) => [e.id, e.sections?.[0]?.bendPoints ?? []]));
  const routes: Laid['routes'] = {};
  for (const wire of wires) {
    const from = pin(wire.source, wire.sourceHandle);
    const to = pin(wire.target, wire.targetHandle);
    const corners = bends.get(wire.id);
    if (from && to && corners) routes[wire.id] = [from, ...corners, to];
  }
  besideTheRest(parts, positions);
  return { positions, routes };
}

/**
 * Unwired, the whole circuit is one column, first and last alike. The outputs
 * still go right of the rest, centred on it. Moved after routing, so a wire
 * into one no longer fits its route and draws stepped.
 */
function besideTheRest(parts: readonly MeasuredPart[], positions: Positions) {
  const span = (of: readonly MeasuredPart[]) => {
    const at = of.map((p) => ({ p, at: positions[p.id] ?? { x: 0, y: 0 } }));
    return {
      right: Math.max(...at.map(({ p, at }) => at.x + p.width)),
      middle:
        (Math.min(...at.map(({ at }) => at.y)) +
          Math.max(...at.map(({ p, at }) => at.y + p.height))) /
        2,
    };
  };
  const outputs = parts.filter((p) => p.rail === 'last');
  const rest = parts.filter((p) => p.rail !== 'last');
  if (outputs.length === 0 || rest.length === 0) return;
  const before = span(rest);
  if (outputs.every((p) => (positions[p.id]?.x ?? 0) >= before.right)) return;
  const dy = before.middle - span(outputs).middle;
  for (const part of outputs) {
    const at = positions[part.id];
    if (at) positions[part.id] = { x: before.right + LAYER_GAP, y: at.y + dy };
  }
}

let elk: Promise<ELK> | undefined;

/** ELK, loaded once. Calling it early starts the download. */
export function loadElk(): Promise<ELK> {
  elk ??= import('elkjs/lib/elk.bundled.js').then((m) => new m.default());
  // A failed download can be tried again next time.
  elk.catch(() => {
    elk = undefined;
  });
  return elk;
}

/**
 * Layouts already worked out, by the graph that was laid out. A part's insides
 * draw the same graph every time it's opened, and so does every instance of
 * the same part, so most layouts after the first are a lookup. Oldest first,
 * so the least recently used goes when it's full.
 */
const laidOut = new Map<string, Promise<Laid>>();
const REMEMBERED = 64;

export function elkLayout(
  parts: readonly MeasuredPart[],
  wires: readonly LaidWire[],
): Promise<Laid> {
  const graph = elkGraph(parts, wires);
  const key = JSON.stringify(graph);
  const known = laidOut.get(key);
  if (known) {
    laidOut.delete(key);
    laidOut.set(key, known);
    return known;
  }
  const laid = loadElk()
    .then((engine) => engine.layout(graph))
    .then((out) => fromElk(out, parts, wires));
  laidOut.set(key, laid);
  // A failed layout can be tried again next time.
  laid.catch(() => laidOut.delete(key));
  if (laidOut.size > REMEMBERED) laidOut.delete(laidOut.keys().next().value as string);
  return laid;
}
