/**
 * CircuitCanvas: draws a running circuit.
 *
 *   const sim = useSimulation(HalfAdder);
 *   <CircuitCanvas simulation={sim} />
 *
 * It shows its own loading and error states. A circuit with ports is drawn
 * with a switch or number input on each input port and a lamp or display on
 * each output, around the circuit as one box (`ports-view.ts`). Clicking a
 * switch, or typing into a number input, calls the simulation's actions.
 * Double-clicking a composite opens its insides as a live view of the same
 * simulation, with breadcrumbs (`CompositeInspectorDialog`). Clicking a part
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
import { CompositeInspectorDialog } from './CompositeInspectorDialog';
import { resolveDrillTarget } from './drill-target';
import { CANVAS_WIDTH, FlowCanvas } from './FlowCanvas';
import { useDetectTheme } from './hooks/useDetectTheme';
import { hasPorts, portsView, withPortParts } from './ports-view';
import { rectOfPart } from './reveal';
import { type SidePart, sideParts } from './side-parts';
import type { DrawnCircuit, DrawnNode, InspectorFrame } from './types';
import { type CanvasActions, useValueStore } from './values';

export interface CircuitCanvasProps {
  /** What `useSimulation` returned. */
  simulation: UseSimulationResult;
  /** @default '100%' */
  height?: number | string;
  /** Defaults to the page's (`html.dark`). */
  theme?: 'light' | 'dark';
  /**
   * Node positions by label (or id), to skip the layout engine. A circuit with
   * ports is drawn with its ports' switches and lamps named after the ports,
   * around the circuit as one box, placed by the key `circuit`.
   */
  layout?: Record<string, { x: number; y: number }>;
  /**
   * Where people dragged nodes to, by label (or id), keyed like `layout`.
   * They win over the layout engine, even under `autoLayout`, so only the
   * nodes nobody moved are laid out again. Keep them with `onPlacementsChange`
   * to let drags survive an edit or a reload.
   */
  placements?: Record<string, { x: number; y: number }>;
  /**
   * Called with every placement when a drag ends, without those for nodes no
   * longer drawn, and with `{}` from the canvas's "Reset layout" button.
   */
  onPlacementsChange?: (next: Record<string, { x: number; y: number }>) => void;
  /** Dim every node but these, by label. */
  focus?: string | string[];
  /** Let people drag nodes. @default true */
  draggable?: boolean;
  /**
   * Lay the circuit out again on every change, instead of only when nodes are
   * added or removed, so a new wire between existing nodes gets a fresh layout.
   * @default false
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
   * Called with a part's label when someone clicks it on the canvas, or in the
   * circuit's own level of the drill-down, so a page can show where the part
   * is declared. The canvas lights what feeds the part either way.
   */
  onPartClick?: (label: string) => void;
  /**
   * Called when a part's insides open in the drill-down, so a page can see
   * which parts people look inside. The canvas reports nothing itself.
   */
  onPartOpen?: (part: OpenedPart) => void;
  /**
   * Where a part's insides open: `overlay`, a window over the page (the
   * default, for a canvas inline in a page), or `in-place`, filling this
   * canvas, for a canvas that is most of the page and has clock controls of
   * its own beside it.
   */
  drillDown?: 'overlay' | 'in-place';
  /**
   * The part open in the drill-down, as its dotted path (`cpu.alu`), '' for
   * none. Give it with `onOpenPartChange` to keep the open part in a URL:
   * the canvas opens down to it, and reports each part opened or closed.
   */
  openPart?: string;
  onOpenPartChange?: (path: string) => void;
}

/** A part whose insides were opened in the drill-down. */
export interface OpenedPart {
  /** Its component, such as `HalfAdder`. */
  component: string;
  /** How deep: 1 for a part on the canvas, 2 for a part inside that, and so on. */
  depth: number;
  /** Whether Simten's standard library has a component of this name, rather than only the page's circuit. */
  library: boolean;
  /** Whether this is the gate-level build of a primitive, opened from the primitive. */
  reference: boolean;
}

const inLibrary = (component: string) =>
  getStdLibrary().definitions.resolveCircuit(component) !== undefined;

function opened(frame: InspectorFrame, depth: number): OpenedPart {
  return {
    component: frame.componentName,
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
function useSideParts(
  peripherals: ReadonlyMap<string, PeripheralValue>,
  drawn: DrawnCircuit | null,
  circuit: CircuitIR | null,
  definitions: CircuitDefinitions | null,
): readonly SidePart[] {
  const onCanvas = new Set(drawn?.nodes.map((n) => n.id));
  return useByValue(sideParts(peripherals, onCanvas, circuit, definitions));
}

/** How long the pointer rests on a part before its insides are got ready. */
const REST_MS = 150;

export function CircuitCanvas({
  simulation,
  height = '100%',
  theme: themeProp,
  layout,
  placements,
  onPlacementsChange,
  focus,
  draggable,
  autoLayout,
  onLoadMemory,
  onPartClick,
  onPartOpen,
  drillDown = 'overlay',
  openPart,
  onOpenPartChange,
}: CircuitCanvasProps): ReactElement {
  const { state, actions } = simulation;
  const { circuit, definitions } = state;
  const detectedTheme = useDetectTheme();
  const theme = themeProp ?? detectedTheme;

  // What's drawn: the circuit with its ports around it.
  const drawn = useMemo(
    () => (circuit && hasPorts(circuit) ? portsView(circuit) : circuit),
    [circuit],
  );
  const drawnDefinitions = useMemo(
    () => (definitions ? withPortParts(definitions) : null),
    [definitions],
  );
  const values = useValueStore(state.portValues, state.peripheralState);
  const side = useSideParts(state.peripheralState, drawn, circuit, definitions);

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

  /** Holds the canvas, to find where an opened part is drawn. */
  const canvasRef = useRef<HTMLDivElement>(null);
  // The drill-down: a stack of frames, the composite opened and each opened inside it.
  const [stack, setStack] = useState<InspectorFrame[]>([]);

  // The part the pointer rests on, got ready to open: its insides mounted and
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
        { ...frame, from: rectOfPart(canvasRef.current, node.nodeId), fromNode: node.nodeId },
      ]);
      onPartOpen?.(opened(frame, 1));
    },
    [drawnDefinitions, onPartOpen],
  );
  const push = useCallback(
    (frame: InspectorFrame) => {
      setStack((s) => [...s, frame]);
      onPartOpen?.(opened(frame, stack.length + 1));
    },
    [onPartOpen, stack.length],
  );
  const partClicked = useCallback(
    (node: NodeData) => onPartClick?.(node.label ?? node.nodeId),
    [onPartClick],
  );
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const close = useCallback(() => setStack([]), []);
  const navigate = useCallback((index: number) => setStack((s) => s.slice(0, index + 1)), []);

  // The open part, kept in step with `openPart`. A new `openPart` came from
  // outside (a link, the back button), so the canvas opens down to it; a new
  // open part came from here, so it's reported, and `synced` remembers it so
  // the page's echo of it isn't taken for a change from outside. A path that
  // stops matching opens as far as it can, and that's reported back.
  const openedPath = pathOfStack(stack);
  const reportRef = useRef(onOpenPartChange);
  reportRef.current = onOpenPartChange;
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (openPart === undefined || !drawn || !drawnDefinitions) return;
    if (openPart !== synced.current) {
      synced.current = openPart;
      if (openPart === openedPath) return;
      const opened = stackForPath(drawn, drawnDefinitions, openPart);
      setStack(opened);
      const reached = pathOfStack(opened);
      if (reached !== openPart) {
        synced.current = reached;
        reportRef.current?.(reached);
      }
      return;
    }
    if (openedPath !== openPart) {
      synced.current = openedPath;
      reportRef.current?.(openedPath);
    }
  }, [openPart, openedPath, drawn, drawnDefinitions]);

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
          sideParts={side}
          onNodeDoubleClick={open}
          onNodeClick={partClicked}
          onNodeHover={prepareOnCanvas}
          height={height}
          theme={theme}
          layout={stableLayout}
          placements={stablePlacements}
          onPlacementsChange={onPlacementsChange}
          focus={stableFocus}
          draggable={draggable}
          autoLayout={autoLayout}
        />
      </div>
      {(stack.length > 0 || shownPrepared) && drawnDefinitions && (
        // Over the page or over this canvas; the theme attribute gives it the canvas's styles.
        <div data-embed-theme={theme} className={drillDown === 'in-place' ? 'contents' : undefined}>
          <CompositeInspectorDialog
            stack={stack}
            definitions={drawnDefinitions}
            simulation={simulation}
            values={values}
            loadMemory={loadMemory}
            theme={theme}
            canvas={canvasRef}
            placement={drillDown}
            rootLabel={state.circuitName ?? circuit?.name}
            prepared={shownPrepared}
            onPrepare={prepare}
            onClose={close}
            onPopLevel={pop}
            onPushLevel={push}
            onNavigate={navigate}
            onPartClick={partClicked}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The open part's dotted path: the deepest frame's, or for a primitive's
 * gate-level reference build, that primitive's. '' with nothing open.
 */
function pathOfStack(stack: readonly InspectorFrame[]): string {
  const reference = stack.find((frame) => frame.reference);
  if (reference?.reference) return reference.reference.instance;
  return stack[stack.length - 1]?.path ?? '';
}

/**
 * The frames that open down to `path`, a part at a time, as double-clicking
 * each would (`resolveDrillTarget`), for as far as the path matches. A circuit
 * drawn as one box opens first, since its parts are inside it.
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
    // A primitive's reference build is the end of a path: its parts aren't in the session.
    if (!frame || frame.reference) break;
    nodes = frame.componentDef.nodes;
    prefix = at;
  }
  return frames;
}
