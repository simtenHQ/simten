/**
 * FlowCanvas: draws a circuit with React Flow. Internal: `CircuitCanvas`
 * draws a simulation with it, and the drill-down draws each level with it.
 *
 * It draws and reports double-clicks, and holds no simulation. The nodes and
 * wires are built from the circuit alone (`circuit-to-flow.ts`) and read their
 * values from `values` as they render, so an update re-renders only the nodes
 * whose value changed (`values.ts`).
 */

import type { CircuitDefinitions } from '@simten/core/internal';
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  type Connection,
  type Edge,
  type EdgeChange,
  type FitViewOptions,
  getViewportForBounds,
  type Node,
  NodeToolbar,
  type OnNodesChange,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  useStoreApi,
  useUpdateNodeInternals,
} from '@xyflow/react';
import { Trash2 } from 'lucide-react';
import type React from 'react';
import {
  type CSSProperties,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { NodeData } from '../nodes';
import {
  type Projection,
  projectCircuit,
  SIDE_NODE_PREFIX,
  type WireData,
} from './circuit-to-flow';
import { type Change, classifyChange, type Shape } from './classify-change';
import { computeDagreLayout } from './dagre-layout';
import { elkLayout, loadElk, type MeasuredNode } from './elk-layout';
import { useDetectTheme } from './hooks/useDetectTheme';
import { useIsMobile } from './hooks/useIsMobile';
import { cleanCircuitLabels } from './label-utils';
import { EDGE_TYPES, NODE_TYPES } from './node-types';
import { type CanvasPoint, PartDrop } from './PartDrop';
import {
  type Box,
  freeSpot,
  type Placements,
  positionsFromLayout,
  updatePlacements,
} from './placements';
import type { SideNode } from './side-nodes';
import { useTrace, useTraceStore } from './trace';
import type { CircuitLayout, DrawnCircuit, DrawnNode, Positions } from './types';
import { type CanvasActions, CanvasContext, type ValueStore } from './values';
import { onScreen, placedElsewhere, planFor } from './view-keeping';
import { type WireEnd, wireOf } from './wiring';

/**
 * Frames the circuit: its nodes and its wires' corners, since a wire looping
 * back runs below or above every node and React Flow's own fit leaves it out.
 * `keepInView`: leave the view as it is if all of that is on screen already,
 * so a wire added doesn't zoom the canvas in or out under the pointer.
 */
function useFrame() {
  const { setViewport, getViewport, getNodes, getEdges, getNodesBounds } = useReactFlow();
  const store = useStoreApi();
  return useCallback(
    ({ keepInView = false } = {}) => {
      const bounds = getNodesBounds(getNodes());
      const corners = getEdges().flatMap((e) => (e.data as WireData | undefined)?.route ?? []);
      const xs = [bounds.x, bounds.x + bounds.width, ...corners.map((p) => p.x)];
      const ys = [bounds.y, bounds.y + bounds.height, ...corners.map((p) => p.y)];
      const [x, y] = [Math.min(...xs), Math.min(...ys)];
      const { width, height, minZoom, maxZoom } = store.getState();
      const framed = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
      if (keepInView && onScreen(framed, getViewport(), width, height)) return;
      // `fitBounds` takes its padding as a fraction only; the controls need it in pixels.
      setViewport(getViewportForBounds(framed, width, height, minZoom, maxZoom, FIT_PADDING));
    },
    [setViewport, getViewport, getNodes, getEdges, getNodesBounds, store],
  );
}

function CanvasControls({ onReset }: { onReset?: () => void }) {
  const { zoomIn, zoomOut } = useReactFlow();
  const frame = useFrame();
  const btn =
    'bg-[var(--embed-bg-tertiary)] hover:opacity-80 text-[var(--embed-text-secondary)] p-1.5 rounded border border-[var(--embed-border)] transition-colors';
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => zoomOut()} className={btn} title="Zoom out" aria-label="Zoom out">
        <svg
          className="w-4 h-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth={1.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14" />
        </svg>
      </button>
      <button onClick={() => zoomIn()} className={btn} title="Zoom in" aria-label="Zoom in">
        <svg
          className="w-4 h-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth={1.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <button onClick={() => frame()} className={btn} title="Fit view" aria-label="Fit view">
        <svg
          className="w-4 h-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15"
          />
        </svg>
      </button>
      {onReset && (
        // Words, not an icon: an arrow here read as Undo.
        <button
          type="button"
          onClick={onReset}
          className={`${btn} px-2 text-xs leading-4 font-medium`}
          title="Lay the circuit out again, left to right"
        >
          Tidy
        </button>
      )}
    </div>
  );
}

interface FlowCanvasProps {
  circuit: DrawnCircuit | null;
  /** What the circuit's components are. Nothing is drawn without them. */
  definitions: CircuitDefinitions | null;
  /** Where `circuit` sits in the session `values` come from: '' for its top level. */
  path?: string;
  /** The session's values, which each node reads its own from. */
  values: ValueStore;
  /** What clicks on the canvas do. Without them its switches and inputs are indicators. */
  actions?: CanvasActions;
  /** Controls for the top-left corner, such as "+ Add node". */
  toolbar?: React.ReactNode;
  /**
   * Takes parts dragged onto the canvas from a `DraggablePart`, such as the
   * items in `AddNodeButton`'s menu, with the point each was let go at. Return
   * the new node's name to have it placed there, with every other node pinned
   * where it is, through `onPlacementsChange`, as a new wire pins them.
   */
  onDropPart?: (circuit: string, at: CanvasPoint) => string | undefined;
  /** Consoles, UARTs and displays nested out of sight, drawn at the side. */
  sideNodes?: readonly SideNode[];
  draggable?: boolean;
  /**
   * @deprecated No effect. The canvas lays out again on any structural change
   * (a node, a pin or a wire) by itself, and an edit that changes none of
   * them, a comment, has nothing to lay out: doing it anyway moved every node
   * to the quick layout for a frame, on every keystroke.
   */
  autoLayout?: boolean;
  /**
   * Pre-computed node positions keyed by node label (or id, as fallback).
   * When provided, the layout engine is skipped entirely.
   */
  layout?: CircuitLayout;
  /**
   * Where people dragged nodes to, by label (or id). These win over the
   * layout, even one laid out again on a change, so only the nodes nobody
   * moved are laid out afresh. Given them, an edit lays nothing out again:
   * every node stays where it is until they're reset (see `CircuitCanvas`).
   */
  placements?: Placements;
  /** Called with every placement when a drag ends, and with none to reset the layout. */
  onPlacementsChange?: (next: Placements) => void;
  onNodeDoubleClick?: (nodeData: NodeData) => void;
  /** A node was clicked. The canvas also lights what feeds it. */
  onNodeClick?: (nodeData: NodeData) => void;
  /** The pointer moved onto a node, or off it (`null`). */
  onNodeHover?: (nodeData: NodeData | null) => void;
  height?: number | string;
  focus?: string | readonly string[];
  /** Theme for the canvas. Defaults to the page theme (`html.dark`). */
  theme?: 'light' | 'dark';
  /**
   * Allow single-finger pan on mobile. Default false — inline embeds need
   * the page to scroll naturally over them. Set to true inside modal/full-
   * screen contexts (drill-down inspector, fullscreen mode) where there's
   * no page scroll to compete with.
   */
  panOnMobile?: boolean;
  /**
   * Turns wiring on: dragging from an output pin to an input pin, or tapping
   * one then the other, reports the wire here. Return false when it wasn't
   * made. When it was, every node is pinned where it is, through
   * `onPlacementsChange`, so the new wire doesn't set the layout moving.
   */
  onWire?: (from: WireEnd, to: WireEnd) => boolean | undefined;
  /** A wire deleted: tap it, then its ×, or select it and press Delete. Pins nodes like `onWire`. */
  onUnwire?: (from: WireEnd, to: WireEnd) => boolean | undefined;
  /**
   * A node deleted, by name: tap it, then Delete above it, or select it and
   * press Delete. Return false when it wasn't. Pins the other nodes like `onWire`.
   */
  onDeleteNode?: (node: string) => boolean | undefined;
  /** Whether the node called `node` can be deleted. @default every node */
  canDeleteNode?: (node: string) => boolean;
}

/**
 * The canvas fills its container's width, and never collapses below this. A
 * container that sizes to its content gives the canvas nothing to fill: Vite's
 * starter centres `body` with flexbox, so `#root` is as wide as what's in it,
 * and a canvas that only fills would be 0px wide and draw nothing.
 */
/** Only an output into an input can be drawn. */
const isWire = (c: Connection | Edge) => wireOf(c) !== null;

export const CANVAS_WIDTH = { width: '100%', minWidth: 280 } as const;

/** Below this zoom an 11px pin label is too small to read, so the canvas drops them. */
const PIN_LABEL_MIN_ZOOM = 0.35;
/**
 * Room around the circuit when it's framed: clear of the controls in the top
 * and bottom corners (a 15px inset, a 28px button and a gap), and a margin
 * either side. A fraction alone put nodes under them on a short canvas.
 */
const FIT_PADDING: NonNullable<FitViewOptions['padding']> = {
  top: '56px',
  bottom: '56px',
  x: '10%',
};
const NO_ACTIONS: CanvasActions = {};
const NO_SIDE_NODES: readonly SideNode[] = [];
/** How far `focus` fades the nodes outside it. */
const FOCUS_DIM = 0.15;
/**
 * How long a first drawing waits for ELK before it shows the quick layout
 * instead, as it would on a slow connection's first visit. ELK moves it once
 * it arrives.
 */
const LAYOUT_WAIT_MS = 2000;
/** Room between the circuit and the consoles and displays drawn beside it. */
const SIDE_GAP = 60;

/** The nodes and wires to draw, and the shape that decides what kind of change they are. */
interface Drawing extends Projection {
  shape: Shape;
  /** The ids of the nodes drawn where they were placed. */
  placed: ReadonlySet<string>;
  /** Each node's placement key, its label or id, by id. */
  keys: ReadonlyMap<string, string>;
  /** The circuit's inputs and outputs, which the layout puts down its sides. */
  rails: ReadonlyMap<string, 'first' | 'last'>;
}

const NOTHING: Drawing = {
  nodes: [],
  edges: [],
  shape: { name: null, pins: new Map(), wires: '' },
  placed: new Set(),
  keys: new Map(),
  rails: new Map(),
};

/** Dims every node but those labelled in `focus`, and every wire touching none of them. */
function dimOutOfFocus(projection: Projection, focus: ReadonlySet<string>): Projection {
  const focused = new Set(
    projection.nodes.filter((n) => focus.has(n.data.label ?? n.id)).map((n) => n.id),
  );
  const fade = (on: boolean) => ({ opacity: on ? 1 : FOCUS_DIM, transition: 'opacity 0.2s' });
  return {
    nodes: projection.nodes.map((n) => ({
      ...n,
      style: { ...n.style, ...fade(focused.has(n.id)) },
    })),
    edges: projection.edges.map((e) => ({
      ...e,
      style: { ...e.style, ...fade(focused.has(e.source) || focused.has(e.target)) },
    })),
  };
}

/**
 * What only drives, like a switch, goes down the left; what only reads, like a
 * lamp, down the right. A constant is no input, and sits by what it feeds.
 */
function railOf(node: DrawnNode): 'first' | 'last' | undefined {
  if (node.inputs.length === 0) return node.componentRef === 'Constant' ? undefined : 'first';
  if (node.outputs.length === 0) return 'last';
  return undefined;
}

function shapeOf(name: string, { nodes, edges }: Projection): Shape {
  return {
    name,
    pins: new Map(
      nodes.map((n) => [n.id, `${n.data.inputNames.join('|')}>${n.data.outputNames.join('|')}`]),
    ),
    wires: edges
      .map((e) => `${e.source}.${e.sourceHandle}>${e.target}.${e.targetHandle}`)
      .sort()
      .join(','),
  };
}

/**
 * A redrawn node that was already on the canvas keeps what React Flow knows
 * about it (its measured handles) and, unless the circuit is laid out again,
 * where it was dragged to.
 */
function keepPositions(current: Node[], next: Node[], relayout: boolean): Node[] {
  const before = new Map(current.map((n) => [n.id, n]));
  return next.map((node) => {
    const prev = before.get(node.id);
    if (!prev) return node;
    return { ...prev, ...node, position: relayout ? node.position : prev.position };
  });
}

/** A wire redrawn in place keeps the route it had. */
function keepRoutes(current: Edge[], next: Edge[]): Edge[] {
  const routes = new Map(current.map((e) => [e.id, e.data?.route]));
  return next.map((e) => {
    const route = routes.get(e.id);
    return route ? { ...e, data: { ...e.data, route } } : e;
  });
}

/** A console, UART or display drawn beside the circuit (`sideNodes`), not laid out with it. */
const isSideNode = (node: Node) => node.id.startsWith(SIDE_NODE_PREFIX);

/** About the size of a gate, for a node not measured yet. */
const NEW_NODE = { width: 80, height: 70 };

/**
 * Nodes this drawing adds with no wires and no placement, among nodes that
 * have one. Laid out, such a node would go below the rest, out of the way,
 * since nothing connects it to them.
 */
function newcomers(before: readonly Node[], drawing: Drawing, held: boolean): Node[] {
  if (!held && drawing.placed.size === 0) return [];
  const had = new Set(before.map((n) => n.id));
  const wired = new Set(drawing.edges.flatMap((e) => [e.source, e.target]));
  return drawing.nodes.filter(
    (n) =>
      !had.has(n.id) &&
      !drawing.placed.has(n.id) &&
      !isSideNode(n) &&
      // Held, a new node goes in the view whether or not it came with wires,
      // since nothing is laid out around it.
      (held || !wired.has(n.id)),
  );
}

type Spots = ReadonlyMap<string, { x: number; y: number }>;
const NO_SPOTS: Spots = new Map();

/** `nodes` with those in `spots` moved there. */
const moveTo = (nodes: Node[], spots: Spots) =>
  spots.size === 0
    ? nodes
    : nodes.map((n) => {
        const spot = spots.get(n.id);
        return spot ? { ...n, position: spot } : n;
      });

/** `spots` as placements, by each node's key. */
function byKey(spots: Spots, keys: ReadonlyMap<string, string>): Placements {
  const placements: Placements = {};
  for (const [id, spot] of spots) {
    const key = keys.get(id);
    if (key) placements[key] = spot;
  }
  return placements;
}

/** Where each newcomer goes: the middle of the view, clear of the nodes there. */
function spotsFor(
  added: readonly Node[],
  before: readonly Node[],
  centre: { x: number; y: number },
) {
  const taken: Box[] = before
    .filter((n) => !isSideNode(n))
    .map((n) => ({
      ...n.position,
      width: n.measured?.width ?? NEW_NODE.width,
      height: n.measured?.height ?? NEW_NODE.height,
    }));
  const spots = new Map<string, { x: number; y: number }>();
  for (const node of added) {
    const spot = freeSpot(centre, NEW_NODE, taken);
    taken.push({ ...spot, ...NEW_NODE });
    spots.set(node.id, spot);
  }
  return spots;
}

type GetInternalNode = ReturnType<typeof useReactFlow>['getInternalNode'];

/** A node as React Flow measured it, with each pin where React Flow ends its wires. */
function measure(node: Node, getInternalNode: GetInternalNode): Omit<MeasuredNode, 'rail'> | null {
  const internal = getInternalNode(node.id);
  const { width, height } = internal?.measured ?? {};
  const bounds = internal?.internals.handleBounds;
  if (!internal || !width || !height || !bounds) return null;
  const pins = [
    ...(bounds.target ?? []).map((h) => ({
      handle: h.id ?? '',
      side: 'in' as const,
      at: { x: h.x, y: h.y + h.height / 2 },
    })),
    ...(bounds.source ?? []).map((h) => ({
      handle: h.id ?? '',
      side: 'out' as const,
      at: { x: h.x + h.width, y: h.y + h.height / 2 },
    })),
  ];
  return { id: node.id, width, height, pins };
}

/**
 * Nodes moved to their laid-out positions, except placed ones, with the side
 * nodes moved to stay clear of the circuit's new right edge.
 */
function placeAll(
  nodes: Node[],
  positions: Positions,
  placed: ReadonlySet<string>,
  getInternalNode: GetInternalNode,
): Node[] {
  const moved = nodes.map((n) => {
    const position = positions[n.id];
    return position && !placed.has(n.id) ? { ...n, position } : n;
  });
  const right = Math.max(
    0,
    ...moved
      .filter((n) => !isSideNode(n))
      .map((n) => n.position.x + (getInternalNode(n.id)?.measured.width ?? 0)),
  );
  return moved.map((n) =>
    isSideNode(n) ? { ...n, position: { x: right + SIDE_GAP, y: n.position.y } } : n,
  );
}

export const FlowCanvas = memo(function FlowCanvas({
  circuit,
  definitions,
  path = '',
  values,
  actions = NO_ACTIONS,
  sideNodes = NO_SIDE_NODES,
  layout,
  placements: given,
  onPlacementsChange: onGiven,
  focus,
  autoLayout: _autoLayout,
  ...view
}: FlowCanvasProps) {
  // A page that doesn't keep placements itself gets them kept here, for as
  // long as the canvas is up, so a dragged node stays put through edits.
  const [own, setOwn] = useState<Placements>({});
  const placements = given ?? own;
  const onPlacementsChange = onGiven ?? setOwn;
  const focusLabels = useMemo(
    () => (focus === undefined ? null : new Set(typeof focus === 'string' ? [focus] : focus)),
    [focus],
  );
  const drawing = useMemo((): Drawing => {
    if (!circuit || !definitions) return NOTHING;
    const cleaned = cleanCircuitLabels(circuit);
    const placed = positionsFromLayout(cleaned, placements);
    const positions = {
      ...(layout ? positionsFromLayout(cleaned, layout) : computeDagreLayout(cleaned)),
      ...placed,
    };
    const projected = projectCircuit(cleaned, positions, definitions, path, sideNodes);
    const drawn = focusLabels ? dimOutOfFocus(projected, focusLabels) : projected;
    return {
      ...drawn,
      shape: shapeOf(cleaned.name, drawn),
      placed: new Set(Object.keys(placed)),
      keys: new Map(cleaned.nodes.map((n) => [n.id, n.label || n.id])),
      rails: new Map(
        cleaned.nodes.flatMap((n) => {
          const rail = railOf(n);
          return rail ? [[n.id, rail] as const] : [];
        }),
      ),
    };
  }, [circuit, definitions, path, sideNodes, layout, placements, focusLabels]);

  // A different circuit starts React Flow over: keyed at the provider, so its
  // store (handle registry, cached edge routes) goes too. Keying <ReactFlow>
  // alone kept stale handle ids from the previous circuit, which bent the
  // wires when a paste-over shared input/output names with it.
  const [shown, setShown] = useState<{
    drawing: Drawing;
    change: Change;
    generation: number;
    placements?: Placements;
    /** An edit that keeps every node where it is, rather than laying them out again. */
    held: boolean;
  }>(() => ({ drawing, change: { kind: 'first' }, generation: 0, placements, held: false }));
  /** The placements this canvas last reported, which are already where React Flow drew them. */
  const reported = useRef(placements);
  if (shown.drawing !== drawing) {
    // A drag's own placements change nothing on screen; any others (a reset) lay it out again.
    const reset = placements !== shown.placements && placements !== reported.current;
    const change = classifyChange(shown.drawing.shape, drawing.shape, reset);
    const generation = shown.generation + (change.kind === 'replaced' ? 1 : 0);
    // A page that keeps placements has said where nodes are matters, so an
    // edit to the code leaves them there too, as a wire drawn on the canvas
    // does. Only Tidy or a reset lays them out again.
    const held = given !== undefined && change.kind === 'edited' && !reset;
    setShown({ drawing, change, generation, placements, held });
    // A different circuit starts without the last one's drags.
    if (change.kind === 'replaced' && !given && Object.keys(own).length > 0) setOwn({});
  }

  const place = useCallback(
    (moved: Node[], also: Placements = {}) => {
      const { keys } = shown.drawing;
      const at = moved.flatMap((n) => {
        const key = keys.get(n.id);
        return key ? [[key, n.position] as const] : [];
      });
      const placed = updatePlacements(placements, new Set(keys.values()), Object.fromEntries(at));
      const next = { ...placed, ...also };
      reported.current = next;
      onPlacementsChange?.(next);
    },
    [shown.drawing, placements, onPlacementsChange],
  );
  const resetLayout = useCallback(() => onPlacementsChange?.({}), [onPlacementsChange]);

  // Start fetching ELK while the sandbox compiles, so it's ready for the first drawing.
  useEffect(() => {
    if (!layout) loadElk().catch(() => {});
  }, [layout]);

  const open = view.onNodeDoubleClick;
  const trace = useTraceStore();
  const context = useMemo(
    () => ({ values, actions: { ...actions, open }, trace }),
    [values, actions, open, trace],
  );
  return (
    <CanvasContext.Provider value={context}>
      <ReactFlowProvider key={shown.generation}>
        <FlowCanvasInner
          {...view}
          laysOut={!layout}
          drawing={shown.drawing}
          change={shown.change}
          held={shown.held}
          focusLabels={focusLabels}
          empty={!circuit}
          onPlace={place}
          onResetLayout={shown.drawing.placed.size > 0 ? resetLayout : undefined}
          partDefinitions={definitions}
        />
      </ReactFlowProvider>
    </CanvasContext.Provider>
  );
});

interface FlowCanvasInnerProps
  extends Pick<
    FlowCanvasProps,
    | 'draggable'
    | 'onNodeDoubleClick'
    | 'onNodeClick'
    | 'onNodeHover'
    | 'height'
    | 'theme'
    | 'panOnMobile'
    | 'toolbar'
    | 'onDropPart'
    | 'onWire'
    | 'onUnwire'
    | 'onDeleteNode'
    | 'canDeleteNode'
  > {
  drawing: Drawing;
  change: Change;
  /** Keep every node where it is through this edit, placing new ones in view. */
  held: boolean;
  focusLabels: ReadonlySet<string> | null;
  empty: boolean;
  /** Lay the nodes out with ELK once they're measured. Off for a caller's fixed `layout`. */
  laysOut: boolean;
  /** Called with the nodes moved when a drag ends, and any placed by name besides. */
  onPlace?: (moved: Node[], also?: Placements) => void;
  /** Shown as a button while any node is placed. */
  onResetLayout?: () => void;
  /** The circuit's definitions, to draw a part being dragged on. */
  partDefinitions?: CircuitDefinitions | null;
}

function FlowCanvasInner({
  drawing,
  change,
  held,
  focusLabels,
  empty,
  laysOut,
  onPlace,
  onResetLayout,
  partDefinitions,
  draggable = true,
  onNodeDoubleClick,
  onNodeClick,
  onNodeHover,
  height = '100%',
  theme: themeProp,
  panOnMobile = false,
  toolbar,
  onDropPart,
  onWire,
  onUnwire,
  onDeleteNode,
  canDeleteNode,
}: FlowCanvasInnerProps) {
  const detectedTheme = useDetectTheme();
  const theme = themeProp ?? detectedTheme;
  const isMobile = useIsMobile();
  // A boolean, so zooming only re-renders the canvas when it crosses the line.
  const pinLabelsReadable = useStore((s) => s.transform[2] >= PIN_LABEL_MIN_ZOOM);
  /** The canvas's box, which a part dragged from a menu has to be let go over. */
  const box = useRef<HTMLDivElement>(null);

  // React Flow's own copy, which it moves nodes in as they're dragged.
  const [nodes, setNodes] = useState<Node[]>(drawing.nodes);
  const [edges, setEdges] = useState<Edge[]>(drawing.edges);
  const { fitView, getInternalNode, getNodes, screenToFlowPosition } = useReactFlow();
  const frame = useFrame();
  // The placed nodes now, for a layout that lands after a node was placed.
  const placedNow = useRef(drawing.placed);
  placedNow.current = drawing.placed;
  const updateNodeInternals = useUpdateNodeInternals();

  // Once the nodes have rendered and their pins are measured, ELK lays them
  // out. A first drawing stays hidden until then, so it appears once, where
  // it belongs. A placed node stays where someone put it.
  //
  // `pending` is the wires the layout is for. Until React Flow's own copy is
  // those, it still holds the drawing before, which is no use to lay out.
  const pending = useRef<Edge[] | null>(laysOut ? edges : null);
  const pass = useRef(0);
  /** The pass whose positions were just set, to frame and show once React Flow has them. */
  const laidOut = useRef<number | null>(null);
  /** Whether the layout pending is for an edit, which keeps the view if it can. */
  const forEdit = useRef(false);
  const [hidden, setHidden] = useState(laysOut);
  useEffect(() => {
    if (pending.current !== edges) return;
    const laid = nodes.filter((n) => !isSideNode(n));
    const measured = laid.flatMap((n) => {
      const size = measure(n, getInternalNode);
      return size ? [{ ...size, rail: drawing.rails.get(n.id) }] : [];
    });
    // Measuring a node changes `nodes`, which runs this again.
    if (measured.length === 0 || measured.length < laid.length) return;
    pending.current = null;
    const mine = ++pass.current;
    const wires = edges.flatMap((e) =>
      e.sourceHandle && e.targetHandle
        ? [{ ...e, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle }]
        : [],
    );
    elkLayout(measured, wires).then(
      ({ positions, routes }) => {
        if (mine !== pass.current) return;
        setNodes((current) => placeAll(current, positions, placedNow.current, getInternalNode));
        const moved = placedElsewhere(getNodes(), positions, placedNow.current);
        setEdges((current) =>
          current.map((e) => ({
            ...e,
            data: {
              ...e.data,
              route: moved.has(e.source) || moved.has(e.target) ? undefined : routes[e.id],
            },
          })),
        );
        laidOut.current = mine;
      },
      (error) => {
        console.warn('[canvas] ELK layout failed; keeping the quick layout', error);
        if (mine === pass.current) setHidden(false);
      },
    );
  }, [nodes, edges, getInternalNode, getNodes, drawing]);

  // React Flow's store takes new nodes in an effect of its own, which runs
  // before this one, so the view frames where the nodes are now.
  useEffect(() => {
    if (laidOut.current === null || laidOut.current !== pass.current || nodes.length === 0) return;
    laidOut.current = null;
    frame({ keepInView: forEdit.current });
    setHidden(false);
  }, [nodes, frame]);

  useEffect(() => {
    if (!hidden || drawing.nodes.length === 0) return;
    const timer = setTimeout(() => setHidden(false), LAYOUT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [hidden, drawing]);

  const newSpots = useCallback(
    (before: Node[]) => {
      const added = newcomers(before, drawing, held);
      const rect = box.current?.getBoundingClientRect();
      if (added.length === 0 || !rect) return NO_SPOTS;
      const centre = screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      return spotsFor(added, before, centre);
    },
    [drawing, held, screenToFlowPosition],
  );

  // A new drawing on the same React Flow: an edit, or the first circuit after none.
  const applied = useRef(drawing);
  useLayoutEffect(() => {
    if (applied.current === drawing) return;
    applied.current = drawing;
    // Nodes and edges in the same commit, so React Flow never routes the new
    // wires against the old nodes.
    // Laid out again by ELK, the nodes wait where they are for it rather than
    // jumping to the quick layout for a frame first. A fixed `layout` moves them now.
    // A node added on its own, from the Add node menu say, goes in the middle
    // of the view and is pinned there, as if it had been dropped there.
    const before = getNodes();
    const spots = change.kind === 'edited' ? newSpots(before) : NO_SPOTS;
    const { relayout, pin } = planFor(change, held);
    setNodes((current) =>
      change.kind === 'edited'
        ? moveTo(keepPositions(current, drawing.nodes, relayout && !laysOut), spots)
        : drawing.nodes,
    );
    if (pin || spots.size > 0) onPlace?.(pin ? before : [], byKey(spots, drawing.keys));
    // Kept in place, a wire keeps its route; WireEdge drops one whose ends moved.
    const next = relayout ? drawing.edges : keepRoutes(edges, drawing.edges);
    setEdges(next);
    if (laysOut && relayout) {
      pending.current = next;
      pass.current++;
      forEdit.current = change.kind === 'edited';
      if (change.kind === 'first') setHidden(true);
    }
    if (change.kind !== 'edited') return;
    // Pins added or removed: React Flow measures handles once, so measure again.
    if (change.handlesChanged.length > 0) {
      requestAnimationFrame(() => updateNodeInternals(change.handlesChanged));
    }
    // Laid out again: the diagram's extent changed, so the old viewport no
    // longer frames it (adding an input grew the switch column off the bottom).
    // ELK frames its own layout once it lands.
    if (relayout && !laysOut && drawing.nodes.length > 0) {
      requestAnimationFrame(() => fitView({ padding: FIT_PADDING }));
    }
  }, [
    drawing,
    change,
    held,
    fitView,
    updateNodeInternals,
    laysOut,
    edges,
    getNodes,
    newSpots,
    onPlace,
  ]);

  const onNodesChange: OnNodesChange = useCallback((changes) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  const handleNodeDoubleClick = useCallback(
    (_event: React.MouseEvent, node: Node) => onNodeDoubleClick?.(node.data as NodeData),
    [onNodeDoubleClick],
  );
  const handleNodeEnter = useCallback(
    (_event: React.MouseEvent, node: Node) => onNodeHover?.(node.data as NodeData),
    [onNodeHover],
  );
  const handleNodeLeave = useCallback(() => onNodeHover?.(null), [onNodeHover]);
  // A wire made or deleted pins every node where it is, so the changed wires
  // don't set the layout moving under the pointer. In the same update as the
  // change, so the pins are in place before the new drawing arrives.
  const pinAll = useCallback(() => onPlace?.(getNodes()), [onPlace, getNodes]);
  // A part dropped: it goes where it was let go, and nothing else moves for it.
  const dropPart = useMemo(
    () =>
      onDropPart &&
      ((circuit: string, at: CanvasPoint) => {
        const name = onDropPart(circuit, at);
        if (name) onPlace?.(getNodes(), { [name]: at });
        return name;
      }),
    [onDropPart, onPlace, getNodes],
  );
  const connect = useCallback(
    (c: Connection) => {
      const wire = wireOf(c);
      if (wire && onWire?.(wire.from, wire.to) !== false) pinAll();
    },
    [onWire, pinAll],
  );
  const unwire = useMemo(
    () =>
      onUnwire &&
      ((from: WireEnd, to: WireEnd) => {
        if (onUnwire(from, to) !== false) pinAll();
      }),
    [onUnwire, pinAll],
  );
  // Wires remember being selected, so a selected one can show its ×.
  const selectEdges = useCallback(
    (changes: EdgeChange[]) =>
      setEdges((es) =>
        applyEdgeChanges(
          changes.filter((c) => c.type === 'select'),
          es,
        ),
      ),
    [],
  );
  // The node that can be deleted now: the one selected, alone, if it's allowed.
  const picked = nodes.filter((n) => n.selected);
  const doomed =
    onDeleteNode && picked.length === 1 && picked[0] && !isSideNode(picked[0])
      ? (drawing.keys.get(picked[0].id) ?? null)
      : null;
  const deletable = doomed !== null && (canDeleteNode?.(doomed) ?? true) ? doomed : null;
  const deleteNode = useCallback(
    (name: string) => {
      // The rest stay where they are, as they do when a wire goes.
      const id = [...drawing.keys].find(([, key]) => key === name)?.[0];
      if (onDeleteNode?.(name) !== false) onPlace?.(getNodes().filter((n) => n.id !== id));
    },
    [onDeleteNode, onPlace, getNodes, drawing],
  );
  const deleteSelected = (e: React.KeyboardEvent) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (deletable) {
      e.preventDefault();
      deleteNode(deletable);
      return;
    }
    if (!unwire) return;
    const selected = edges.find((edge) => edge.selected);
    const wire = selected && wireOf(selected);
    if (!wire) return;
    e.preventDefault();
    unwire(wire.from, wire.to);
  };
  // Wires on this canvas, and only this one, can be deleted from their ×.
  const parent = useContext(CanvasContext);
  const context = useMemo(
    () => (unwire ? { ...parent, actions: { ...parent.actions, unwire } } : parent),
    [parent, unwire],
  );

  const traceHandlers = useTrace(
    edges,
    nodes,
    useCallback((node: Node) => onNodeClick?.(node.data as NodeData), [onNodeClick]),
  );

  return (
    <CanvasContext.Provider value={context}>
      <div
        ref={box}
        data-embed-theme={theme}
        onKeyDown={deleteSelected}
        // Pins style themselves for wiring off this (`BaseNode`).
        data-wiring={onWire ? '' : undefined}
        className="bg-[var(--embed-bg-primary)] overflow-hidden relative"
        style={
          {
            height,
            ...CANVAS_WIDTH,
            '--simten-pin-labels': pinLabelsReadable ? 'block' : 'none',
          } as CSSProperties
        }
        aria-label="Circuit diagram"
      >
        <ReactFlow
          {...traceHandlers}
          className={hidden ? 'invisible' : undefined}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={onNodesChange}
          onNodeDoubleClick={handleNodeDoubleClick}
          onNodeMouseEnter={onNodeHover ? handleNodeEnter : undefined}
          onNodeMouseLeave={onNodeHover ? handleNodeLeave : undefined}
          onNodeDragStop={(_event, _node, moved) => onPlace?.(moved)}
          fitView
          minZoom={0.1}
          maxZoom={3}
          fitViewOptions={{
            padding: FIT_PADDING,
            ...(focusLabels && {
              nodes: nodes.filter((n) => focusLabels.has((n.data as NodeData).label ?? n.id)),
            }),
          }}
          nodesDraggable={draggable && !isMobile}
          nodesConnectable={!!onWire}
          onConnect={onWire ? connect : undefined}
          isValidConnection={isWire}
          connectionRadius={28}
          onEdgesChange={unwire ? selectEdges : undefined}
          elementsSelectable={true}
          selectionOnDrag={false}
          panOnDrag={!isMobile || panOnMobile}
          zoomOnScroll={true}
          zoomOnPinch={true}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          proOptions={{ hideAttribution: true }}
          deleteKeyCode={null}
          panActivationKeyCode={null}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1}
            color="var(--embed-dot-color)"
          />
          {deletable && picked[0] && (
            // A button as well as the key, for a touch screen with no keyboard.
            <NodeToolbar nodeId={picked[0].id} isVisible position={Position.Top}>
              <button
                type="button"
                onClick={() => deleteNode(deletable)}
                aria-label={`Delete ${deletable}`}
                className="flex items-center gap-1 rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] px-2 py-1 text-xs text-[var(--embed-text-secondary)] transition-colors hover:text-[var(--embed-text-primary)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
                Delete
              </button>
            </NodeToolbar>
          )}
          {toolbar && (
            <Panel position="top-left">
              {dropPart ? (
                <PartDrop canvas={box} definitions={partDefinitions} onDrop={dropPart}>
                  {toolbar}
                </PartDrop>
              ) : (
                toolbar
              )}
            </Panel>
          )}
          <Panel position="bottom-left">
            <CanvasControls onReset={onResetLayout} />
          </Panel>
        </ReactFlow>
        {empty && (
          <div className="absolute inset-0 flex items-center justify-center text-[var(--embed-text-muted)]">
            No circuit
          </div>
        )}
      </div>
    </CanvasContext.Provider>
  );
}
