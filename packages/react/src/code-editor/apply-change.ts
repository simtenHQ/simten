/**
 * Apply a `SourceChange` (from `insertNode`, `insertWire` or `removeWire`) to
 * a Monaco editor the way a person's edit would land: one ⌘Z takes it out,
 * the line it touched flashes, and the cursor goes where they'd keep typing.
 */

import type { editor } from 'monaco-editor';
import type { SourceChange } from './circuit-source';

/** How long the changed line stays highlighted. */
const HIGHLIGHT_MS = 1600;

const HIGHLIGHT_CLASS = 'simten-source-changed';

/**
 * Monaco draws decorations inside its own DOM, so the highlight needs a real
 * stylesheet rule rather than a utility class. Added once, on first use.
 */
function ensureHighlightStyle() {
  if (typeof document === 'undefined' || document.getElementById(HIGHLIGHT_CLASS)) return;
  const style = document.createElement('style');
  style.id = HIGHLIGHT_CLASS;
  style.textContent = `@keyframes ${HIGHLIGHT_CLASS} { from { background: rgba(250, 204, 21, 0.28); } to { background: transparent; } }
.${HIGHLIGHT_CLASS} { animation: ${HIGHLIGHT_CLASS} ${HIGHLIGHT_MS}ms ease-out forwards; }`;
  document.head.appendChild(style);
}

/** Editors in the middle of `applySourceChange`. */
const applying = new WeakSet<editor.IStandaloneCodeEditor>();

/**
 * Whether `ed`'s content is changing because of `applySourceChange`: true
 * inside its change listeners while the edit lands, so a page can tell an
 * edit made from the canvas or a menu from one typed.
 */
export function isApplyingSourceChange(ed: editor.IStandaloneCodeEditor): boolean {
  return applying.has(ed);
}

/**
 * Apply `change` to `ed`, as one undo step. The line at `change.offset`
 * flashes and comes into view, and the cursor goes `cursorAfter` characters
 * past it: the end of what was added, say. `focus` moves focus to the editor.
 */
export function applySourceChange(
  ed: editor.IStandaloneCodeEditor,
  change: SourceChange,
  cursorAfter = 0,
  focus = true,
): void {
  const model = ed.getModel();
  if (!model) return;
  const range = (start: number, end: number) => {
    const s = model.getPositionAt(start);
    const e = model.getPositionAt(end);
    return {
      startLineNumber: s.lineNumber,
      startColumn: s.column,
      endLineNumber: e.lineNumber,
      endColumn: e.column,
    };
  };
  // Undo stops on both sides make the whole change one ⌘Z.
  ed.pushUndoStop();
  // Change listeners run inside `executeEdits`, so they see the flag.
  applying.add(ed);
  try {
    ed.executeEdits(
      'simten',
      change.edits.map((e) => ({ range: range(e.start, e.end), text: e.text })),
    );
  } finally {
    applying.delete(ed);
  }
  ed.pushUndoStop();

  const at = model.getPositionAt(change.offset);
  ensureHighlightStyle();
  const highlight = ed.createDecorationsCollection([
    {
      range: {
        startLineNumber: at.lineNumber,
        startColumn: 1,
        endLineNumber: at.lineNumber,
        endColumn: 1,
      },
      options: { isWholeLine: true, className: HIGHLIGHT_CLASS },
    },
  ]);
  setTimeout(() => highlight.clear(), HIGHLIGHT_MS);
  ed.setPosition(model.getPositionAt(change.offset + cursorAfter));
  ed.revealLineInCenterIfOutsideViewport(at.lineNumber);
  if (focus) ed.focus();
}
