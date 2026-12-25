/**
 * A level: brief, code and circuit side by side, laid out like simten.dev/circuit.
 */

import { type CircuitIR, elaborate } from '@simten/core/internal';
import {
  CircuitCanvas,
  ClockControls,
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
  EditProblem,
  insertWire,
  preloadMonaco,
  registerSimtenThemes,
  removeWire,
  SIMTEN_DARK,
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
import { CodeMessage, CodeStrip } from '../../components/CodePanelChrome';
import { DesktopOnly, useIsDesktop } from '../../components/DesktopOnly';
import { GitHubLink } from '../../components/GitHubLink';
import { HeaderBar } from '../../components/HeaderBar';
import { LevelComplete } from '../../components/LevelComplete';
import { LevelIntro } from '../../components/LevelIntro';
import { LevelOneHint, useLevelOneHint } from '../../components/LevelOneHint';
import { MobileNotice } from '../../components/MobileNotice';
import { OnboardingCard } from '../../components/OnboardingCard';
import { useOnboardingTour } from '../../components/OnboardingTour';
import { SpecPanel } from '../../components/SpecPanel';
import ThemeToggle from '../../components/ThemeToggle';
import { givenCircuits, isSkeleton } from '../../game/circuits';
import { plainError } from '../../game/explain';
import { forbiddenPrimitives, grade, permittedFor } from '../../game/grade';
import { nameDiagnostics } from '../../game/level-name';
import { LEVELS_BY_ID, nextLevel } from '../../game/levels';
import {
  clearDraft,
  clearLayout,
  isOnboarded,
  type Layout,
  markIntroSeen,
  readDrafts,
  readLayout,
  readProgress,
  readSeenIntros,
  writeDraft,
  writeLayout,
  writeProgress,
} from '../../game/storage';
import type { GradeResult, Level } from '../../game/types';
import { useCodePanel } from '../../game/useCodePanel';
import { useOnboardingCard } from '../../game/useOnboardingCard';
import { useVictoryRun } from '../../game/useVictoryRun';
import { SITE_URL } from '../__root';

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
      // Monaco loads from jsDelivr as both classic scripts and modules.
      links: [
        { rel: 'preconnect', href: 'https://cdn.jsdelivr.net' },
        { rel: 'preconnect', href: 'https://cdn.jsdelivr.net', crossOrigin: 'anonymous' },
      ],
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
export function givenPreambleEnd(lines: string[]): number | null {
  const target = lines.findIndex((l) => l.startsWith('export default circuit('));
  if (target <= 0) return null;
  if (!lines.slice(0, target).some((l) => l.includes('circuit('))) return null;
  // A circuit left for the player to finish sits above the target; open on that.
  for (let start = 0; start < target; start++) {
    if (!/^const \w+ = circuit\(/.test(lines[start])) continue;
    const end = lines.findIndex((l, i) => i > start && l.startsWith('});'));
    if (isSkeleton(lines.slice(start, end + 1).join('\n'))) return start + 1;
  }
  return target + 1;
}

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
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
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
  const [source, setSource] = useState(() => readDrafts()[level.id] ?? level.stub);
  const [placements, setPlacements] = useState(() => readLayout(level.id));
  const place = useCallback(
    (next: Layout) => {
      setPlacements(next);
      writeLayout(level.id, next);
    },
    [level.id],
  );
  const [result, setResult] = useState<GradeResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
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
    edited: false,
    passed: false,
    left: false,
  });
  useEffect(() => {
    visit.current = {
      opened: performance.now(),
      attempts: 0,
      edited: false,
      passed: false,
      left: false,
    };
    track('level_opened', {
      level: level.id,
      saved: readDrafts()[level.id] !== undefined,
      solved: Object.keys(readProgress()).length,
    });
  }, [level.id]);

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

  // Bumped by "What is this?", "How it works" and arriving on `#tour` to run the tour.
  const [tourReplays, setTourReplays] = useState(0);
  // Level 1 opens with the code folded away; see `useCodePanel`.
  const code = useCodePanel(level.id);
  const { open: openCode, showAfterPass: showCodeAfterPass } = code;
  // The tour's first step points at the editor, so unfold it first.
  const runTour = useCallback(() => {
    openCode();
    setTourReplays((n) => n + 1);
  }, [openCode]);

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
  const wiring = useSourceEdits(editor);
  // The circuit as last compiled, for port widths: a wire too wide for the
  // input it's dropped on is refused before it reaches the code.
  const compiled = useRef<CircuitIR | null>(null);
  const wire = useCallback(
    (from: WireEnd, to: WireEnd) => {
      const widthOf = compiled.current ? portWidths(compiled.current) : undefined;
      const r = wiring.run((src) => insertWire(src, from, to, { widthOf }), { focus: false });
      const seconds = secondsSince(visit.current.opened);
      if (r?.ok) track('wire_added', { level: level.id, seconds });
      return r?.ok ?? false;
    },
    [wiring, level.id],
  );
  const unwire = useCallback(
    (from: WireEnd, to: WireEnd) => {
      const r = wiring.run((src) => removeWire(src, from, to), { focus: false });
      const seconds = secondsSince(visit.current.opened);
      if (r?.ok) track('wire_removed', { level: level.id, seconds });
      return r?.ok ?? false;
    },
    [wiring, level.id],
  );
  const revealNode = useCallback((label: string) => {
    const ed = editor.current?.getEditor();
    const lines = ed?.getModel()?.getLinesContent() ?? [];
    let line = lines.length - 1;
    while (line >= 0 && !lines[line].trimStart().startsWith(`${label}:`)) line--;
    if (!ed || line < 0) return;
    const column = lines[line].indexOf(label) + 1;
    ed.setSelection({
      startLineNumber: line + 1,
      startColumn: column,
      endLineNumber: line + 1,
      endColumn: column + label.length,
    });
    ed.revealLineInCenterIfOutsideViewport(line + 1);
  }, []);
  useEffect(() => () => stopWatchingColour.current(), []);
  useEffect(() => {
    if (window.location.hash !== '#tour') return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setTourReplays((n) => n + 1);
  }, []);
  const editorShown = editorReady || timedOut;
  const canvasShown = canvasReady || timedOut;
  const revealed = editorShown && canvasShown;
  const touring = useOnboardingTour(revealed && !introOpen, tourReplays, level.id);
  const card = useOnboardingCard(revealed && !touring, level.id, runTour);

  // The level intro waits until the card and the tour are over.
  useEffect(() => {
    if (!revealed || touring || card.open || !isOnboarded()) return;
    if (level.intro && !readSeenIntros().includes(level.id)) setIntroOpen(true);
  }, [level.id, level.intro, revealed, touring, card.open]);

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

  // Preview the level's target circuit, not a helper defined after it. Falls
  // back to the last circuit so a misnamed target still draws.
  const select = useCallback(
    (circuits: CircuitIR[]) =>
      circuits.find((c) => c.name === level.target) ?? circuits[circuits.length - 1],
    [level.target],
  );

  // The canvas draws clickable switches and LEDs for the circuit's ports.
  const preview = useSimulation({ source, circuit: select });
  compiled.current = preview.state.circuit;
  const { state, actions } = preview;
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
  const canvasDefinitions = shown
    ? shown.definitions
    : forbidden.length > 0
      ? null
      : state.definitions;
  const hint = useLevelOneHint(level.id, source, result?.status === 'pass');
  const { onFlip } = hint;
  // Flipping a switch on the canvas moves level 1's hint along.
  const canvasActions = useMemo(
    () => ({
      ...actions,
      toggle: (name: string) => {
        onFlip();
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
        attempt,
        seconds: secondsSince(visit.current.opened),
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
      setResult(verdict);
      setCompleteDismissed(false);
      // The verdict shows in the spec panel.
      setSpecOpen(true);
      if (verdict.status === 'pass') {
        writeProgress(level.id, { gates: verdict.gates });
        victory.start();
        showCodeAfterPass();
      } else victory.reset();
    } finally {
      setSubmitting(false);
    }
  }, [sandbox, level, source, victory, showCodeAfterPass]);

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
    setPlacements({});
    setResult(null);
    victory.reset();
  }, [level.id, level.stub, victory]);

  const onNodeOpen = useMemo(() => nodeOpened('level', level.id), [level.id]);

  const diagnostics = useMemo(() => nameDiagnostics(source, level.target), [source, level.target]);

  // Autocomplete only what this level allows. `permittedFor` adds the circuits
  // that are always free, like `Switch`.
  // "+ Add node" offers the circuits the level hands over, then the gates it
  // allows, as two groups, so nothing it adds is refused.
  const menu = useMemo(() => [givenCircuits(level), level.allowed], [level]);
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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-gray-50 dark:bg-[#111113]">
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
          <button
            type="button"
            onClick={runTour}
            className="whitespace-nowrap px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            What is this?
          </button>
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
              <ResizablePanel
                panelRef={code.panel}
                defaultSize={code.defaultSize}
                minSize={code.minSize}
                collapsible={code.collapsible}
                collapsedSize={code.collapsedSize}
                onResize={code.onResize}
                className="relative flex flex-col"
                style={CLIP}
              >
                {code.collapsed && <CodeStrip onOpen={openCode} />}
                {code.message && <CodeMessage onDismiss={code.dismissMessage} />}
                <div
                  data-tour="editor"
                  className={`min-h-0 flex-1 ${fadeIn(editorShown)}`}
                  // Folded, Monaco still lays out at a usable width so it paints.
                  style={code.collapsed ? { minWidth: 480 } : undefined}
                >
                  <CodeEditor
                    ref={editor}
                    value={source}
                    onChange={(v) => {
                      const next = v ?? '';
                      setSource(next);
                      saveDraft(next);
                      if (!visit.current.edited) {
                        visit.current.edited = true;
                        track('level_edited', {
                          level: level.id,
                          seconds: secondsSince(visit.current.opened),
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
                      stopWatchingColour.current = onFirstColour(ed.getDomNode(), () =>
                        setEditorReady(true),
                      );
                      const at = givenPreambleEnd(ed.getModel()?.getLinesContent() ?? []);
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
                  />
                </div>
                {/* Errors go here, not over the canvas, so the diagram survives typos. */}
                {previewError && <ErrorDisplay error={previewError} />}
              </ResizablePanel>

              <ResizableHandle withHandle />

              <ResizablePanel defaultSize={code.canvasDefaultSize} minSize="20%" style={CLIP}>
                <div data-tour="canvas" className={`relative h-full ${fadeIn(canvasShown)}`}>
                  <LevelOneHint hint={hint.hint} />
                  {canvasCircuit ? (
                    <CircuitCanvas
                      simulation={canvasSimulation}
                      // The default only re-lays out when nodes change, not wires.
                      autoLayout
                      placements={placements}
                      onPlacementsChange={place}
                      onNodeClick={revealNode}
                      onNodeOpen={onNodeOpen}
                      onWire={wire}
                      onUnwire={unwire}
                      toolbar={
                        <div className="flex min-w-0 items-center gap-2">
                          <AddNodeButton
                            editor={editor}
                            sections={menu}
                            definitions={preview.state.definitions}
                            onAdded={({ circuit }) =>
                              track('node_added', {
                                level: level.id,
                                circuit,
                                seconds: secondsSince(visit.current.opened),
                              })
                            }
                          />
                          <EditProblem problem={wiring.problem} />
                        </div>
                      }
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
          <ClockControls simulation={preview} showSpeed showScrubber chromeless />
        </div>
      )}

      <OnboardingCard level={level} open={card.open} onChoose={card.choose} />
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
