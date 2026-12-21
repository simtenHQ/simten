/**
 * CompositeInspectorDialog: a modal window onto the internals of a composite,
 * nested as deep as the user double-clicks.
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
import { ClockControls } from './ClockControls';
import { createDrillDownViewCircuit } from './drill-down-view';
import { resolveDrillTarget } from './drill-target';
import { FlowCanvas } from './FlowCanvas';
import { partElement, rectOfPart, zoomIn, zoomOut } from './reveal';
import type { InspectorFrame } from './types';
import { useReferenceSession } from './useReferenceSession';
import { type CanvasActions, useHeldValues, useValueStore, type ValueStore } from './values';

// ── Inner canvas for a single inspector level ──

interface InspectorCanvasProps {
  frame: InspectorFrame;
  definitions: CircuitDefinitions;
  /** The values of the session this frame reads. */
  values: ValueStore;
  actions: CanvasActions;
  onPushLevel: (frame: InspectorFrame) => void;
  onNodeClick?: (nodeData: NodeData) => void;
  /** The pointer rests on a part here, or left it: its insides can be got ready. */
  onPrepare?: (nodeData: NodeData | null, definitions: CircuitDefinitions) => void;
  theme?: 'light' | 'dark';
}

function InspectorCanvas({
  frame,
  definitions: pageDefinitions,
  values,
  actions,
  onPushLevel,
  onNodeClick,
  onPrepare,
  theme = 'dark',
}: InspectorCanvasProps) {
  // A reference build brings its own circuits; the page's definitions have
  // never heard of them. Projection and nested drilling must resolve against
  // the frame's definitions, or internal nodes vanish.
  const definitions = frame.definitions ?? pageDefinitions;

  const viewCircuit = useMemo(
    () => createDrillDownViewCircuit(frame.componentDef),
    [frame.componentDef],
  );

  const canvas = useRef<HTMLDivElement>(null);
  const handleNodeDoubleClick = useCallback(
    (nodeData: NodeData) => {
      const next = resolveDrillTarget(nodeData, definitions);
      if (next) {
        onPushLevel({
          ...next,
          from: rectOfPart(canvas.current, nodeData.nodeId),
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
        onNodeClick={onNodeClick}
        onNodeHover={onPrepare ? handleHover : undefined}
        theme={theme}
        height="100%"
        panOnMobile
      />
    </div>
  );
}

// ── One level of the stack ──

/**
 * Out of sight, everything in it: React Flow marks each part visible itself,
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
 * deeper one into a part that's still there. Out of sight it holds its values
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
    <div className="flex items-center gap-1 text-sm min-w-0">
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
  /** The canvas the dialog opens over, whose part grows into it. */
  canvas?: React.RefObject<HTMLElement | null>;
  /**
   * `overlay` floats over the page; `in-place` fills the canvas it was opened
   * from, which suits a canvas that is most of the page (the editor, the game)
   * and shows that page's own clock controls.
   */
  placement?: 'overlay' | 'in-place';
  /** The circuit the canvas shows, the first step of the trail back out (in place). */
  rootLabel?: string;
  /**
   * The next level down, got ready while the pointer rests on its part: laid
   * out unseen, so opening it shows it at once. It must be opened from the
   * level on top of `stack` (or the canvas, with `stack` empty).
   */
  prepared?: InspectorFrame | null;
  /** The pointer rests on a part at a depth, or left it (see `CircuitCanvas`). */
  onPrepare?: (nodeData: NodeData | null, depth: number, definitions: CircuitDefinitions) => void;
  onClose: () => void;
  onPopLevel: () => void;
  onPushLevel: (frame: InspectorFrame) => void;
  onNavigate: (index: number) => void;
  /** A part of the simulated circuit itself was clicked, not one inside a part of it. */
  onPartClick?: (nodeData: NodeData) => void;
}

export function CompositeInspectorDialog({
  stack,
  definitions,
  simulation,
  values,
  loadMemory,
  theme = 'dark',
  canvas,
  placement = 'overlay',
  rootLabel,
  prepared = null,
  onPrepare,
  onClose,
  onPopLevel,
  onPushLevel,
  onNavigate,
  onPartClick,
}: CompositeInspectorDialogProps) {
  const isOpen = stack.length > 0;

  // The panel grows out of the part it was opened from, and a level opened
  // inside it out of that part; closing or going back up shrinks them back.
  const backdrop = useRef<HTMLButtonElement>(null);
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
    if (stack.length === 0 || stack.length <= before) return;
    const top = stack[stack.length - 1];
    const fromNode = top?.fromNode;
    if (before === 0) {
      const part = fromNode ? partElement(canvas?.current ?? null, fromNode) : null;
      void zoomIn({ view: panel.current, part, box: top?.from });
      return;
    }
    const below = stack.length - 2;
    const under = layers.current[below];
    setBeneath(below);
    void zoomIn({
      view: layers.current[stack.length - 1] ?? null,
      under,
      part: fromNode ? partElement(under ?? null, fromNode) : null,
      box: top?.from,
    }).then(() => setBeneath(null));
  }, [stack, canvas]);

  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      fill: 'forwards',
    });
    const root = stack[0];
    void zoomOut({ view: panel.current, box: root?.from }).then(onClose);
  }, [stack, onClose]);
  /** Back up to the level at `index`, shrinking the view into the part it was opened from. */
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

  // Lock body scroll while the inspector is open. This is a hand-rolled modal
  // (a fixed-position overlay), so the browser doesn't lock scroll for
  // us the way native <dialog> would. Without this, swiping the modal scrolls
  // the page underneath. Tracked for proper Radix Dialog refactor in #84.
  useEffect(() => {
    if (!isOpen || placement !== 'overlay') return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, placement]);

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
  const inPlace = placement === 'in-place';

  const header = (
    <div
      className={`flex items-center justify-between border-b ${inPlace ? 'px-3 py-2' : 'px-4 py-3'} ${
        dark ? 'border-gray-700' : 'border-gray-200'
      }`}
    >
      <div className="flex min-w-0 items-center gap-1 text-sm">
        {/* The trail starts at the circuit, unless the circuit itself is the first box opened. */}
        {inPlace && rootLabel && stack[0]?.path !== '' && (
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
      </div>
      <button
        type="button"
        onClick={close}
        className={`rounded p-1 ${
          dark
            ? 'text-gray-400 hover:bg-gray-800 hover:text-gray-300'
            : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
        }`}
        aria-label="Close inspector"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      </button>
    </div>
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
        // Only the circuit's own level: deeper ones show the insides of
        // its parts, whose labels belong to other circuits.
        onNodeClick={frame.path === '' && !inReference ? onPartClick : undefined}
        onPrepare={
          onPrepare && !inReference ? (node, defs) => onPrepare(node, i + 1, defs) : undefined
        }
        theme={theme}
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

  // Each level grows out of the part it was opened from (`reveal`), a Web
  // Animation that leaves nothing behind when it ends; framer-motion's fades
  // jumped back at the end and made the dialog flicker. Closing shrinks the
  // view back before the canvas unmounts it.
  if (inPlace) {
    return (
      <div
        ref={panel}
        className={`absolute inset-0 z-30 flex flex-col overflow-hidden bg-[var(--embed-bg-primary)] ${unseen}`}
        inert={!isOpen}
      >
        {header}
        <div className="relative flex-1 overflow-hidden">
          {levels}
          {referenceError}
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Backdrop: clicking outside the panel closes it. It's out of the tab
          order because the close button and Escape already cover the keyboard. */}
      {isOpen && (
        <button
          ref={backdrop}
          type="button"
          aria-label="Close inspector"
          tabIndex={-1}
          className="fixed inset-0 z-50 cursor-default bg-black/50 animate-in fade-in-0 duration-250"
          onClick={close}
        />
      )}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 pointer-events-none">
        <div
          ref={panel}
          // A reference build is the widest thing this dialog ever shows —
          // Comparator(8) is an equality tree plus a full subtraction, ~60
          // nodes laid out left-to-right. max-w-5xl shrank that to specks.
          className={`flex h-[88vh] w-full max-w-[1600px] flex-col rounded-lg shadow-xl pointer-events-auto overflow-hidden ${
            dark ? 'bg-gray-900' : 'bg-white'
          } ${unseen}`}
          inert={!isOpen}
        >
          {header}
          <div className="relative flex-1 overflow-hidden">
            {levels}
            {/* The main session's clock, since the modal covers the canvas's own controls. */}
            {isOpen && <ClockControls simulation={simulation} floating showScrubber />}
            {referenceError}
          </div>
        </div>
      </div>
    </>
  );
}
