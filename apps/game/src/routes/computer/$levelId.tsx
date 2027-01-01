/**
 * A level: brief, code and circuit side by side, laid out like simten.dev/circuit.
 */

import { loader as monacoLoader } from '@monaco-editor/react';
import { type CircuitDefinitions, type CircuitIR, elaborate } from '@simten/core/internal';
import {
  type CanvasPoint,
  CircuitCanvas,
  ClockControls,
  type EditAt,
  portWidths,
  useSandboxClient,
  useSimulation,
  type WireEnd,
} from '@simten/react';
import {
  AddNodeButton,
  buildGlobalsFor,
  CodeEditor,
  type CodeEditorHandle,
  circuitSpan,
  EditProblem,
  insertWire,
  isApplyingSourceChange,
  placeableCircuits,
  preloadMonaco,
  registerSimtenThemes,
  removeNode,
  removeWire,
  SIMTEN_DARK,
  useAddNode,
  useSourceEdits,
} from '@simten/react/code-editor';
import { nodeOpened, track } from '@simten/shared/analytics';
import { ErrorDisplay } from '@simten/shared/error-display';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from '@simten/shared/primitives/resizable';
import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { Network, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DesktopOnly, useIsDesktop } from '../../components/DesktopOnly';
import { DiscordLink } from '../../components/DiscordLink';
import { GitHubLink } from '../../components/GitHubLink';
import { HeaderBar } from '../../components/HeaderBar';
import { LevelComplete } from '../../components/LevelComplete';
import { useGuideStep, useLevelGuide } from '../../components/LevelGuide';
import { LevelIntro } from '../../components/LevelIntro';
import { MobileNotice } from '../../components/MobileNotice';
import { SpecPanel } from '../../components/SpecPanel';
import ThemeToggle from '../../components/ThemeToggle';
import { givenCircuits, isSkeleton, usableDraft } from '../../game/circuits';
import { type EditVia, editVia } from '../../game/edit-via';
import { plainError } from '../../game/explain';
import { forbiddenPrimitives, grade, permittedFor } from '../../game/grade';
import { type GuideStep, guideFor } from '../../game/guides';
import { nameDiagnostics } from '../../game/level-name';
import { LEVELS_BY_ID, nextLevel } from '../../game/levels';
import { isFirstLevel, onboardingView, welcomeFor } from '../../game/onboarding';
import {
  clearDraft,
  clearLayout,
  type Layout,
  markIntroSeen,
  readDrafts,
  readInsideLayouts,
  readProgress,
  readSeenIntros,
  startingLayout,
  writeDraft,
  writeInsideLayout,
  writeLayout,
  writeProgress,
} from '../../game/storage';
import { stuckHint } from '../../game/stuck';
import type { GradeResult, Level } from '../../game/types';
import { useTrackedClock } from '../../game/useTrackedClock';
import { useVictoryRun } from '../../game/useVictoryRun';
import { useWelcome } from '../../game/useWelcome';
import { SITE_URL } from '../__root';

// Monaco and the TypeScript compiler come from this site, not a CDN, so the
// editor works where jsDelivr is blocked. `pnpm vendor` copies them into
// public/vendor from the pinned packages.
monacoLoader.config({ paths: { vs: '/vendor/vs' } });
const TYPE_ACQUISITION = { typescriptCdn: '/vendor/typescript.js' };
const EDITOR_FAILED = (
  <p className="p-4 text-sm text-muted-foreground">
    The code editor couldn't load. You can still build on the canvas.
  </p>
);

/** Pause after typing before the draft is saved. Flushed on unmount anyway. */
const DRAFT_DEBOUNCE_MS = 400;

const CLOCK_BAR_PX = 40;

/** Inline because react-resizable-panels sets `overflow: auto` inline. See the layout. */
const CLIP = { overflow: 'hidden' } as const;

/** After this, show whatever has loaded rather than keep waiting. */
const REVEAL_TIMEOUT_MS = 2500;

const fadeIn = (shown: boolean) =>
  `transition-opacity duration-150 ${shown ? 'opacity-100' : 'opacity-0'}`;

/**
 * Calls `done` once Monaco has painted in colour. Before the tokenizer loads,
 * every token is `mtk1`; every stub opens with a comment, so any other class
 * means the colours are in.
 */
function onFirstColour(dom: HTMLElement | null, done: () => void): () => void {
  if (!dom) {
    done();
    return () => {};
  }
  const coloured = () => dom.querySelector('.view-lines span[class^="mtk"]:not(.mtk1)') !== null;
  if (coloured()) {
    done();
    return () => {};
  }
  const observer = new MutationObserver(() => {
    if (!coloured()) return;
    observer.disconnect();
    done();
  });
  observer.observe(dom, { childList: true, subtree: true, attributes: true });
  return () => observer.disconnect();
}

/** Whole seconds since `start`, a `performance.now()` reading. */
const secondsSince = (start: number) => Math.round((performance.now() - start) / 1000);

export const Route = createFileRoute('/computer/$levelId')({
  staticData: { skipDefaultChrome: true },
  loader: ({ params }) => {
    const level = LEVELS_BY_ID.get(params.levelId);
    if (!level) throw notFound();
    // Start Monaco downloading before the editor renders.
    preloadMonaco();
    return { level };
  },
  // Per-level title and share card. `noindex` because levels only make sense
  // in order; the map is the page that should rank.
  head: ({ loaderData }) => {
    const level = loaderData?.level;
    if (!level) return {};
    const title = `${level.title} | Simten`;
    const url = `${SITE_URL}/computer/${level.id}`;
    return {
      meta: [
        { title },
        { name: 'robots', content: 'noindex, follow' },
        { name: 'description', content: level.tagline },
        { property: 'og:title', content: title },
        { property: 'og:description', content: level.tagline },
        { property: 'og:url', content: url },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: level.tagline },
      ],
      // No canonical: it contradicts `noindex`.
    };
  },
  component: PlayLevelRoute,
  errorComponent: LevelError,
});

/**
 * The line the player's own work starts on, or `null` to open at the top.
 * Skips past given circuits (the full adder's half adder) but not past
 * instructions in comments.
 */
export function givenPreambleEnd(lines: string[], graded?: string): number | null {
  const target = lines.findIndex((l) => l.startsWith('export default circuit('));
  if (target <= 0) return null;
  if (!lines.slice(0, target).some((l) => l.includes('circuit('))) return null;
  // A circuit left for the player to finish sits above the target; open on that.
  for (let start = 0; start < target; start++) {
    if (!/^const \w+ = circuit\(/.test(lines[start])) continue;
    const end = lines.findIndex((l, i) => i > start && l.startsWith('});'));
    // The circuit the level grades is the player's, finished or not.
    const own = graded !== undefined && lines[start].startsWith(`const ${graded} = `);
    if (!own && !isSkeleton(lines.slice(start, end + 1).join('\n'))) continue;
    // Only instructions above it: nothing to scroll past.
    const above = lines.slice(0, start);
    return above.every((l) => l.trim() === '' || l.trimStart().startsWith('//')) ? null : start + 1;
  }
  return target + 1;
}

/**
 * The lines of `circuit('Name', …)` in the editor's code, first and last,
 * 0-based, found by parsing it; null when it doesn't parse or has no such circuit.
 */
function circuitLines(
  model: { getValue(): string; getPositionAt(offset: number): { lineNumber: number } },
  name: string,
): [number, number] | null {
  const span = circuitSpan(model.getValue(), name);
  if (!span) return null;
  return [
    model.getPositionAt(span.start).lineNumber - 1,
    model.getPositionAt(span.end).lineNumber - 1,
  ];
}

const NO_STEPS: readonly GuideStep[] = [];

function PlayLevelRoute() {
  const { level } = Route.useLoaderData();
  // Phones never mount the editor. The CSS gate handles what is visible.
  const isDesktop = useIsDesktop();
  return (
    <DesktopOnly fallback={<MobileNotice level={level.id} />}>
      {/* Keyed so each level starts fresh; TanStack otherwise reuses the instance. */}
      {isDesktop ? <PlayLevel key={level.id} level={level} /> : null}
    </DesktopOnly>
  );
}

/** Replaces TanStack's "Something went wrong!", which Google indexed. */
function LevelError() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold tracking-tight">This level did not load</h1>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
        Reloading usually fixes it. Your work is saved in this browser, so nothing is lost.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:bg-accent"
        >
          Reload
        </button>
        <Link
          to="/computer"
          className="rounded-md px-4 py-2 text-sm font-medium text-muted-foreground no-underline transition-colors hover:text-foreground"
        >
          See the map
        </Link>
      </div>
    </div>
  );
}

function PlayLevel({ level }: { level: Level }) {
  // The grader compiles and opens its own sessions; it doesn't simulate the preview.
  const sandbox = useSandboxClient();

  // Safe to read storage during render: Monaco never server-renders `source`.
  const [source, setSource] = useState(
    () => usableDraft(level, readDrafts()[level.id]) ?? level.stub,
  );
  const [placements, setPlacements] = useState(() => startingLayout(level.id, level.start));
  const place = useCallback(
    (next: Layout) => {
      setPlacements(next);
      writeLayout(level.id, next);
    },
    [level.id],
  );
  // Inside a circuit opened on the canvas, kept by circuit.
  const [placementsInside, setPlacementsInside] = useState(() => readInsideLayouts(level.id));
  const placeInside = useCallback(
    (circuit: string, next: Layout) => {
      setPlacementsInside((now) => ({ ...now, [circuit]: next }));
      writeInsideLayout(level.id, circuit, next);
    },
    [level.id],
  );
  const [result, setResult] = useState<GradeResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Failed submits this visit, for the stuck hint. The page is keyed by level,
  // so a new level starts from zero.
  const [failed, setFailed] = useState(0);
  // Whether they asked for the hint, this visit.
  const [askedHint, setAskedHint] = useState(false);
  const [specOpen, setSpecOpen] = useState(true);
  const specPanel = usePanelRef();
  useEffect(() => {
    const panel = specPanel.current;
    if (!panel) return;
    if (specOpen && panel.isCollapsed()) panel.expand();
    if (!specOpen && !panel.isCollapsed()) panel.collapse();
  }, [specOpen, specPanel]);
  const [completeDismissed, setCompleteDismissed] = useState(false);

  // This visit to the level, for analytics: when it opened, how many
  // submissions, whether the player has changed the code, and whether
  // they've passed or left.
  const visit = useRef({
    opened: 0,
    attempts: 0,
    /** Switches flipped on the canvas this visit: did they try it before submitting? */
    flips: 0,
    edited: false,
    /** The ways the code has been changed this visit, each counted once. */
    editedVia: new Set<EditVia>(),
    passed: false,
    left: false,
  });
  // Set by a paste into the editor until the change it makes has landed.
  const pasting = useRef(false);
  useEffect(() => {
    visit.current = {
      opened: performance.now(),
      attempts: 0,
      flips: 0,
      edited: false,
      editedVia: new Set(),
      passed: false,
      left: false,
    };
    track('level_opened', {
      level: level.id,
      saved: usableDraft(level, readDrafts()[level.id]) !== undefined,
      solved: Object.keys(readProgress()).length,
    });
  }, [level]);

  // Leaving without passing: for another page (this unmounts or changes
  // level) or closing the tab (`pagehide`, sent by beacon so it outlives the page).
  useEffect(() => {
    const left = (leaving: boolean) => {
      const now = visit.current;
      if (now.passed || now.left) return;
      now.left = true;
      track(
        'level_left',
        {
          level: level.id,
          seconds: secondsSince(now.opened),
          edited: now.edited,
          attempts: now.attempts,
        },
        { leaving },
      );
    };
    const onPageHide = () => left(true);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      left(false);
    };
  }, [level.id]);

  // Opened in an effect, not during render, to avoid a hydration mismatch.
  const [introOpen, setIntroOpen] = useState(false);

  // The editor and canvas each stay hidden until finished (coloured code, first
  // simulated values), then fade in. These only ever go false → true.
  const [editorReady, setEditorReady] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), REVEAL_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const stopWatchingColour = useRef<() => void>(() => {});

  // Clicking a node on the canvas selects its declaration. The last one in the
  // file, since given circuits come before the circuit being built.
  const editor = useRef<CodeEditorHandle>(null);
  // Wires drawn or deleted on the canvas, written into the code as `.to(…)`.
  // Without an editor (Monaco failed to load), straight into `source`.
  const noEditor = useMemo(() => ({ source, setSource }), [source]);
  const wiring = useSourceEdits(editor, noEditor);
  const [editorFailed, setEditorFailed] = useState(false);
  useEffect(() => {
    monacoLoader.init().catch(() => setEditorFailed(true));
  }, []);
  // The circuit as last compiled, for port widths: a wire too wide for the
  // input it's dropped on is refused before it reaches the code.
  const compiled = useRef<CircuitIR | null>(null);
  const definitionsRef = useRef<CircuitDefinitions | null>(null);
  // For analytics: whether an edit was inside a circuit opened on the canvas,
  // and a circuit's name only when it's the game's, never one the player wrote.
  const topName = useRef<string | null>(null);
  const isInside = useCallback((at: EditAt) => at.circuit !== topName.current, []);
  const trackedName = useCallback(
    (circuit: string) =>
      level.allowed.includes(circuit) || givenCircuits(level).includes(circuit)
        ? circuit
        : 'custom',
    [level],
  );
  // Edits name the circuit they were made in: the one on show, or one opened inside it.
  const wire = useCallback(
    (from: WireEnd, to: WireEnd, at: EditAt) => {
      const into = definitionsRef.current?.resolveCircuit(at.circuit) ?? compiled.current;
      const widthOf = into ? portWidths(into) : undefined;
      const r = wiring.run((src) => insertWire(src, from, to, { widthOf, into: at.circuit }), {
        focus: false,
      });
      const seconds = secondsSince(visit.current.opened);
      if (r?.ok) track('wire_added', { level: level.id, seconds, inside: isInside(at) });
      return r?.ok ?? false;
    },
    [wiring, level.id, isInside],
  );
  const unwire = useCallback(
    (from: WireEnd, to: WireEnd, at: EditAt) => {
      const r = wiring.run((src) => removeWire(src, from, to, { into: at.circuit }), {
        focus: false,
      });
      const seconds = secondsSince(visit.current.opened);
      if (r?.ok) track('wire_removed', { level: level.id, seconds, inside: isInside(at) });
      return r?.ok ?? false;
    },
    [wiring, level.id, isInside],
  );
  const deleteNode = useCallback(
    (name: string, at: EditAt) => {
      const r = wiring.run((src) => removeNode(src, name, { into: at.circuit }), {
        focus: false,
      });
      const seconds = secondsSince(visit.current.opened);
      if (r?.ok) track('node_deleted', { level: level.id, seconds, inside: isInside(at) });
      return r?.ok ?? false;
    },
    [wiring, level.id, isInside],
  );
  // The level's own switches and outputs stay: it's graded on them. Only on
  // the circuit on show: a node inside another of the same name is the player's.
  const canDeleteNode = useCallback(
    (name: string, at: EditAt) =>
      at.circuit !== topName.current ||
      (!level.inputs.includes(name) && !level.outputs.includes(name)),
    [level],
  );
  // The circuits a level hands over finished can be looked inside but not changed.
  const canEdit = useCallback(
    (circuit: string) => !givenCircuits(level).includes(circuit),
    [level],
  );
  // A node clicked on the canvas: select where it's declared, in the circuit it's in.
  const revealNode = useCallback((label: string, at: EditAt) => {
    const ed = editor.current?.getEditor();
    const model = ed?.getModel();
    const lines = model?.getLinesContent() ?? [];
    // Code that doesn't parse yet: look through all of it, as before.
    const [from, to] = (model && circuitLines(model, at.circuit)) ?? [0, lines.length - 1];
    let line = to;
    while (line >= from && !lines[line].trimStart().startsWith(`${label}:`)) line--;
    if (!ed || line < from) return;
    const column = lines[line].indexOf(label) + 1;
    ed.setSelection({
      startLineNumber: line + 1,
      startColumn: column,
      endLineNumber: line + 1,
      endColumn: column + label.length,
    });
    ed.revealLineInCenterIfOutsideViewport(line + 1);
  }, []);
  // Going into a circuit, or back out: show its code. Not on the first
  // report, the circuit the level opens on, which the editor already shows,
  // nor again for the circuit already shown (the canvas drawn afresh).
  const shownBefore = useRef<string | null>(null);
  const [shownCircuit, setShownCircuit] = useState<string | null>(null);
  // The circuit on the canvas, for the guide: the top level, or one opened.
  const [onCanvas, setOnCanvas] = useState<string | null>(null);
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  const revealCircuit = useCallback((at: EditAt) => {
    setOnCanvas(at.circuit);
    setVisited((seen) => (seen.has(at.circuit) ? seen : new Set(seen).add(at.circuit)));
    const before = shownBefore.current;
    shownBefore.current = at.circuit;
    const ed = editor.current?.getEditor();
    const model = ed?.getModel();
    if (before === null || before === at.circuit || !ed || !model) return;
    // The editor marks it for a moment.
    setShownCircuit(at.circuit);
    const lines = circuitLines(model, at.circuit);
    if (lines) ed.revealLinesNearTop(lines[0] + 1, lines[1] + 1);
  }, []);
  useEffect(() => () => stopWatchingColour.current(), []);
  const editorShown = editorReady || timedOut;
  const canvasShown = canvasReady || timedOut;
  const revealed = editorShown && canvasShown;
  const welcome = useWelcome(revealed, level.id);

  // The level intro waits until the welcome is over.
  useEffect(() => {
    if (!revealed || welcome.open || welcome.answer === undefined) return;
    if (level.intro && !readSeenIntros().includes(level.id)) setIntroOpen(true);
  }, [level.id, level.intro, revealed, welcome.open, welcome.answer]);

  const dismissIntro = useCallback(() => {
    markIntroSeen(level.id);
    setIntroOpen(false);
  }, [level.id]);

  // Saved from the change event, not an effect on `source`, so mounting never
  // writes the stub over a real draft.
  const pendingDraft = useRef<string | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveDraft = useCallback(
    (next: string) => {
      pendingDraft.current = next;
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => {
        draftTimer.current = null;
        pendingDraft.current = null;
        writeDraft(level.id, next);
      }, DRAFT_DEBOUNCE_MS);
    },
    [level.id],
  );

  // Flush a pending draft on leave, e.g. clicking "Map" straight after typing.
  useEffect(
    () => () => {
      if (!draftTimer.current) return;
      clearTimeout(draftTimer.current);
      if (pendingDraft.current !== null) writeDraft(level.id, pendingDraft.current);
    },
    [level.id],
  );

  // Preview the level's target circuit, not a helper defined after it, or the
  // test bench it's shown in. Falls back to the last circuit so a misnamed
  // target still draws.
  const shownName = level.show ?? level.target;
  const select = useCallback(
    (circuits: CircuitIR[]) =>
      circuits.find((c) => c.name === shownName) ?? circuits[circuits.length - 1],
    [shownName],
  );

  // The canvas draws clickable switches and LEDs for the circuit's ports.
  const preview = useSimulation({ source, circuit: select });
  compiled.current = preview.state.circuit;
  definitionsRef.current = preview.state.definitions;
  const { state, actions } = preview;
  // The clock controls' presses, recorded; the victory run keeps `actions`.
  const clock = useTrackedClock(preview, level.id);
  // A compile error, or the session failing to open.
  const rawError = state.compileError?.message ?? state.error;
  const previewError = rawError ? plainError(rawError) : rawError;

  // A compile error counts as finished too.
  const simulated = (state.portValues?.size ?? 0) > 0 || previewError !== null;
  useEffect(() => {
    if (simulated) setCanvasReady(true);
  }, [simulated]);

  const victory = useVictoryRun(level.vectors, actions);

  // The sandbox runs banned gates anyway, so the canvas keeps showing the last
  // circuit without one. Same check as the grader, so the two never disagree.
  const lastPermitted = useRef<{
    circuit: CircuitIR | null;
    definitions: typeof state.definitions;
  } | null>(null);

  const forbidden = useMemo(() => {
    if (!state.circuit || !state.definitions) return [];
    try {
      return forbiddenPrimitives(elaborate(state.circuit, state.definitions), level.allowed);
    } catch {
      // Half-typed netlists often fail to elaborate; the compile error covers it.
      return [];
    }
  }, [state.circuit, state.definitions, level.allowed]);

  if (forbidden.length === 0 && state.circuit) {
    lastPermitted.current = { circuit: state.circuit, definitions: state.definitions };
  }
  // With no earlier good circuit, show nothing rather than the banned gate.
  const shown = forbidden.length > 0 ? lastPermitted.current : null;
  const canvasCircuit = shown ? shown.circuit : forbidden.length > 0 ? null : state.circuit;
  topName.current = canvasCircuit?.name ?? null;
  const canvasDefinitions = shown
    ? shown.definitions
    : forbidden.length > 0
      ? null
      : state.definitions;
  const guide = useMemo(() => guideFor(level), [level]);
  const levelOne = isFirstLevel(level.id);
  // Level 1's guide, once closed, stays closed; a later one closes for this visit.
  const [guideClosed, setGuideClosed] = useState(false);
  const guideAt = useGuideStep(guideClosed ? null : guide, level.id, level.inputs, {
    source,
    circuits: state.circuits,
    shown: onCanvas,
    visited,
    solved: result?.status === 'pass',
  });
  const view = onboardingView(welcome.answer, guideAt.step, levelOne);
  const guideStep = typeof view === 'number' ? view : null;
  const closeGuide = useMemo(
    () => (levelOne ? welcome.closeGuide : () => setGuideClosed(true)),
    [levelOne, welcome.closeGuide],
  );
  useLevelGuide({
    ready: revealed,
    level: level.id,
    welcome: welcome.open ? welcomeFor(level) : null,
    onChoose: welcome.choose,
    onClose: closeGuide,
    steps: guide?.steps ?? NO_STEPS,
    step: guideStep,
  });
  // The Submit step lights up the truth table below it, so the spec must be open.
  const onSubmitStep = guideStep !== null && guide?.steps[guideStep]?.target === 'submit';
  useEffect(() => {
    if (!onSubmitStep) return;
    setSpecOpen(true);
    document.body.classList.add('simten-guide-submit');
    return () => document.body.classList.remove('simten-guide-submit');
  }, [onSubmitStep]);
  // On level 1 the canvas gets more of the row, so the circuit is the thing to touch first.
  const codeSize = levelOne ? '35%' : '45%';
  const canvasSize = levelOne ? '65%' : '55%';
  const { onFlip } = guideAt;
  // Flipping a switch on the canvas moves the guide along, and is counted.
  const canvasActions = useMemo(
    () => ({
      ...actions,
      toggle: (name: string) => {
        visit.current.flips++;
        onFlip(name);
        return actions.toggle(name);
      },
    }),
    [actions, onFlip],
  );

  // The canvas draws the simulation it's given. This one shows the last
  // permitted circuit, and no error: errors go under the editor, so the
  // diagram survives typos.
  const canvasSimulation = useMemo(
    () => ({
      ...preview,
      actions: canvasActions,
      state: {
        ...preview.state,
        circuit: canvasCircuit,
        definitions: canvasDefinitions,
        error: null,
      },
    }),
    [preview, canvasActions, canvasCircuit, canvasDefinitions],
  );

  const onSubmit = useCallback(async () => {
    // Null only before the sandbox has mounted.
    if (!sandbox) return;
    setSubmitting(true);
    try {
      const verdict = await grade(sandbox, level, source);
      const attempt = ++visit.current.attempts;
      track('level_submitted', {
        level: level.id,
        result: verdict.status,
        failure: verdict.status === 'fail' ? verdict.failure.kind : undefined,
        // Which step of the sequence or row of the table was wrong, and what
        // the circuit gave there: enough to see where players get stuck.
        step:
          verdict.status === 'fail' && verdict.failure.kind === 'vector'
            ? verdict.failure.index + 1
            : undefined,
        got:
          verdict.status === 'fail' && verdict.failure.kind === 'vector'
            ? verdict.failure.actual
            : undefined,
        attempt,
        seconds: secondsSince(visit.current.opened),
        flips: visit.current.flips,
      });
      if (verdict.status === 'pass') {
        visit.current.passed = true;
        track('level_passed', {
          level: level.id,
          attempts: attempt,
          seconds: secondsSince(visit.current.opened),
          gates: verdict.gates,
        });
      }
      // Fails after a pass are someone trying for fewer gates, not someone
      // stuck, so they don't count towards the stuck hint.
      if (verdict.status !== 'pass' && !visit.current.passed) setFailed((n) => n + 1);
      setResult(verdict);
      setCompleteDismissed(false);
      // The verdict shows in the spec panel.
      setSpecOpen(true);
      if (verdict.status === 'pass') {
        writeProgress(level.id, { gates: verdict.gates });
        victory.start();
      } else victory.reset();
    } finally {
      setSubmitting(false);
    }
  }, [sandbox, level, source, victory]);

  const onReset = useCallback(() => {
    if (draftTimer.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = null;
    }
    pendingDraft.current = null;
    clearDraft(level.id);
    clearLayout(level.id);
    track('level_reset', { level: level.id });
    setSource(level.stub);
    setPlacements(level.start ?? {});
    setPlacementsInside({});
    setResult(null);
    victory.reset();
  }, [level.id, level.stub, level.start, victory]);

  const onNodeOpen = useMemo(() => nodeOpened('level', level.id), [level.id]);

  const diagnostics = useMemo(() => nameDiagnostics(source, level.target), [source, level.target]);

  // Autocomplete only what this level allows. `permittedFor` adds the circuits
  // that are always free, like `Switch`.
  // "+ Add node" offers the player's own circuits that fit inside the one on
  // show (those the level hands over among them), then the gates the level
  // allows, as two groups, so nothing it adds is refused.
  const { circuits: compiledCircuits, definitions: compiledDefinitions } = preview.state;
  // Kept per circuit until the code changes, since the canvas asks on every render.
  const menuFor = useMemo(() => {
    const menus = new Map<string, (readonly string[])[]>();
    return (into: string) => {
      let menu = menus.get(into);
      if (!menu) {
        menu = [
          placeableCircuits(source, compiledCircuits, compiledDefinitions, into),
          level.allowed,
        ];
        menus.set(into, menu);
      }
      return menu;
    };
  }, [source, compiledCircuits, compiledDefinitions, level.allowed]);
  // A part dragged out of the Add node menu onto the canvas stays where it's let go.
  const { add: addNode, problem: dropProblem } = useAddNode(editor, { fallback: noEditor });
  const dropPart = useCallback(
    (circuit: string, _point: CanvasPoint, into: EditAt) => {
      const added = addNode(circuit, { into: into.circuit });
      if (!added) return undefined;
      track('node_added', {
        level: level.id,
        circuit: trackedName(circuit),
        seconds: secondsSince(visit.current.opened),
        via: 'dragged',
        inside: isInside(into),
      });
      // The canvas places it where it was let go.
      return added.name;
    },
    [addNode, level.id, isInside, trackedName],
  );
  const intellisense = useMemo(
    () => ({
      globals: false,
      extraLibs: {
        'file:///simten-globals.d.ts': buildGlobalsFor(permittedFor(level.allowed)),
      },
    }),
    [level.allowed],
  );

  const solved = result?.status === 'pass';
  const next = useMemo(() => nextLevel(level.id), [level.id]);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-gray-50 dark:bg-[#111113]">
      <HeaderBar linkHome>
        <div className="h-5 w-px bg-border" />
        <span className="shrink-0 text-sm font-semibold text-foreground/80">{level.title}</span>
        {/* The tagline, since this truncates. The full brief is in the spec panel. */}
        <p className="hidden truncate text-xs text-muted-foreground lg:block" title={level.tagline}>
          {level.tagline}
        </p>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {solved && victory.complete && (
            <button
              type="button"
              onClick={() => setCompleteDismissed(false)}
              className="whitespace-nowrap rounded-md border border-emerald-500/50 px-3 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400"
            >
              Solved · {result?.status === 'pass' ? result.gates : 0}
            </button>
          )}
          <Link
            to="/computer"
            title="Back to the map"
            aria-label="Back to the map"
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-3 py-1.5 text-xs font-medium no-underline"
          >
            <Network className="h-3.5 w-3.5 -rotate-90" />
            Map
          </Link>
          {/* Monaco keeps its undo stack, so a misclick is one ⌘Z. */}
          <button
            type="button"
            onClick={onReset}
            title="Restore this level's starting code"
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-3 py-1.5 text-xs font-medium"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              setSpecOpen(!specOpen);
            }}
            // Fixed width so the label change doesn't shift the buttons beside it.
            className="min-w-[5.5rem] whitespace-nowrap rounded-md border border-border px-3 py-1.5 text-xs font-medium"
          >
            {specOpen ? 'Hide spec' : 'Show spec'}
          </button>
          <button
            type="button"
            data-tour="submit"
            onClick={onSubmit}
            disabled={submitting}
            className="whitespace-nowrap rounded-md bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {submitting ? 'Checking…' : 'Submit'}
          </button>
          <DiscordLink location="level_header" />
          <GitHubLink />
          <ThemeToggle />
        </div>
      </HeaderBar>

      <div className="min-h-0 flex-1">
        {/* Panels clip via `style={CLIP}`: the library's inline `overflow: auto`
            flashed scrollbars while Monaco and the canvas caught up on resize. */}
        <ResizablePanelGroup orientation="vertical">
          <ResizablePanel minSize="120px" style={CLIP}>
            <ResizablePanelGroup>
              {/* Sizes are strings: to the panel library a bare number means pixels. */}
              <ResizablePanel
                defaultSize={codeSize}
                minSize="20%"
                className="flex flex-col"
                style={CLIP}
              >
                <div data-tour="editor" className={`min-h-0 flex-1 ${fadeIn(editorShown)}`}>
                  <CodeEditor
                    ref={editor}
                    value={source}
                    // The circuit the canvas just went into or back out to.
                    highlightCircuit={shownCircuit ?? undefined}
                    onChange={(v, change) => {
                      const next = v ?? '';
                      setSource(next);
                      saveDraft(next);
                      const ed = editor.current?.getEditor();
                      const via = editVia({
                        fromCanvas: !!ed && isApplyingSourceChange(ed),
                        pasting: pasting.current,
                        undoing: change.isUndoing || change.isRedoing,
                      });
                      if (via && !visit.current.editedVia.has(via)) {
                        visit.current.edited = true;
                        visit.current.editedVia.add(via);
                        track('level_edited', {
                          level: level.id,
                          seconds: secondsSince(visit.current.opened),
                          via,
                        });
                      }
                      // An edit invalidates the verdict.
                      if (result) {
                        setResult(null);
                        victory.reset();
                      }
                    }}
                    diagnostics={diagnostics}
                    intellisense={intellisense}
                    onMount={(ed) => {
                      // Before Monaco applies a paste, so its change is known as one.
                      ed.getDomNode()?.addEventListener(
                        'paste',
                        () => {
                          pasting.current = true;
                          setTimeout(() => {
                            pasting.current = false;
                          });
                        },
                        true,
                      );
                      stopWatchingColour.current = onFirstColour(ed.getDomNode(), () =>
                        setEditorReady(true),
                      );
                      const at = givenPreambleEnd(
                        ed.getModel()?.getLinesContent() ?? [],
                        level.target,
                      );
                      const reveal = () => {
                        if (at !== null) ed.revealLineNearTop(at, 0);
                      };
                      // Fold the given circuits (`#region`). Monaco finds regions
                      // after mount, so wait for the first decorations pass.
                      const fold = ed.getAction('editor.foldAllMarkerRegions');
                      const folds = ed.getModel()?.getValue().includes('// #region') ?? false;
                      if (!fold || !folds) {
                        reveal();
                        return;
                      }
                      let done = false;
                      const run = () => {
                        if (done) return;
                        done = true;
                        listener.dispose();
                        void fold.run();
                      };
                      const listener = ed.onDidChangeModelDecorations(run);
                      setTimeout(run, 400);
                    }}
                    beforeMount={registerSimtenThemes}
                    theme={SIMTEN_DARK}
                    typeAcquisition={TYPE_ACQUISITION}
                    loading={editorFailed ? EDITOR_FAILED : undefined}
                  />
                </div>
                {/* Errors go here, not over the canvas, so the diagram survives typos. */}
                {previewError && <ErrorDisplay error={previewError} />}
              </ResizablePanel>

              <ResizableHandle withHandle />

              <ResizablePanel defaultSize={canvasSize} minSize="20%" style={CLIP}>
                <div data-tour="canvas" className={`relative h-full ${fadeIn(canvasShown)}`}>
                  {canvasCircuit ? (
                    <CircuitCanvas
                      simulation={canvasSimulation}
                      placements={placements}
                      placementsInside={placementsInside}
                      onPlacementsChange={(next, at) =>
                        at.circuit === canvasCircuit.name
                          ? place(next)
                          : placeInside(at.circuit, next)
                      }
                      canEdit={canEdit}
                      onCircuitShown={revealCircuit}
                      onNodeClick={revealNode}
                      onNodeOpen={onNodeOpen}
                      onWire={wire}
                      onUnwire={unwire}
                      onDeleteNode={deleteNode}
                      canDeleteNode={canDeleteNode}
                      onDropPart={dropPart}
                      toolbar={(at) => (
                        <div className="flex min-w-0 items-center gap-2">
                          <AddNodeButton
                            editor={editor}
                            fallback={noEditor}
                            into={at.circuit}
                            sections={menuFor(at.circuit)}
                            definitions={preview.state.definitions}
                            onAdded={({ circuit }) =>
                              track('node_added', {
                                level: level.id,
                                circuit: trackedName(circuit),
                                seconds: secondsSince(visit.current.opened),
                                via: 'menu',
                                inside: isInside(at),
                              })
                            }
                          />
                          <EditProblem problem={wiring.problem ?? dropProblem} />
                        </div>
                      )}
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-sm text-muted-foreground">
                      Your circuit appears here as you write it.
                    </div>
                  )}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel
            panelRef={specPanel}
            defaultSize="170px"
            minSize="96px"
            maxSize="50%"
            collapsible
            groupResizeBehavior="preserve-pixel-size"
            // Dragging it shut keeps the header button's label in sync.
            onResize={(size) => setSpecOpen(size.inPixels > 0)}
            style={CLIP}
          >
            <section aria-label="Level spec" className="h-full bg-background">
              <SpecPanel
                level={level}
                result={result}
                activeRow={victory.active}
                provenRows={victory.proven}
                checking={submitting || (result?.status === 'pass' && !victory.complete)}
                hint={stuckHint(level, failed, askedHint)}
                onAskHint={level.stuckHint ? () => setAskedHint(true) : undefined}
              />
            </section>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Keyed off the circuit on screen, not the level, so an early flip-flop
          gets controls and a blank sequential stub doesn't. */}
      {state.isSequential && (
        <div
          className="flex shrink-0 items-center border-t border-border bg-card/95 px-3"
          style={{ height: CLOCK_BAR_PX }}
        >
          <ClockControls simulation={clock} showSpeed showScrubber chromeless />
        </div>
      )}
      <LevelIntro level={level} open={introOpen} onDismiss={dismissIntro} />

      {result?.status === 'pass' && (
        <LevelComplete
          // Waits for the victory run to finish.
          open={victory.complete && !completeDismissed}
          onOpenChange={(o) => setCompleteDismissed(!o)}
          level={level}
          next={next}
        />
      )}
    </div>
  );
}
