/**
 * CircuitCanvas: draws a running circuit.
 *
 *   const sim = useSimulation(HalfAdder);
 *   <CircuitCanvas simulation={sim} />
 *
 * It shows its own loading and error states. A circuit with ports is drawn
 * from the inside, with a switch or number input on each input port and a
 * lamp or display on each output (`ports-view.ts`). Clicking a switch, or
 * typing into a number input, calls the simulation's actions.
 * Double-clicking a composite opens its insides as a live view of the same
 * simulation, with breadcrumbs (`CompositeInspectorDialog`). Clicking a node
 * lights what feeds it, and hovering a wire lights its net (`trace.tsx`).
 * Everything else here is how it looks.
 */

import {
  type CircuitDefinitions,
  type CircuitIR,
  getStdLibrary,
  type PeripheralValue,
} from '@simten/core/internal';
import {
  type ReactElement,
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useByValue } from '../lib/useByValue';
import type { NodeData } from '../nodes';
import type { UseSimulationResult } from '../sandbox/useSimulation';
import { CanvasError } from './CanvasError';
import { CompositeInspectorDialog, type LevelOptions } from './CompositeInspectorDialog';
import { resolveDrillTarget } from './drill-target';
import { type CanvasEdits, type EditAt, editsFor } from './edits';
import { CANVAS_WIDTH, FlowCanvas } from './FlowCanvas';
import { useDetectTheme } from './hooks/useDetectTheme';
import type { CanvasPoint } from './PartDrop';
import type { Placements } from './placements';
import { hasPorts, portsView, withPortCircuits } from './ports-view';
import { rectOfNode } from './reveal';
import { type SideNode, sideNodes } from './side-nodes';
import type { DrawnCircuit, DrawnNode, InspectorFrame } from './types';
import { type CanvasActions, useValueStore } from './values';
import type { WireEnd } from './wiring';

export interface CircuitCanvasProps {
  /** What `useSimulation` returned. */
  simulation: UseSimulationResult;
  /** @default '100%' */
  height?: number | string;
  /** Defaults to the page's (`html.dark`). */
  theme?: 'light' | 'dark';
  /**
   * Node positions by label (or id), to skip the layout engine. A circuit with
   * ports is drawn with its ports' switches and lamps named after the ports.
   */
  layout?: Record<string, { x: number; y: number }>;
  /**
   * Where people dragged nodes to, by label (or id), keyed like `layout`.
   * They win over the layout engine, so only the nodes nobody moved are
   * laid out again. Keep them with `onPlacementsChange`
   * to let drags survive an edit or a reload.
   */
  placements?: Record<string, { x: number; y: number }>;
  /**
   * Called with every placement when a drag ends, without those for nodes no
   * longer drawn, and with `{}` from the canvas's "Tidy" button.
   */
  onPlacementsChange?: (next: Record<string, { x: number; y: number }>, at: EditAt) => void;
  /**
   * Where people dragged nodes inside each circuit opened in the drill-down,
   * by circuit name, kept like `placements` and reported through
   * `onPlacementsChange` with the circuit in `at`. Copies of one circuit
   * share them, as they share its code. Without it, those levels keep their
   * own until they close.
   */
  placementsInside?: Record<string, Record<string, { x: number; y: number }>>;
  /**
   * Whether a circuit of the page's own can be edited where it's opened,
   * such as one a level hands over finished. Circuits the code doesn't
   * define (the library's) never can. @default every circuit the code defines
   */
  canEdit?: (circuit: string) => boolean;
  /** Called with the circuit on show whenever it changes: the top level, or the one opened. */
  onCircuitShown?: (at: EditAt) => void;
  /** Dim every node but these, by label. */
  focus?: string | string[];
  /** Let people drag nodes. @default true */
  draggable?: boolean;
  /**
   * @deprecated No effect. The canvas lays the circuit out again on any change
   * to its nodes, pins or wires by itself, and leaves it be for one that
   * touches none of them, such as a comment.
   */
  autoLayout?: boolean;
  /**
   * Called when someone loads a program onto an instruction memory or ROM on
   * the canvas or in a composite opened from it (an empty map to clear it),
   * with the memory's path. Loading a program starts a new run: pass the
   * contents in `useSimulation`'s `memory`.
   */
  onLoadMemory?: (path: string, contents: Map<number, number>) => void;
  /**
   * Called with a node's label when someone clicks it on the canvas, or in the
   * circuit's own level of the drill-down, so a page can show where the node
   * is declared. The canvas lights what feeds the node either way.
   */
  onNodeClick?: (label: string, at: EditAt) => void;
  /**
   * Called when a node's insides open in the drill-down, so a page can see
   * which circuits people look inside. The canvas reports nothing itself.
   */
  onNodeOpen?: (node: OpenedNode) => void;
  /**
   * The node open in the drill-down, as its dotted path (`cpu.alu`), '' for
   * none. Give it with `onOpenNodeChange` to keep the open node in a URL:
   * the canvas opens down to it, and reports each node opened or closed.
   */
  openNode?: string;
  onOpenNodeChange?: (path: string) => void;
  /**
   * Controls for the canvas's top-left corner, inset like its zoom controls,
   * such as `AddNodeButton` from `@simten/react/code-editor`. A function is
   * called with the circuit on show, the top level or one opened in the
   * drill-down, so its controls can add to that one (`into`).
   */
  toolbar?: ReactNode | ((at: EditAt) => ReactNode);
  /**
   * Takes parts dragged onto the canvas, by mouse or touch, from the items
   * of an `AddNodeButton` in `toolbar` (or any `DraggablePart` in it): called
   * with the circuit, the point it was let go at, and the circuit it was
   * dropped into. Return the new node's name and it's placed at that point,
   * with every other node pinned, through `onPlacementsChange`.
   */
  onDropPart?: (circuit: string, point: CanvasPoint, into: EditAt) => string | undefined;
  /**
   * Turns wiring on: a wire drawn from an output pin to an input pin, by
   * dragging or by tapping one then the other, is reported here, by node name
   * and port. Pair it with `insertWire` from `@simten/react/code-editor`, and
   * return false when the wire wasn't made. When it was, every node is pinned,
   * through `onPlacementsChange`, so nothing moves under the pointer. A pin on
   * a port's switch or lamp is the circuit's own port, `node: ''`.
   *
   * Offered on the top level and on any circuit of the page's own opened in
   * the drill-down; `at` says which, for `insertWire`'s `into`. Not inside a
   * library circuit or a reference build, which aren't in the page's code.
   */
  onWire?: (from: WireEnd, to: WireEnd, at: EditAt) => boolean | undefined;
  /** A wire deleted from the canvas. Pair it with `removeWire`. Same limits as `onWire`. */
  onUnwire?: (from: WireEnd, to: WireEnd, at: EditAt) => boolean | undefined;
  /**
   * Turns deleting nodes on: a node tapped, then its Delete button, or
   * selected and Delete pressed, is reported here by name. Return false when
   * it wasn't deleted. Where wiring is, and never a port's switch or lamp.
   */
  onDeleteNode?: (node: string, at: EditAt) => boolean | undefined;
  /** Whether the node called `node` can be deleted, such as one a level needs. @default every node */
  canDeleteNode?: (node: string, at: EditAt) => boolean;
}

/** A node whose insides were opened in the drill-down. */
export interface OpenedNode {
  /** Its circuit, such as `HalfAdder`. */
  circuit: string;
  /** How deep: 1 for a node on the canvas, 2 for a node inside that, and so on. */
  depth: number;
  /** Whether Simten's standard library has a circuit of this name, rather than only the page's circuit. */
  library: boolean;
  /** Whether this is the gate-level build of a primitive, opened from the primitive. */
  reference: boolean;
}

const inLibrary = (circuit: string) =>
  getStdLibrary().definitions.resolveCircuit(circuit) !== undefined;

function opened(frame: InspectorFrame, depth: number): OpenedNode {
  return {
    circuit: frame.componentName,
    depth,
    library: inLibrary(frame.componentName),
    reference: frame.reference !== undefined,
  };
}

/**
 * Consoles, UARTs and displays the canvas doesn't draw as nodes of their own,
 * by session path: nested inside a composite, or inside the box. Kept by
 * value, so it changes only when the set of them does, not on every update.
 */
function useSideNodes(
  peripherals: ReadonlyMap<string, PeripheralValue>,
  drawn: DrawnCircuit | null,
  circuit: CircuitIR | null,
  definitions: CircuitDefinitions | null,
): readonly SideNode[] {
  const onCanvas = new Set(drawn?.nodes.map((n) => n.id));
  return useByValue(sideNodes(peripherals, onCanvas, circuit, definitions));
}

const EMPTY: Placements = {};

/** How long the pointer rests on a node before its insides are got ready. */
const REST_MS = 150;

export function CircuitCanvas({
  simulation,
  height = '100%',
  theme: themeProp,
  layout,
  placements,
  onPlacementsChange,
  placementsInside,
  canEdit,
  onCircuitShown,
  focus,
  draggable,
  autoLayout,
  onLoadMemory,
  onNodeClick,
  onNodeOpen,
  openNode,
  onOpenNodeChange,
  toolbar,
  onDropPart,
  onWire,
  onUnwire,
  onDeleteNode,
  canDeleteNode,
}: CircuitCanvasProps): ReactElement {
  const { state, actions } = simulation;
  const { circuit, definitions } = state;
  const detectedTheme = useDetectTheme();
  const theme = themeProp ?? detectedTheme;

  // What's drawn: the circuit from the inside, with its ports at the edges.
  const drawn = useMemo(
    () => (circuit && hasPorts(circuit) ? portsView(circuit) : circuit),
    [circuit],
  );
  const drawnDefinitions = useMemo(
    () => (definitions ? withPortCircuits(definitions) : null),
    [definitions],
  );
  // The page's own circuits, which it can edit unless it says otherwise.
  const ownNames = useMemo(() => new Set(state.circuits.map((c) => c.name)), [state.circuits]);
  const editable = useCallback(
    (name: string) => ownNames.has(name) && (canEdit?.(name) ?? true),
    [ownNames, canEdit],
  );
  // Why an opened circuit can't be edited: it's the library's, or, on a page
  // that edits at all, the page keeps it fixed. A page that only shows
  // circuits (a blog post) says nothing about its own.
  const editsAnything = !!(onWire || onUnwire || onDeleteNode);
  const badgeOf = useCallback(
    (frame: InspectorFrame): LevelOptions['badge'] => {
      const name = frame.componentName;
      if (!ownNames.has(name) && inLibrary(name)) return 'library';
      return editsAnything && !editable(name) ? 'read-only' : null;
    },
    [ownNames, editable, editsAnything],
  );
  const topAt = useMemo(() => (circuit ? { circuit: circuit.name } : null), [circuit]);
  const pageEdits = useMemo(
    (): CanvasEdits => ({ onWire, onUnwire, onDeleteNode, canDeleteNode }),
    [onWire, onUnwire, onDeleteNode, canDeleteNode],
  );
  // A circuit built on the page (`useSimulation(HalfAdder)`) has no code to edit,
  // but the page can still take wires for it, so the top level only asks the page.
  const edits = useMemo(
    () =>
      drawn && topAt && (canEdit?.(topAt.circuit) ?? true) ? editsFor(drawn, pageEdits, topAt) : {},
    [drawn, topAt, pageEdits, canEdit],
  );
  const placeTop = useMemo(
    () =>
      onPlacementsChange && topAt
        ? (next: Placements) => onPlacementsChange(next, topAt)
        : undefined,
    [onPlacementsChange, topAt],
  );
  /** How a circuit opened in the drill-down behaves: like the top level when it's the page's own. */
  const levelFor = useCallback(
    (frame: InspectorFrame, view: DrawnCircuit): LevelOptions => {
      const name = frame.componentName;
      if (!editable(name)) return { at: null, edits: {}, badge: badgeOf(frame) };
      const at = { circuit: name };
      const kept = placementsInside && onPlacementsChange;
      return {
        at,
        edits: editsFor(view, pageEdits, at),
        badge: null,
        placements: kept ? (placementsInside[name] ?? EMPTY) : undefined,
        onPlacementsChange: kept ? (next) => onPlacementsChange(next, at) : undefined,
        onNodeClick: onNodeClick && ((label) => onNodeClick(label, at)),
      };
    },
    [editable, badgeOf, pageEdits, placementsInside, onPlacementsChange, onNodeClick],
  );
  const values = useValueStore(state.portValues, state.peripheralState);
  const side = useSideNodes(state.peripheralState, drawn, circuit, definitions);

  // One identity for the canvas's life, so an update redraws only what changed.
  const loadMemoryRef = useRef(onLoadMemory);
  loadMemoryRef.current = onLoadMemory;
  const loadMemory = useCallback(
    (path: string, contents: Map<number, number>) => loadMemoryRef.current?.(path, contents),
    [],
  );
  const canvasActions = useMemo(
    (): CanvasActions => ({
      // Node paths on the canvas are the keys `set` takes: a port's switch is
      // named after the port, and a circuit without ports is drawn as it is.
      toggle: (path) => void actions.toggle(path),
      set: (path, value) => void actions.set({ [path]: value }),
      loadMemory,
    }),
    [actions, loadMemory],
  );

  /** Holds the canvas, to find where an opened node is drawn. */
  const canvasRef = useRef<HTMLDivElement>(null);
  // The drill-down: a stack of frames, the composite opened and each opened inside it.
  const [stack, setStack] = useState<InspectorFrame[]>([]);

  // The node the pointer rests on, got ready to open: its insides mounted and
  // laid out unseen, at low priority so it never gets in the way, so opening
  // it shows them at once. `depth` is how deep the level it's in is.
  const [prepared, setPrepared] = useState<{ frame: InspectorFrame; depth: number } | null>(null);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const prepare = useCallback(
    (node: NodeData | null, depth: number, definitions: CircuitDefinitions | null) => {
      clearTimeout(resting.current);
      if (!node || !definitions) return;
      resting.current = setTimeout(() => {
        const frame = resolveDrillTarget(node, definitions);
        // A reference build runs as a session of its own; it's opened, not prepared.
        if (!frame || frame.reference) return;
        startTransition(() =>
          setPrepared((now) =>
            now?.depth === depth && now.frame.path === frame.path ? now : { frame, depth },
          ),
        );
      }, REST_MS);
    },
    [],
  );
  useEffect(() => () => clearTimeout(resting.current), []);
  const prepareOnCanvas = useCallback(
    (node: NodeData | null) => prepare(node, 0, drawnDefinitions),
    [prepare, drawnDefinitions],
  );
  const shownPrepared = prepared?.depth === stack.length ? prepared.frame : null;
  const open = useCallback(
    (node: NodeData) => {
      const frame = drawnDefinitions && resolveDrillTarget(node, drawnDefinitions);
      if (!frame) return;
      setStack([
        { ...frame, from: rectOfNode(canvasRef.current, node.nodeId), fromNode: node.nodeId },
      ]);
      onNodeOpen?.(opened(frame, 1));
    },
    [drawnDefinitions, onNodeOpen],
  );
  const push = useCallback(
    (frame: InspectorFrame) => {
      setStack((s) => [...s, frame]);
      onNodeOpen?.(opened(frame, stack.length + 1));
    },
    [onNodeOpen, stack.length],
  );
  const nodeClicked = useCallback(
    (node: NodeData) => topAt && onNodeClick?.(node.label ?? node.nodeId, topAt),
    [onNodeClick, topAt],
  );
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const close = useCallback(() => setStack([]), []);
  const navigate = useCallback((index: number) => setStack((s) => s.slice(0, index + 1)), []);

  // An edit inside an opened circuit recompiles it: open the same path again
  // in the new code, so the view stays where it is and draws the change. A
  // path that no longer matches (the circuit renamed or deleted) opens as far
  // as it still goes. The frames keep where they grew from, so going back
  // still shrinks into the node.
  useEffect(() => {
    if (!drawn || !drawnDefinitions) return;
    setStack((now) => {
      if (now.length === 0) return now;
      const next = stackForPath(drawn, drawnDefinitions, pathOfStack(now));
      const same =
        next.length === now.length && next.every((f, i) => f.componentDef === now[i]?.componentDef);
      if (same) return now;
      return next.map((f, i) => ({ ...f, from: now[i]?.from, fromNode: now[i]?.fromNode }));
    });
  }, [drawn, drawnDefinitions]);

  // The circuit on show, reported when it changes, so a page can show its code.
  const shownName = stack.at(-1)?.componentName ?? circuit?.name;
  const shownRef = useRef(onCircuitShown);
  shownRef.current = onCircuitShown;
  useEffect(() => {
    if (shownName) shownRef.current?.({ circuit: shownName });
  }, [shownName]);

  // The open node, kept in step with `openNode`. A new `openNode` came from
  // outside (a link, the back button), so the canvas opens down to it; a new
  // open node came from here, so it's reported, and `synced` remembers it so
  // the page's echo of it isn't taken for a change from outside. A path that
  // stops matching opens as far as it can, and that's reported back.
  const openedPath = pathOfStack(stack);
  const reportRef = useRef(onOpenNodeChange);
  reportRef.current = onOpenNodeChange;
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (openNode === undefined || !drawn || !drawnDefinitions) return;
    if (openNode !== synced.current) {
      synced.current = openNode;
      if (openNode === openedPath) return;
      const opened = stackForPath(drawn, drawnDefinitions, openNode);
      setStack(opened);
      const reached = pathOfStack(opened);
      if (reached !== openNode) {
        synced.current = reached;
        reportRef.current?.(reached);
      }
      return;
    }
    if (openedPath !== openNode) {
      synced.current = openedPath;
      reportRef.current?.(openedPath);
    }
  }, [openNode, openedPath, drawn, drawnDefinitions]);

  // Inline layouts, placements and focus lists are new objects on every render; compare them by value.
  const stableLayout = useByValue(layout);
  const stablePlacements = useByValue(placements);
  const stableFocus = useByValue(focus);

  // A compile error only matters while there's nothing to show: once a
  // circuit is running, the last good one stays up.
  const error = state.error ?? (state.ready ? null : (state.compileError?.message ?? null));
  if (error) {
    return (
      <div style={{ height, ...CANVAS_WIDTH }} className="flex items-center justify-center p-4">
        <CanvasError error={error} />
      </div>
    );
  }

  if (!state.ready) {
    return (
      <div
        style={{ height, ...CANVAS_WIDTH }}
        className="flex items-center justify-center text-muted-foreground/60 text-sm"
      >
        Compiling...
      </div>
    );
  }

  return (
    <div className="relative" style={{ height, ...CANVAS_WIDTH }}>
      <div ref={canvasRef} className="contents">
        <FlowCanvas
          circuit={drawn}
          definitions={drawnDefinitions}
          values={values}
          actions={canvasActions}
          sideNodes={side}
          onNodeDoubleClick={open}
          onNodeClick={nodeClicked}
          onNodeHover={prepareOnCanvas}
          height={height}
          theme={theme}
          layout={stableLayout}
          placements={stablePlacements}
          onPlacementsChange={placeTop}
          focus={stableFocus}
          draggable={draggable}
          autoLayout={autoLayout}
          toolbar={typeof toolbar === 'function' ? topAt && toolbar(topAt) : toolbar}
          onDropPart={onDropPart && topAt ? (c, p) => onDropPart(c, p, topAt) : undefined}
          onWire={edits.onWire}
          onUnwire={edits.onUnwire}
          onDeleteNode={edits.onDeleteNode}
          canDeleteNode={edits.canDeleteNode}
        />
      </div>
      {(stack.length > 0 || shownPrepared) && drawnDefinitions && (
        // Over this canvas, filling it; the theme attribute gives it the canvas's styles.
        <div data-embed-theme={theme} className="contents">
          <CompositeInspectorDialog
            stack={stack}
            definitions={drawnDefinitions}
            simulation={simulation}
            values={values}
            loadMemory={loadMemory}
            theme={theme}
            canvas={canvasRef}
            rootLabel={state.circuitName ?? circuit?.name}
            prepared={shownPrepared}
            onPrepare={prepare}
            onClose={close}
            onPopLevel={pop}
            onPushLevel={push}
            onNavigate={navigate}
            levelFor={levelFor}
            badgeOf={badgeOf}
            toolbar={typeof toolbar === 'function' ? toolbar : undefined}
            onDropPart={onDropPart}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The open node's dotted path: the deepest frame's, or for a primitive's
 * gate-level reference build, that primitive's. '' with nothing open.
 */
function pathOfStack(stack: readonly InspectorFrame[]): string {
  const reference = stack.find((frame) => frame.reference);
  if (reference?.reference) return reference.reference.instance;
  return stack[stack.length - 1]?.path ?? '';
}

/**
 * The frames that open down to `path`, a node at a time, as double-clicking
 * each would (`resolveDrillTarget`), for as far as the path matches. A circuit
 * drawn as one box opens first, since its nodes are inside it.
 */
function stackForPath(
  drawn: DrawnCircuit,
  definitions: CircuitDefinitions,
  path: string,
): InspectorFrame[] {
  const frames: InspectorFrame[] = [];
  const open = (node: DrawnNode, at: string) => {
    const frame = resolveDrillTarget(
      {
        componentRef: node.componentRef,
        path: at,
        label: node.label ?? node.id,
        arguments: node.arguments,
      },
      definitions,
    );
    if (frame) frames.push(frame);
    return frame;
  };
  let nodes: readonly DrawnNode[] = drawn.nodes;
  const box = drawn.nodes.find((n) => n.path === '');
  if (box) {
    const frame = open(box, '');
    if (!frame) return frames;
    nodes = frame.componentDef.nodes;
  }
  let prefix = '';
  for (const id of path.split('.').filter(Boolean)) {
    const node = nodes.find((n) => n.id === id);
    const at = prefix ? `${prefix}.${id}` : id;
    const frame = node && open(node, at);
    // A primitive's reference build is the end of a path: its nodes aren't in the session.
    if (!frame || frame.reference) break;
    nodes = frame.componentDef.nodes;
    prefix = at;
  }
  return frames;
}
