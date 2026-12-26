/**
 * Tracing on the canvas: hovering a wire lights its net, and clicking a node
 * lights everything that feeds it. Everything else dims.
 *
 * Like the values (`values.ts`), this lives in a small store beside the
 * drawing, not in it. Each wire and node reads only whether it is lit, so a
 * hover re-renders the wires whose answer changed, and a value update never
 * touches the trace.
 */

import type { Edge, Node, NodeTypes } from '@xyflow/react';
import type React from 'react';
import {
  type ComponentProps,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { CanvasContext } from './values';

/** How far a trace fades what it leaves out. */
const TRACE_DIM = 0.15;

/** Fading for a node or wire a trace leaves out. */
export function traceFade(lit: boolean) {
  return { opacity: lit ? 1 : TRACE_DIM, transition: 'opacity 0.2s' };
}

/** The nodes and wires a trace lights, by id. */
export interface Cone {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

type Wire = Pick<Edge, 'id' | 'source' | 'target' | 'sourceHandle'>;

/** One driver fanning out: the key every wire from the same output pin shares. */
export function netOf(wire: Pick<Wire, 'source' | 'sourceHandle'>): string {
  return `${wire.source}\0${wire.sourceHandle ?? ''}`;
}

/**
 * The node `nodeId` and everything that feeds it: every wire into it, the nodes
 * they come from, and so on back to the inputs. Each node is walked once, so
 * the feedback loops of sequential circuits end.
 */
export function upstreamCone(wires: readonly Wire[], nodeId: string): Cone {
  const into = new Map<string, Wire[]>();
  for (const wire of wires) {
    const list = into.get(wire.target) ?? [];
    list.push(wire);
    into.set(wire.target, list);
  }
  const nodes = new Set([nodeId]);
  const edges = new Set<string>();
  const queue = [nodeId];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const wire of into.get(next) ?? []) {
      edges.add(wire.id);
      if (nodes.has(wire.source)) continue;
      nodes.add(wire.source);
      queue.push(wire.source);
    }
  }
  return { nodes, edges };
}

/** A wire's value as its hover label shows it: a bit as is, a bus in hex and decimal. */
export function formatValue(value: number | undefined, width: number | undefined): string {
  if (value === undefined) return '?';
  if (width === undefined) return String(value);
  return `0x${value.toString(16).toUpperCase()} (${value})`;
}

interface TraceState {
  /** The wire under the pointer and its net. */
  hovered: { id: string; net: string } | null;
  /** The node clicked, and what feeds it. */
  traced: Cone | null;
}

/** A canvas's trace, for its wires and nodes to subscribe to. */
export interface TraceStore {
  get(): TraceState;
  subscribe(listener: () => void): () => void;
  set(next: Partial<TraceState>): void;
}

const IDLE: TraceState = { hovered: null, traced: null };

/** A store with nothing traced. It keeps one identity for the canvas's life. */
export function useTraceStore(): TraceStore {
  const [store] = useState((): TraceStore => {
    let state = IDLE;
    const listeners = new Set<() => void>();
    return {
      get: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      set: (next) => {
        state = { ...state, ...next };
        for (const listener of listeners) listener();
      },
    };
  });
  return store;
}

const NO_TRACE: TraceStore = { get: () => IDLE, subscribe: () => () => {}, set: () => {} };

const useStore = (): TraceStore => useContext(CanvasContext).trace ?? NO_TRACE;

function useTraceState<T>(select: (state: TraceState) => T): T {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

/**
 * How a wire draws. A hovered net wins over a trace, so hovering still reads
 * a wire's net while a node is traced. `pointed` is the wire under the
 * pointer, which shows the value.
 */
export function useWireTrace(wire: Wire): 'pointed' | 'lit' | 'dim' {
  const net = netOf(wire);
  return useTraceState(({ hovered, traced }) => {
    if (hovered) return hovered.id === wire.id ? 'pointed' : hovered.net === net ? 'lit' : 'dim';
    return traced === null || traced.edges.has(wire.id) ? 'lit' : 'dim';
  });
}

/** Whether a node is lit: always, unless a trace leaves it out. */
export function useNodeLit(id: string): boolean {
  return useTraceState(({ traced }) => traced === null || traced.nodes.has(id));
}

/**
 * Every node type, faded when a trace leaves it out. In a wrapper, so the
 * nodes themselves don't need to know about tracing. Each node is looked up
 * in `types` as it renders, so a node swapped there is the one drawn.
 */
export function withTrace(types: NodeTypes): NodeTypes {
  return Object.fromEntries(
    Object.keys(types).map((name) => [
      name,
      function Traced(props: ComponentProps<NodeTypes[string]>) {
        const Drawn = types[name];
        return (
          <div style={traceFade(useNodeLit(props.id))}>
            <Drawn {...props} />
          </div>
        );
      },
    ]),
  );
}

/**
 * The React Flow handlers that drive the canvas's trace store. A trace is
 * kept by the node clicked, and walked again when the wires change. Escape
 * clears it, and so does the node going, deleted on the canvas or in the code.
 */
export function useTrace(
  edges: readonly Wire[],
  nodes: readonly Node[],
  onNodeClick?: (node: Node) => void,
) {
  const store = useStore();
  const [clicked, setClicked] = useState<string | null>(null);
  if (clicked !== null && !nodes.some((n) => n.id === clicked)) setClicked(null);
  // A redrawn circuit can drop the hovered wire without a mouse-leave, so a
  // redraw clears the hover too.
  useEffect(
    () =>
      store.set({ hovered: null, traced: clicked === null ? null : upstreamCone(edges, clicked) }),
    [store, edges, clicked],
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setClicked(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return useMemo(
    () => ({
      onEdgeMouseEnter: (_: React.MouseEvent, edge: Edge) =>
        store.set({ hovered: { id: edge.id, net: netOf(edge) } }),
      onEdgeMouseLeave: () => store.set({ hovered: null }),
      onNodeClick: (_: React.MouseEvent, node: Node) => {
        setClicked(node.id);
        onNodeClick?.(node);
      },
      onPaneClick: () => setClicked(null),
    }),
    [store, onNodeClick],
  );
}
