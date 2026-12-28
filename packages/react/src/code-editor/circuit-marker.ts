/**
 * A bar in the editor's margin beside the lines of one circuit, the one a
 * canvas is showing, so the code says which circuit you're in. It stays while
 * that circuit is on show, unlike the flash on a changed line.
 */

import type { editor } from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { circuitSpan } from './circuit-source';

const MARKER_CLASS = 'simten-circuit-shown';

/**
 * Monaco draws decorations inside its own DOM, so the bar needs a real
 * stylesheet rule rather than a utility class. Added once, on first use.
 */
function ensureMarkerStyle() {
  if (typeof document === 'undefined' || document.getElementById(MARKER_CLASS)) return;
  const style = document.createElement('style');
  style.id = MARKER_CLASS;
  style.textContent = `.${MARKER_CLASS} { background: rgba(96, 165, 250, 0.55); width: 3px !important; margin-left: 4px; }`;
  document.head.appendChild(style);
}

/**
 * Marks `circuit`'s lines in `ed`, found by parsing `source`, or nothing with
 * no `circuit`. While the source doesn't parse, mid-edit, the bar stays where
 * it was, and Monaco moves it with the text.
 */
export function useCircuitMarker(
  ed: editor.IStandaloneCodeEditor | null,
  source: string,
  circuit: string | undefined,
) {
  const marker = useRef<editor.IEditorDecorationsCollection | null>(null);
  useEffect(() => {
    if (!ed) return;
    marker.current ??= ed.createDecorationsCollection();
    if (!circuit) {
      marker.current.clear();
      return;
    }
    const span = circuitSpan(source, circuit);
    const model = ed.getModel();
    if (!span || !model) return;
    ensureMarkerStyle();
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
  }, [ed, source, circuit]);
}
