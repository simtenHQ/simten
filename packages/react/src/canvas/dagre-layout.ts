/**
 * Dagre layout computation — synchronous, no I/O.
 *
 * Uses @dagrejs/dagre (~30 KB gzip) for Sugiyama-style layered layouts
 * — the right shape for digital circuits with their natural left-to-right
 * data flow. Dagre returns node positions as CENTER coordinates; we
 * convert to top-left to match React Flow's expected convention.
 */

import dagre from '@dagrejs/dagre';
import { pinColumnHeight, pinLabelGutter } from '../nodes/BaseNode';
import { GATE_LABEL_HEIGHT, GATE_WIDTH, gateHeight, isShapedGate } from '../nodes/gate-shapes';
import type { DrawnCircuit, DrawnNode, Positions } from './types';

/** Node size constants by component type. Used to feed dagre. */
const NODE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  Switch: { width: 140, height: 110 },
  Input: { width: 140, height: 80 },
  Led: { width: 100, height: 110 },
  Output: { width: 100, height: 80 },
  HexDisplay: { width: 100, height: 80 },
  SevenSegment: { width: 100, height: 80 },
  Screen: { width: 200, height: 200 },
  RasterDisplay: { width: 200, height: 200 },
  PaletteDisplay: { width: 560, height: 560 },
  Console: { width: 380, height: 220 },
  Register: { width: 120, height: 80 },
  RAM: { width: 120, height: 80 },
  ROM: { width: 120, height: 80 },
  DualPortRAM: { width: 140, height: 100 },
};

const DEFAULT_DIMENSIONS = { width: 160, height: 80 };

function getDimensions(componentRef: string) {
  return NODE_DIMENSIONS[componentRef] ?? DEFAULT_DIMENSIONS;
}

/** A part's drawn width, as the layout reserves it. */
export function nodeWidth(componentRef: string): number {
  return getDimensions(componentRef).width;
}

/** Roughly one character of the node's name and component text. */
const TITLE_CHAR_WIDTH = 7;

/** The "double-click to inspect" line under a box that opens. */
const DRILL_CAPTION_WIDTH = 100;

/**
 * The size a node will render at, for spacing. A block's height follows its
 * busier pin column and its width makes room for both columns of pin labels,
 * the same sums `BaseNode` uses, so a 9-output block isn't laid out as if it
 * were 80px tall and then drawn on top of its neighbour.
 */
function nodeDimensions(node: DrawnNode, opens: boolean) {
  // A gate drawn as its shape is a fixed size: its name sits above it and its
  // pin names inside it, so neither widens it.
  if (isShapedGate(node.componentRef) && node.port === undefined) {
    return { width: GATE_WIDTH, height: GATE_LABEL_HEIGHT + gateHeight(node.inputs.length) };
  }
  const base = getDimensions(node.componentRef);
  const pins = Math.max(node.inputs.length, node.outputs.length);
  const height = Math.max(base.height, pinColumnHeight(pins));
  // A port's switch or lamp shows no pin labels.
  if (node.port !== undefined) return { width: base.width, height };
  const title = Math.max((node.label ?? node.id).length, node.componentRef.length);
  const middle = Math.max(title * TITLE_CHAR_WIDTH, opens ? DRILL_CAPTION_WIDTH : 0);
  const labelled =
    pinLabelGutter(node.inputs.map((p) => p.name)) +
    pinLabelGutter(node.outputs.map((p) => p.name)) +
    middle;
  return { width: Math.max(base.width, labelled), height };
}

/**
 * Compute dagre layout for a circuit, left to right. Returns node positions by
 * id, in top-left coordinates. `opens` says which components draw as a box
 * that can be opened, which is wider for its caption.
 *
 * Synchronous — dagre.layout() does no I/O. Callers can use the result
 * immediately on first render.
 */
export function computeDagreLayout(
  circuit: DrawnCircuit,
  opens: (componentRef: string) => boolean = () => false,
): Positions {
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: 'LR',
    nodesep: 60,
    ranksep: 90,
    marginx: 20,
    marginy: 20,
  });
  g.setDefaultEdgeLabel(() => ({}));

  // Add nodes with their dimensions.
  const nodeIds = new Set<string>();
  for (const node of circuit.nodes) {
    const dims = nodeDimensions(node, opens(node.componentRef));
    g.setNode(node.id, { width: dims.width, height: dims.height });
    nodeIds.add(node.id);
  }

  // Add edges. Dagre doesn't track per-port connections, so we just
  // record source→target. Skip connections whose endpoints aren't real
  // nodes (e.g. circuit-level input/output ports) — calling setEdge with
  // unknown ids would auto-create dimensionless phantom nodes and crash
  // dagre's layout passes.
  for (const conn of circuit.connections) {
    if (!nodeIds.has(conn.source.nodeId) || !nodeIds.has(conn.target.nodeId)) continue;
    g.setEdge(conn.source.nodeId, conn.target.nodeId);
  }

  // Synchronous; no I/O.
  dagre.layout(g);

  const positions: Positions = {};
  for (const node of circuit.nodes) {
    const laid = g.node(node.id);
    if (!laid) continue;
    // Dagre returns center; convert to top-left.
    positions[node.id] = { x: laid.x - laid.width / 2, y: laid.y - laid.height / 2 };
  }

  return positions;
}
