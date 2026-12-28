/**
 * Edits made on a canvas, as code names them, for whichever circuit it shows:
 * the top level, or one opened in the drill-down. A pin on a port's switch or
 * lamp is the circuit's own port (`node: ''`), those switches and lamps aren't
 * nodes to delete, and every edit says which circuit it's in, so the page can
 * pass it to `insertWire`'s `into`.
 */

import { getStdLibrary } from '@simten/core/internal';
import { ownEnd } from './ports-view';
import type { DrawnCircuit } from './types';
import type { WireEnd } from './wiring';

/** The circuit an edit was made in, by the name in `circuit('Name', …)`. */
export interface EditAt {
  circuit: string;
}

/** What a page hands the canvas to edit with. */
export interface CanvasEdits {
  onWire?: (from: WireEnd, to: WireEnd, at: EditAt) => boolean | undefined;
  onUnwire?: (from: WireEnd, to: WireEnd, at: EditAt) => boolean | undefined;
  onDeleteNode?: (node: string, at: EditAt) => boolean | undefined;
  canDeleteNode?: (node: string, at: EditAt) => boolean;
}

/** The same edits, for one drawn circuit, as `FlowCanvas` takes them. */
export interface DrawnEdits {
  onWire?: (from: WireEnd, to: WireEnd) => boolean | undefined;
  onUnwire?: (from: WireEnd, to: WireEnd) => boolean | undefined;
  onDeleteNode?: (node: string) => boolean | undefined;
  canDeleteNode?: (node: string) => boolean;
}

/**
 * `edits` for `drawn`, the circuit `at` as the canvas draws it. Nothing for a
 * primitive drawn as one box (`ports-view.ts`), which has no inside to edit.
 */
export function editsFor(drawn: DrawnCircuit, edits: CanvasEdits, at: EditAt): DrawnEdits {
  if (drawn.nodes.some((n) => n.path === '')) return {};
  const { onWire, onUnwire, onDeleteNode, canDeleteNode } = edits;
  const own = (from: WireEnd, to: WireEnd) => [ownEnd(drawn, from), ownEnd(drawn, to), at] as const;
  const isOwn = (id: string) => drawn.nodes.some((n) => n.id === id && n.port === undefined);
  return {
    onWire: onWire && ((from, to) => onWire(...own(from, to))),
    onUnwire: onUnwire && ((from, to) => onUnwire(...own(from, to))),
    onDeleteNode: onDeleteNode && ((node) => onDeleteNode(node, at)),
    canDeleteNode: (node) => isOwn(node) && (canDeleteNode?.(node, at) ?? true),
  };
}

/** Whether Simten's standard library has a circuit of this name. */
export const inLibrary = (circuit: string) =>
  getStdLibrary().definitions.resolveCircuit(circuit) !== undefined;
