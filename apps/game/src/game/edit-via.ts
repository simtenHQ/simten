/**
 * How a change to a level's code was made, for analytics: on the canvas (a
 * wire drawn or deleted, a node added or deleted, which write the code), or
 * typed or pasted in the code itself. Undo and redo aren't new changes.
 */
export type EditVia = 'canvas' | 'typed' | 'pasted';

export function editVia(change: {
  fromCanvas: boolean;
  pasting: boolean;
  undoing: boolean;
}): EditVia | null {
  if (change.undoing) return null;
  if (change.fromCanvas) return 'canvas';
  return change.pasting ? 'pasted' : 'typed';
}
