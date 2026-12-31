/**
 * Changing a CodeEditor's source from outside it, with `insertNode`,
 * `insertWire` or `removeWire`: apply the change as one undo step, or keep
 * the reason it couldn't be made to show until the code changes.
 */

import { type RefObject, useCallback, useEffect, useState } from 'react';
import { applySourceChange } from './apply-change';
import type { CodeEditorHandle } from './CodeEditor';
import type { SourceChange } from './circuit-source';

/** What `insertNode`, `insertWire` and `removeWire` return. */
type Attempt = (SourceChange & { ok: true }) | { ok: false; message: string };

export interface RunOptions<R> {
  /** How far past the change's start the cursor goes. Defaults to the end of what was added. */
  cursorAfter?: (change: R) => number;
  /** Focus the editor afterwards. Off for an edit made from the canvas, which keeps its focus. */
  focus?: boolean;
}

/** The source and its setter, for changes made while there's no editor (Monaco failed to load). */
export interface SourceState {
  source: string;
  setSource: (next: string) => void;
}

export function useSourceEdits(editor: RefObject<CodeEditorHandle | null>, fallback?: SourceState) {
  const [problem, setProblem] = useState<string | null>(null);

  // A reason the last change couldn't be made goes stale once the code changes.
  useEffect(() => {
    if (!problem) return;
    const sub = editor.current?.getEditor()?.onDidChangeModelContent(() => setProblem(null));
    return () => sub?.dispose();
  }, [problem, editor]);

  /**
   * Make a change to the editor's source with `make`, as one undo step, and
   * return what it said. Without an editor it changes `fallback` instead, or
   * returns null when there's none.
   */
  const run = useCallback(
    <R extends Attempt>(
      make: (source: string) => R,
      { cursorAfter, focus = true }: RunOptions<Extract<R, { ok: true }>> = {},
    ): R | null => {
      const ed = editor.current?.getEditor();
      const model = ed?.getModel();
      const before = model ? model.getValue() : fallback?.source;
      if (before === undefined) return null;
      const r = make(before);
      if (!r.ok) {
        setProblem(r.message);
        return r;
      }
      setProblem(null);
      const done = r as Extract<R, { ok: true }>;
      if (!ed || !model) {
        fallback?.setSource(done.source);
        return r;
      }
      const added = Math.max(0, done.source.length - before.length);
      applySourceChange(ed, done, cursorAfter ? cursorAfter(done) : added, focus);
      return r;
    },
    [editor, fallback?.source, fallback?.setSource],
  );

  return { problem, run };
}

/** The reason the last change couldn't be made, styled for the canvas's corner. */
export function EditProblem({ problem }: { problem: string | null }) {
  if (!problem) return null;
  return (
    <p
      role="status"
      title={problem}
      className="truncate rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] px-2 py-1 text-xs text-amber-600 dark:text-amber-400"
    >
      {problem}
    </p>
  );
}
