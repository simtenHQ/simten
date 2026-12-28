/**
 * CompositeInspectorDialog: the internals of a composite, opened over the
 * canvas it's in and filling it, nested as deep as the user double-clicks.
 *
 * It's a view of the simulation the canvas is showing, not a copy. Structure
 * comes from the component's definition; values come from the main session's
 * port map by dotted path (the simulation is flattened, so an instance `ha1`
 * already has `ha1.*` ports in it). So the inspector shows the same cycle as
 * the canvas behind it and keeps moving while auto-run is on. Its switches
 * are indicators, not controls; the one thing it writes is a program loaded
 * onto a memory inside, which goes to the page as on the canvas.
 *
 * The one thing not in the main session is a primitive's gate-level reference
 * build (`MADE_OF`). That runs as a second session in the same sandbox while
 * its frame is on the stack; see `useReferenceSession`.
 */

'use client';

import type { CircuitDefinitions } from '@simten/core/internal';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NodeData } from '../nodes';
import type { UseSimulationResult } from '../sandbox/useSimulation';
import { createDrillDownViewCircuit } from './drill-down-view';
import { resolveDrillTarget } from './drill-target';
import type { DrawnEdits, EditAt } from './edits';
import { FlowCanvas } from './FlowCanvas';
import type { CanvasPoint } from './PartDrop';
import type { Placements } from './placements';
import { clearZooms, nodeElement, rectOfNode, zoomIn, zoomOut } from './reveal';
import type { DrawnCircuit, InspectorFrame } from './types';
import { useReferenceSession } from './useReferenceSession';
import { type CanvasActions, useHeldValues, useValueStore, type ValueStore } from './values';

// ── Inner canvas for a single inspector level ──

/**
 * How one opened circuit behaves, from the page (`CircuitCanvas`): edited like
 * the top level when it's the page's own, with its own saved positions, or
 * only looked at when it's a library circuit or one the page keeps fixed.
 */
export interface LevelOptions {
  /** The circuit edits go to, when it can be edited. */
  at: EditAt | null;
  edits: DrawnEdits;
  /** Why it can't be edited, for the trail: a library circuit, or one kept read-only. */
  badge: 'library' | 'read-only' | null;
  placements?: Placements;
  onPlacementsChange?: (next: Placements) => void;
  /** A node of it clicked, by label. */
  onNodeClick?: (label: string) => void;
}

interface InspectorCanvasProps {
  frame: InspectorFrame;
  definitions: CircuitDefinitions;
  /** The values of the session this frame reads. */
  values: ValueStore;
  actions: CanvasActions;
  onPushLevel: (frame: InspectorFrame) => void;
  /** The pointer rests on a node here, or left it: its insides can be got ready. */
  onPrepare?: (nodeData: NodeData | null, definitions: CircuitDefinitions) => void;
  theme?: 'light' | 'dark';
  /** How the circuit opened in `frame` behaves; looked at only, without it. */
  levelFor?: (frame: InspectorFrame, view: DrawnCircuit) => LevelOptions;
  /** Controls for the corner, given the circuit opened, where it can be edited. */
  toolbar?: (at: EditAt) => React.ReactNode;
  onDropPart?: (circuit: string, point: CanvasPoint, into: EditAt) => string | undefined;
}

const LOOK_ONLY: LevelOptions = { at: null, edits: {}, badge: null };

function InspectorCanvas({
  frame,
  definitions: pageDefinitions,
  values,
  actions,
  onPushLevel,
  onPrepare,
  theme = 'dark',
  levelFor,
  toolbar,
  onDropPart,
}: InspectorCanvasProps) {
  // A reference build brings its own circuits; the page's definitions have
  // never heard of them. Projection and nested drilling must resolve against
  // the frame's definitions, or internal nodes vanish.
  const definitions = frame.definitions ?? pageDefinitions;

  const viewCircuit = useMemo(
    () => createDrillDownViewCircuit(frame.componentDef),
    [frame.componentDef],
  );

  const level = useMemo(
    () => levelFor?.(frame, viewCircuit) ?? LOOK_ONLY,
    [levelFor, frame, viewCircuit],
  );
  const { at, edits, onNodeClick } = level;
  const drop = useMemo(
    () => (at && onDropPart ? (c: string, p: CanvasPoint) => onDropPart(c, p, at) : undefined),
    [at, onDropPart],
  );
  const clicked = useMemo(
    () => onNodeClick && ((node: NodeData) => onNodeClick(node.label ?? node.nodeId)),
    [onNodeClick],
  );

  const canvas = useRef<HTMLDivElement>(null);
  const handleNodeDoubleClick = useCallback(
    (nodeData: NodeData) => {
      const next = resolveDrillTarget(nodeData, definitions);
      if (next) {
        onPushLevel({
          ...next,
          from: rectOfNode(canvas.current, nodeData.nodeId),
          fromNode: nodeData.nodeId,
        });
      }
    },
    [definitions, onPushLevel],
  );
  const handleHover = useCallback(
    (nodeData: NodeData | null) => onPrepare?.(nodeData, definitions),
    [onPrepare, definitions],
  );

  return (
    <div ref={canvas} className="contents">
      <FlowCanvas
        circuit={viewCircuit}
        definitions={definitions}
        path={frame.path}
        values={values}
        actions={actions}
        onNodeDoubleClick={handleNodeDoubleClick}
        onNodeClick={clicked}
        onNodeHover={onPrepare ? handleHover : undefined}
        theme={theme}
        height="100%"
        panOnMobile
        placements={level.placements}
        onPlacementsChange={level.onPlacementsChange}
        toolbar={at && toolbar?.(at)}
        onDropPart={drop}
        onWire={edits.onWire}
        onUnwire={edits.onUnwire}
        onDeleteNode={edits.onDeleteNode}
        canDeleteNode={edits.canDeleteNode}
      />
    </div>
  );
}

// ── One level of the stack ──

/**
 * Out of sight, everything in it: React Flow marks each node visible itself,
 * which outdoes a hidden parent. With `inert`, it takes no pointer or keys.
 * A class, not a stylesheet rule, so every app that compiles this package's
 * classes has it.
 */
const UNSEEN = '[&,&_*]:invisible!';

interface InspectorLevelProps extends InspectorCanvasProps {
  /** On screen: the level in view, or the one under it while a level grows out of it or back in. */
  visible: boolean;
  /** Its element, for growing and shrinking it. */
  layerRef: (el: HTMLDivElement | null) => void;
  theme: 'light' | 'dark';
}

/**
 * A level stays mounted while deeper ones are open, so going back shrinks the
 * deeper one into a node that's still there. Out of sight it holds its values
 * and doesn't render.
 */
function InspectorLevel({ visible, layerRef, values, theme, ...canvas }: InspectorLevelProps) {
  const held = useHeldValues(values, visible);
  return (
    <div
      ref={layerRef}
      className={`absolute inset-0 ${theme === 'dark' ? 'bg-gray-900' : 'bg-white'} ${visible ? '' : UNSEEN}`}
      inert={!visible}
    >
      <InspectorCanvas {...canvas} values={held} theme={theme} />
    </div>
  );
}

/**
 * Where the canvas is: top right, level with its toolbar. The drill-down's
 * trail, and the circuit's name at the top level of a canvas with a toolbar.
 */
export function Trail({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-trail=""
      className="absolute top-[15px] right-[15px] z-40 flex max-w-[60%] min-w-0 items-center gap-1 rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] px-2 py-1 text-xs text-[var(--embed-text-secondary)]"
    >
      {children}
    </div>
  );
}

// ── Breadcrumb navigation ──

interface BreadcrumbProps {
  stack: InspectorFrame[];
  onNavigate: (index: number) => void;
  theme?: 'light' | 'dark';
}

function InspectorBreadcrumb({ stack, onNavigate, theme = 'dark' }: BreadcrumbProps) {
  const topFrame = stack[stack.length - 1];
  const description = topFrame?.componentDef.metadata?.description;
  const dark = theme === 'dark';
  return (
    <div className="flex min-w-0 items-center gap-1">
      {stack.map((frame, index) => (
        <React.Fragment key={index}>
          {index > 0 && (
            <span className={`${dark ? 'text-gray-500' : 'text-gray-400'} shrink-0`}>&gt;</span>
          )}
          {index < stack.length - 1 ? (
            <button
              type="button"
              onClick={() => onNavigate(index)}
              className={`${
                dark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-800'
              } hover:underline font-medium shrink-0`}
            >
              {frame.nodeLabel} ({frame.componentName})
            </button>
          ) : (
            <span className={`font-semibold shrink-0 ${dark ? 'text-gray-100' : 'text-gray-900'}`}>
              {frame.nodeLabel} ({frame.componentName})
            </span>
          )}
        </React.Fragment>
      ))}
      {description && (
        <>
          <span className={`${dark ? 'text-gray-600' : 'text-gray-300'} shrink-0`}>—</span>
          <span className={`${dark ? 'text-gray-400' : 'text-gray-500'} text-xs italic truncate`}>
            {description}
          </span>
        </>
      )}
    </div>
  );
}

// ── Main dialog component (props-driven) ──

interface CompositeInspectorDialogProps {
  stack: InspectorFrame[];
  definitions: CircuitDefinitions;
  /** The simulation the canvas is showing. */
  simulation: UseSimulationResult;
  /** Its values, as the canvas reads them. */
  values: ValueStore;
  /** What the canvas does when a program is loaded onto a memory. */
  loadMemory?: CanvasActions['loadMemory'];
  theme?: 'light' | 'dark';
  /** The canvas the dialog opens over, whose node grows into it. */
  canvas?: React.RefObject<HTMLElement | null>;
  /** The circuit the canvas shows, the first step of the trail back out. */
  rootLabel?: string;
  /**
   * The next level down, got ready while the pointer rests on its node: laid
   * out unseen, so opening it shows it at once. It must be opened from the
   * level on top of `stack` (or the canvas, with `stack` empty).
   */
  prepared?: InspectorFrame | null;
  /** The pointer rests on a node at a depth, or left it (see `CircuitCanvas`). */
  onPrepare?: (nodeData: NodeData | null, depth: number, definitions: CircuitDefinitions) => void;
  onClose: () => void;
  onPopLevel: () => void;
  onPushLevel: (frame: InspectorFrame) => void;
  onNavigate: (index: number) => void;
  /** How each circuit opened behaves; looked at only, without it. */
  levelFor?: (frame: InspectorFrame, view: DrawnCircuit) => LevelOptions;
  /** Why the circuit opened can't be edited, for the trail. */
  badgeOf?: (frame: InspectorFrame) => LevelOptions['badge'];
  toolbar?: (at: EditAt) => React.ReactNode;
  onDropPart?: (circuit: string, point: CanvasPoint, into: EditAt) => string | undefined;
}

export function CompositeInspectorDialog({
  stack,
  definitions,
  simulation,
  values,
  loadMemory,
  theme = 'dark',
  canvas,
  rootLabel,
  prepared = null,
  onPrepare,
  onClose,
  onPopLevel,
  onPushLevel,
  onNavigate,
  levelFor,
  badgeOf,
  toolbar,
  onDropPart,
}: CompositeInspectorDialogProps) {
  const isOpen = stack.length > 0;

  // The panel grows out of the node it was opened from, and a level opened
  // inside it out of that node; closing or going back up shrinks them back.
  const panel = useRef<HTMLDivElement>(null);
  const layers = useRef<(HTMLDivElement | null)[]>([]);
  const shown = useRef(0);
  const leaving = useRef(false);
  /** The level kept in sight under the top one while it grows or shrinks. */
  const [beneath, setBeneath] = useState<number | null>(null);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = stack.length;
    leaving.current = false;
    // Closed, but kept for a node being got ready: a canvas laid out in it
    // measures its pins as drawn, so it mustn't still be shrunk from closing.
    // The shrink runs on the compositor, though, and cancelling it there lands
    // a frame before the repaint that hides the panel, so for one frame the
    // nodes showed full size where the view was. Opacity is a compositor
    // property too, so setting it with the cancel takes effect in that frame.
    if (stack.length === 0 && panel.current) {
      panel.current.style.opacity = '0';
      clearZooms(panel.current);
    }
    if (stack.length === 0 || stack.length <= before) return;
    const top = stack[stack.length - 1];
    const fromNode = top?.fromNode;
    if (before === 0) {
      // Seen again, whether or not it zooms (reduced motion doesn't).
      if (panel.current) panel.current.style.opacity = '';
      const node = fromNode ? nodeElement(canvas?.current ?? null, fromNode) : null;
      void zoomIn({ view: panel.current, node, box: top?.from });
      return;
    }
    const below = stack.length - 2;
    const under = layers.current[below];
    setBeneath(below);
    void zoomIn({
      view: layers.current[stack.length - 1] ?? null,
      under,
      node: fromNode ? nodeElement(under ?? null, fromNode) : null,
      box: top?.from,
    }).then(() => setBeneath(null));
  }, [stack, canvas]);

  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    const root = stack[0];
    void zoomOut({ view: panel.current, box: root?.from }).then(onClose);
  }, [stack, onClose]);
  /** Back up to the level at `index`, shrinking the view into the node it was opened from. */
  const backTo = useCallback(
    (index: number) => {
      if (leaving.current) return;
      leaving.current = true;
      setBeneath(index);
      void zoomOut({
        view: layers.current[stack.length - 1] ?? null,
        under: layers.current[index],
        box: stack[index + 1]?.from,
      }).then(() => {
        leaving.current = false;
        setBeneath(null);
        onNavigate(index);
      });
    },
    [stack, onNavigate],
  );
  const popLevel = useCallback(() => {
    if (stack.length > 1) backTo(stack.length - 2);
    else onPopLevel();
  }, [stack.length, backTo, onPopLevel]);

  // Escape steps back a level, or closes from the top level. It listens on the
  // window because nothing in the dialog is guaranteed to have focus.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (stack.length > 1) {
        popLevel();
      } else {
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stack.length, popLevel, close]);

  const topFrame = isOpen ? stack[stack.length - 1] : null;

  // A stack holds at most one reference build: the builds are made of gates
  // and FullAdders, never of another primitive with a build (made-of.test.ts).
  // Every frame from it up reads its session; the frames below read the main one.
  const referenceIndex = stack.findIndex((frame) => frame.reference);
  const referenceFrame = stack[referenceIndex] ?? null;
  const reference = useReferenceSession(referenceFrame, simulation.state.portValues);
  const referenceValues = useValueStore(reference.ports);
  // A memory inside a reference build isn't in the page's session, so nothing loads there.
  const mainActions = useMemo(() => ({ loadMemory }), [loadMemory]);
  const noActions = useMemo(() => ({}), []);

  if (!topFrame && !prepared) return null;

  const dark = theme === 'dark';
  // A reference build is the library's, like any circuit not in the page's code.
  const badge = topFrame && (topFrame.reference ? 'library' : (badgeOf?.(topFrame) ?? null));

  // The trail, top right on the canvas, level with the toolbar top left, so
  // the canvas keeps its full height and "+ Add node" stays where it is.
  const header = (
    <Trail>
      {/* The trail starts at the circuit, unless the circuit itself is the first box opened. */}
      {rootLabel && stack[0]?.path !== '' && (
        <>
          <button
            type="button"
            onClick={close}
            className={`${dark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-800'} shrink-0 font-medium hover:underline`}
          >
            {rootLabel}
          </button>
          <span className={`${dark ? 'text-gray-500' : 'text-gray-400'} shrink-0`}>&gt;</span>
        </>
      )}
      <InspectorBreadcrumb stack={stack} onNavigate={backTo} theme={theme} />
      {badge && (
        <span
          className={`ml-1 shrink-0 rounded border px-1.5 text-[11px] ${dark ? 'border-gray-700 text-gray-400' : 'border-gray-300 text-gray-500'}`}
        >
          {badge}
        </span>
      )}
      <button
        type="button"
        onClick={close}
        className={`ml-1 shrink-0 rounded p-0.5 ${
          dark
            ? 'text-gray-400 hover:bg-gray-800 hover:text-gray-300'
            : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
        }`}
        aria-label="Close inspector"
      >
        <svg
          className="h-3.5 w-3.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      </button>
    </Trail>
  );

  const levels = [...stack, ...(prepared ? [prepared] : [])].map((frame, i) => {
    // The reference build's frame and any opened inside it read its session.
    const inReference = referenceIndex >= 0 && i >= referenceIndex;
    const isPrepared = i === stack.length;
    return (
      <InspectorLevel
        // Paths are unique down the stack, and restart inside a reference build.
        key={`${inReference ? 'reference:' : ''}${frame.componentName}@${frame.path}`}
        layerRef={(el) => {
          layers.current[i] = el;
        }}
        visible={!isPrepared && (i === stack.length - 1 || i === beneath)}
        frame={frame}
        definitions={definitions}
        values={inReference ? referenceValues : values}
        actions={inReference ? noActions : mainActions}
        onPushLevel={onPushLevel}
        onPrepare={
          onPrepare && !inReference ? (node, defs) => onPrepare(node, i + 1, defs) : undefined
        }
        theme={theme}
        levelFor={inReference ? undefined : levelFor}
        toolbar={toolbar}
        onDropPart={onDropPart}
      />
    );
  });

  // Nothing open yet, only a level got ready: everything stays out of sight.
  const unseen = isOpen ? '' : UNSEEN;

  const referenceError = reference.error && (
    <div className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded bg-red-950/80 px-3 py-1.5 text-xs text-red-200">
      The reference build didn't run: {reference.error}
    </div>
  );

  // Each level grows out of the node it was opened from (`reveal`), a Web
  // Animation that leaves nothing behind when it ends; framer-motion's fades
  // jumped back at the end and made the dialog flicker. Closing shrinks the
  // view back before the canvas unmounts it.
  return (
    <div
      ref={panel}
      className={`absolute inset-0 z-30 flex flex-col overflow-hidden bg-[var(--embed-bg-primary)] ${unseen}`}
      inert={!isOpen}
    >
      <div className="relative flex-1 overflow-hidden">
        {levels}
        {header}
        {referenceError}
      </div>
    </div>
  );
}
