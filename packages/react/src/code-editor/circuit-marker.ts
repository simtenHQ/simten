/**
 * A bar in the editor's margin beside the lines of one circuit, shown for a
 * moment when a canvas beside the editor goes into that circuit or back out,
 * the way an editor marks where "go to definition" landed. It fades, like the
 * flash on a changed line, but in blue, so the two never read alike.
 */

import type { editor } from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { circuitSpan } from './circuit-source';

const MARKER_CLASS = 'simten-circuit-shown';
/** How long the bar shows before it has faded. */
const MARKER_MS = 1600;

/**
 * Monaco draws decorations inside its own DOM, so the bar needs a real
 * stylesheet rule rather than a utility class. Added once, on first use.
 */
function ensureMarkerStyle() {
  if (typeof document === 'undefined' || document.getElementById(MARKER_CLASS)) return;
  const style = document.createElement('style');
  style.id = MARKER_CLASS;
  // Held for most of its time, so it's seen, then faded.
  style.textContent = `@keyframes ${MARKER_CLASS} { 0%, 65% { opacity: 1; } 100% { opacity: 0; } }
.${MARKER_CLASS} { background: rgba(96, 165, 250, 0.7); width: 3px !important; margin-left: 4px; animation: ${MARKER_CLASS} ${MARKER_MS}ms ease-out forwards; }`;
  document.head.appendChild(style);
}

/**
 * Marks `circuit`'s lines in `ed` for a moment each time `circuit` changes,
 * found by parsing the editor's code. Nothing when it doesn't parse, or for
 * no `circuit`. Typing and recompiles don't mark it again.
 */
export function useCircuitMarker(
  ed: editor.IStandaloneCodeEditor | null,
  circuit: string | undefined,
) {
  const marker = useRef<editor.IEditorDecorationsCollection | null>(null);
  useEffect(() => {
    if (!ed || !circuit) return;
    const model = ed.getModel();
    const span = model && circuitSpan(model.getValue(), circuit);
    if (!model || !span) return;
    ensureMarkerStyle();
    marker.current ??= ed.createDecorationsCollection();
    marker.current.set([
      {
        range: {
          startLineNumber: model.getPositionAt(span.start).lineNumber,
          startColumn: 1,
          endLineNumber: model.getPositionAt(span.end).lineNumber,
          endColumn: 1,
        },
        options: { isWholeLine: true, linesDecorationsClassName: MARKER_CLASS },
      },
    ]);
    const done = setTimeout(() => marker.current?.clear(), MARKER_MS);
    return () => clearTimeout(done);
  }, [ed, circuit]);
}
