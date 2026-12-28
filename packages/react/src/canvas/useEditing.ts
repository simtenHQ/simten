/**
 * How the canvas edits, for the top level and each circuit opened in the
 * drill-down alike: which circuits can be edited, the edits as code names
 * them, where nodes were placed, and why a circuit can't be edited.
 *
 * A circuit can be edited when the page's code defines it and the page
 * doesn't keep it fixed (`canEdit`), such as one a level hands over finished.
 * The library's circuits never can. Each opened circuit keeps its own
 * placements, shared by its copies as they share its code.
 */

import type { CircuitIR } from '@simten/core/internal';
import { useCallback, useMemo } from 'react';
import type { LevelOptions } from './CompositeInspectorDialog';
import { type CanvasEdits, type EditAt, editsFor, inLibrary } from './edits';
import type { Placements } from './placements';
import type { DrawnCircuit, InspectorFrame } from './types';

export interface EditingOptions extends CanvasEdits {
  /** Every circuit the page's code defines. */
  circuits: readonly CircuitIR[];
  /** The circuit on the canvas, and as drawn. */
  circuit: CircuitIR | null;
  drawn: DrawnCircuit | null;
  canEdit?: (circuit: string) => boolean;
  onPlacementsChange?: (next: Placements, at: EditAt) => void;
  placementsInside?: Record<string, Placements>;
  onNodeClick?: (label: string, at: EditAt) => void;
}

const EMPTY: Placements = {};

export function useEditing({
  circuits,
  circuit,
  drawn,
  canEdit,
  onPlacementsChange,
  placementsInside,
  onNodeClick,
  onWire,
  onUnwire,
  onDeleteNode,
  canDeleteNode,
}: EditingOptions) {
  const ownNames = useMemo(() => new Set(circuits.map((c) => c.name)), [circuits]);
  const editable = useCallback(
    (name: string) => ownNames.has(name) && (canEdit?.(name) ?? true),
    [ownNames, canEdit],
  );
  // Why an opened circuit can't be edited: it's the library's, or, on a page
  // that edits at all, the page keeps it fixed. A page that only shows
  // circuits (a blog post) says nothing about its own.
  const editsAnything = !!(onWire || onUnwire || onDeleteNode);
  const badgeOf = useCallback(
    (frame: InspectorFrame): LevelOptions['badge'] => {
      const name = frame.componentName;
      if (!ownNames.has(name) && inLibrary(name)) return 'library';
      return editsAnything && !editable(name) ? 'read-only' : null;
    },
    [ownNames, editable, editsAnything],
  );

  const topAt = useMemo(() => (circuit ? { circuit: circuit.name } : null), [circuit]);
  const pageEdits = useMemo(
    (): CanvasEdits => ({ onWire, onUnwire, onDeleteNode, canDeleteNode }),
    [onWire, onUnwire, onDeleteNode, canDeleteNode],
  );
  // A circuit built on the page (`useSimulation(HalfAdder)`) has no code to
  // edit, but the page can still take wires for it, so the top level only
  // asks the page. A primitive drawn as one box has no inside to edit.
  const topEditable =
    !!drawn &&
    !!topAt &&
    !drawn.nodes.some((n) => n.path === '') &&
    (canEdit?.(topAt.circuit) ?? true);
  const edits = useMemo(
    () => (topEditable && drawn && topAt ? editsFor(drawn, pageEdits, topAt) : {}),
    [topEditable, drawn, topAt, pageEdits],
  );
  const placeTop = useMemo(
    () =>
      onPlacementsChange && topAt
        ? (next: Placements) => onPlacementsChange(next, topAt)
        : undefined,
    [onPlacementsChange, topAt],
  );

  /** How a circuit opened in the drill-down behaves: like the top level when it's the page's own. */
  const levelFor = useCallback(
    (frame: InspectorFrame, view: DrawnCircuit): LevelOptions => {
      const name = frame.componentName;
      if (!editable(name)) return { at: null, edits: {}, badge: badgeOf(frame) };
      const at = { circuit: name };
      const kept = placementsInside && onPlacementsChange;
      return {
        at,
        edits: editsFor(view, pageEdits, at),
        badge: null,
        placements: kept ? (placementsInside[name] ?? EMPTY) : undefined,
        onPlacementsChange: kept ? (next) => onPlacementsChange(next, at) : undefined,
        onNodeClick: onNodeClick && ((label) => onNodeClick(label, at)),
      };
    },
    [editable, badgeOf, pageEdits, placementsInside, onPlacementsChange, onNodeClick],
  );

  return { topAt, topEditable, edits, placeTop, levelFor, badgeOf };
}
