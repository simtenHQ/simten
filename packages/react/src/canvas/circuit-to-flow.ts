/**
 * Circuit to React Flow: turns a circuit, its node positions and the
 * definitions behind it into the nodes and wires the canvas draws. Values are
 * not part of it. Each node and wire carries the session key it reads its
 * value from, and reads it when it renders (`values.ts`), so this runs once
 * per circuit, not once per update.
 */

import type { CircuitDefinitions, PortPath } from '@simten/core/internal';
import { hasMadeOf } from '@simten/core/std';
import type { Edge, Node as ReactFlowNode } from '@xyflow/react';
import type { NodeData, PixelSource } from '../nodes';
import { PIN_PITCH } from '../nodes/BaseNode';
import { nodeWidth } from './dagre-layout';
import type { SidePart } from './side-parts';
import type { DrawnCircuit, DrawnNode, Positions } from './types';

/** Buses draw heavier than single bits, as on a schematic. Width isn't shown, only bit vs bus. */
const WIRE_STROKE = { BIT: 2, BUS: 4 };

/** What a wire reads: its source's value, or when the session has none there, its target's. */
export interface WireData extends Record<string, unknown> {
  keys: [string | undefined, string | undefined];
  /**
   * Which turn point the wire takes among the wires into the same part, from
   * the middle: -0.5 and 0.5 for two wires. Each wire into a part gets its own,
   * so two of them never share a vertical run and read as joined. See
   * `assignLanes`.
   */
  lane?: number;
  /** A bus's width, for its hover label. Undefined for a single bit. */
  width?: number;
}

/** A wire as `assignLanes` sees it: where it starts and ends, and the part it goes into. */
export interface LaneWire {
  id: string;
  target: string;
  sourceY: number;
  targetY: number;
}

/**
 * A distinct lane for every wire into each part, by wire id.
 *
 * Wires into one part are ranked, then spread evenly around the middle. The
 * rank makes same-side wires nest instead of crossing: of two wires dropping
 * onto a part, the one from lower down turns first; of two climbing, the one
 * from higher up does. Dropping wires rank before climbing ones. A pair that
 * has to cross (one dropping to the lower pin, one climbing to the upper)
 * still gets two lanes, so they cross once rather than running together.
 */
export function assignLanes(wires: readonly LaneWire[]): Map<string, number> {
  const byTarget = new Map<string, LaneWire[]>();
  for (const wire of wires) {
    const list = byTarget.get(wire.target) ?? [];
    list.push(wire);
    byTarget.set(wire.target, list);
  }
  const lanes = new Map<string, number>();
  const rank = (w: LaneWire) => (w.targetY > w.sourceY ? -w.sourceY : w.sourceY);
  for (const group of byTarget.values()) {
    const sorted = [...group].sort((a, b) => rank(a) - rank(b));
    sorted.forEach((wire, index) => {
      lanes.set(wire.id, index - (sorted.length - 1) / 2);
    });
  }
  return lanes;
}

/**
 * Roughly where a pin sits vertically, from its part's laid-out position.
 * Only used to rank wires against each other, so a pin pitch per pin is close
 * enough; the exact height comes from React Flow once it's drawn.
 */
function pinEstimate(
  node: DrawnNode | undefined,
  at: Positions[string] | undefined,
  port: string,
  side: 'in' | 'out',
): number {
  const pins = side === 'in' ? node?.inputs : node?.outputs;
  const index = Math.max(0, pins?.findIndex((p) => p.name === port) ?? 0);
  return (at?.y ?? 0) + (index + 1) * PIN_PITCH;
}

function getNodeTypeForComponent(
  componentRef: string,
  inputCount: number,
  outputCount: number,
  isComposite: boolean,
): string {
  const typeMap: Record<string, string> = {
    Switch: 'inputNode',
    Input: 'numericInputNode',
    Led: 'outputNode',
    And: 'logicGateNode',
    Or: 'logicGateNode',
    Not: 'logicGateNode',
    Nand: 'logicGateNode',
    Nor: 'logicGateNode',
    Xor: 'logicGateNode',
    Xnor: 'logicGateNode',
    Buffer: 'logicGateNode',
    DFlipFlop: 'logicGateNode',
    Register: 'registerNode',
    RAM: 'ramNode',
    ROM: 'romNode',
    HexDisplay: 'outputNode',
    SevenSegment: 'outputNode',
    Screen: 'screenNode',
    RasterDisplay: 'rasterDisplayNode',
    PaletteDisplay: 'paletteDisplayNode',
    Console: 'consoleNode',
    UART_TX: 'uartTxNode',
    NIC_FIFO: 'nicFifoNode',
    Constant: 'logicGateNode',
    RV32I_InstrMem: 'rv32iInstrMemNode',
    DualPortROM: 'rv32iInstrMemNode',
    Eth_FrameInput: 'ethFrameInputNode',
  };

  if (typeMap[componentRef]) return typeMap[componentRef];

  // Composites always render as a generic gate box. The shape-based heuristics
  // below only apply to primitives — a composite with 0 inputs (e.g. an internal
  // counter that streams bytes) shouldn't be coerced into a toggle.
  if (isComposite) return 'logicGateNode';

  if (inputCount === 0 && outputCount > 0) return 'inputNode';
  if (inputCount > 0 && outputCount === 0) return 'outputNode';
  if (inputCount > 0 && outputCount > 0) return 'logicGateNode';

  return 'default';
}

/** The pin each kind of control or indicator shows the value of. */
const SHOWS: Record<string, 'out' | 'in'> = {
  Switch: 'out',
  Input: 'out',
  Led: 'in',
  HexDisplay: 'in',
  SevenSegment: 'in',
};

/**
 * Where the values of one drawn circuit are in its session. `path` is where
 * the circuit sits in the session: '' for its top level.
 */
class SessionKeys {
  private readonly prefix: string;
  private readonly byId: Map<string, DrawnNode>;

  constructor(
    private readonly circuit: DrawnCircuit,
    private readonly definitions: CircuitDefinitions,
    private readonly path: string,
  ) {
    this.prefix = path ? `${path}.` : '';
    this.byId = new Map(circuit.nodes.map((n) => [n.id, n]));
  }

  /** A node's path in the session. */
  pathOf(node: DrawnNode): string {
    return node.path ?? `${this.prefix}${node.id}`;
  }

  /** The session key that holds the value on one end of a wire, if there is one. */
  of(end: PortPath): string | undefined {
    const node = this.byId.get(end.nodeId);
    if (!node) return undefined;
    if (node.port !== undefined) return this.ofPort(node);
    const path = this.pathOf(node);
    // The circuit drawn as one box is the session's top level, whose ports are keyed by name.
    if (path === '') return end.portName;
    return walk(end.portName, node.componentRef, path, this.definitions, new Set());
  }

  /**
   * A port's node reads the port. At the session's top level that's the
   * port's name. Inside a composite the port was flattened away, so it
   * reads the other end of its first wire into the composite's insides.
   */
  private ofPort(node: DrawnNode): string | undefined {
    if (this.path === '') return node.port;
    for (const c of this.circuit.connections) {
      const other =
        c.source.nodeId === node.id ? c.target : c.target.nodeId === node.id ? c.source : null;
      // An input wired straight to an output has no inside to read.
      if (!other || this.byId.get(other.nodeId)?.port !== undefined) continue;
      const key = this.of(other);
      if (key) return key;
    }
    return undefined;
  }
}

/**
 * The session key for `port` of the node at `path`, looking through composite
 * boundaries.
 *
 * The drawing shows the unelaborated circuit, where a composite is one node
 * with ports. The session's values come from the flattened netlist, where that
 * boundary has been dissolved: a `HalfAdder` named `h1` has `h1.x1.out` and
 * `h1.a1.out`, and no `h1.carry` at all. So a wire between two composites had
 * neither end in the map and drew as undefined while the simulation carried a
 * good 1 along it.
 *
 * This walks inward instead: for an output port, to the internal connection
 * that drives it; for an input port, to one it feeds. It stops at a primitive,
 * whose ports the session has. Depth is bounded by nesting, and `seen` stops a
 * malformed circuit from looping forever.
 */
function walk(
  port: string,
  componentRef: string,
  path: string,
  definitions: CircuitDefinitions,
  seen: Set<string>,
): string | undefined {
  const key = `${path}.${port}`;
  const inner = definitions.resolveCircuit(componentRef);
  if (!inner || inner.implementation?.kind === 'primitive') return key;
  if (seen.has(key)) return undefined;
  seen.add(key);

  // A circuit's own ports use `nodeId: ''` inside its definition. An output is
  // driven by an internal source; an input drives internal targets.
  for (const conn of inner.connections) {
    const end =
      conn.target.nodeId === '' && conn.target.portName === port
        ? conn.source
        : conn.source.nodeId === '' && conn.source.portName === port
          ? conn.target
          : null;
    const node = end && inner.nodes.find((n) => n.id === end.nodeId);
    if (!end || !node) continue;
    const found = walk(end.portName, node.componentRef, `${path}.${node.id}`, definitions, seen);
    if (found) return found;
  }
  return undefined;
}

/**
 * Where a Screen reads its pixels: the RAM wired to its `dataIn`, or through a
 * multiplexer, the RAM on the input its select line picks.
 */
function pixelSourceOf(
  screen: DrawnNode,
  circuit: DrawnCircuit,
  keys: SessionKeys,
): PixelSource | undefined {
  const driver = (nodeId: string, portName: string) => {
    const conn = circuit.connections.find(
      (c) => c.target.nodeId === nodeId && c.target.portName === portName,
    );
    return conn && circuit.nodes.find((n) => n.id === conn.source.nodeId);
  };
  const ram = (node: DrawnNode | undefined) =>
    node?.componentRef === 'DualPortRAM' ? keys.pathOf(node) : undefined;

  const source = driver(screen.id, 'dataIn');
  if (source?.componentRef === 'DualPortRAM') return { memory: keys.pathOf(source) };
  if (source?.componentRef !== 'Mux') return undefined;
  const select = keys.of({ nodeId: source.id, portName: 'sel' });
  if (!select) return undefined;
  return { select, memories: [ram(driver(source.id, 'in0')), ram(driver(source.id, 'in1'))] };
}

function projectNode(
  node: DrawnNode,
  position: { x: number; y: number },
  circuit: DrawnCircuit,
  definitions: CircuitDefinitions,
  keys: SessionKeys,
): ReactFlowNode<NodeData> | null {
  const componentDef = definitions.resolveCircuit(node.componentRef);
  if (!componentDef) return null;

  const isComposite = componentDef.implementation.kind === 'composite';
  const shows = SHOWS[node.componentRef];
  const pin = shows === 'out' ? node.outputs[0] : shows === 'in' ? node.inputs[0] : undefined;

  return {
    id: node.id,
    type: getNodeTypeForComponent(
      node.componentRef,
      node.inputs.length,
      node.outputs.length,
      isComposite,
    ),
    position,
    data: {
      nodeId: node.id,
      path: keys.pathOf(node),
      componentRef: node.componentRef,
      label: node.label,
      inputCount: node.inputs.length,
      outputCount: node.outputs.length,
      inputNames: node.inputs.map((p) => p.name),
      outputNames: node.outputs.map((p) => p.name),
      isComposite,
      // Eval-only primitives with a gate-level reference build can also be
      // opened. Kept out of `isComposite` so the node still renders as itself.
      hasReference: !isComposite && hasMadeOf(node.componentRef),
      arguments: node.arguments,
      showPortLabels: node.port === undefined,
      valueKey: pin && keys.of({ nodeId: node.id, portName: pin.name }),
      pixelSource: node.componentRef === 'Screen' ? pixelSourceOf(node, circuit, keys) : undefined,
    },
    selectable: true,
    deletable: false,
  };
}

/** Heights the side parts are stacked by: a console or UART, and a display. */
const SIDE_HEIGHT = { text: 250, display: 600 };

/**
 * Consoles, UARTs and displays nested inside composites, drawn as nodes of
 * their own at the side, so their output shows on the top-level canvas.
 */
function sideNodes(parts: readonly SidePart[], x: number): ReactFlowNode<NodeData>[] {
  let y = 50;
  return parts.map((part, index) => {
    const segments = part.path.split('.');
    const shortLabel = segments.length > 1 ? segments.slice(-2).join('.') : part.path;
    const position = { x, y };
    const base = {
      id: `__virtual_side_${index}`,
      position,
      selected: false,
      selectable: false,
      deletable: false,
    };
    if (part.kind === 'PaletteDisplay') {
      y += SIDE_HEIGHT.display;
      return {
        ...base,
        type: 'paletteDisplayNode',
        data: {
          nodeId: part.path,
          path: part.path,
          componentRef: 'PaletteDisplay',
          label: shortLabel,
          arguments: part.arguments,
          inputCount: 4,
          outputCount: 0,
          inputNames: ['x', 'y', 'color', 'we'],
          outputNames: [],
        },
      };
    }
    y += SIDE_HEIGHT.text;
    const isUart = part.kind === 'UART_TX';
    return {
      ...base,
      type: isUart ? 'uartTxNode' : 'consoleNode',
      data: {
        nodeId: part.path,
        path: part.path,
        componentRef: part.kind,
        label: isUart ? `UART (${shortLabel})` : `Console (${shortLabel})`,
        inputCount: isUart ? 4 : 2,
        outputCount: 1,
        inputNames: isUart ? ['addr', 'write_data', 'mem_read', 'mem_write'] : ['data', 'we'],
        outputNames: isUart ? ['read_data'] : ['text'],
      },
    };
  });
}

export interface Projection {
  nodes: ReactFlowNode<NodeData>[];
  edges: Edge<WireData>[];
}

/**
 * The nodes and wires for `circuit`, which sits at `path` in its session.
 * A node without a position isn't drawn. `sideParts` are the consoles, UARTs
 * and displays nested out of sight, to draw at the side.
 */
export function projectCircuit(
  circuit: DrawnCircuit,
  positions: Positions,
  definitions: CircuitDefinitions,
  path = '',
  sideParts: readonly SidePart[] = [],
): Projection {
  const keys = new SessionKeys(circuit, definitions, path);

  const nodes: ReactFlowNode<NodeData>[] = [];
  for (const node of circuit.nodes) {
    const position = positions[node.id];
    if (!position) {
      console.warn(
        `[projection] node '${node.id}' (${node.componentRef}) has no layout metadata, skipping render`,
      );
      continue;
    }
    const projected = projectNode(node, position, circuit, definitions, keys);
    if (projected) nodes.push(projected);
  }
  // The side column starts right of everything drawn.
  const right = Math.max(
    0,
    ...circuit.nodes.map((n) => (positions[n.id]?.x ?? 0) + nodeWidth(n.componentRef)),
  );
  nodes.push(...sideNodes(sideParts, right + 60));

  const byId = new Map(circuit.nodes.map((n) => [n.id, n]));
  const lanes = assignLanes(
    circuit.connections.map((c) => ({
      id: c.id,
      target: c.target.nodeId,
      sourceY: pinEstimate(
        byId.get(c.source.nodeId),
        positions[c.source.nodeId],
        c.source.portName,
        'out',
      ),
      targetY: pinEstimate(
        byId.get(c.target.nodeId),
        positions[c.target.nodeId],
        c.target.portName,
        'in',
      ),
    })),
  );
  const edges = circuit.connections.map(
    (connection): Edge<WireData> => ({
      id: connection.id,
      type: 'wire',
      source: connection.source.nodeId,
      target: connection.target.nodeId,
      sourceHandle: `out-${connection.source.portName}`,
      targetHandle: `in-${connection.target.portName}`,
      data: {
        keys: [keys.of(connection.source), keys.of(connection.target)],
        lane: lanes.get(connection.id) ?? 0,
        width: connection.portType.kind === 'bus' ? connection.portType.width : undefined,
      },
      style: {
        strokeWidth: connection.portType.kind === 'bus' ? WIRE_STROKE.BUS : WIRE_STROKE.BIT,
      },
      animated: false,
      // Left selectable: React Flow ignores the pointer on a wire that can't be
      // selected or clicked, and hovering a wire shows its net. Nothing is
      // kept on selecting one, since the canvas takes no edge changes.
      deletable: false,
    }),
  );

  return { nodes, edges };
}
