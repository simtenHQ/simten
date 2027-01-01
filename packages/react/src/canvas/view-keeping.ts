/**
 * What keeps the canvas's view still while the circuit is edited: whether it
 * all still fits the view, and which wire routes from the layout lead to a
 * node that isn't there.
 */

import type { Node } from '@xyflow/react';
import type { Change } from './classify-change';
import type { Positions } from './types';

/**
 * How far past the view's edge, in screen pixels, a circuit can reach and
 * still count as on screen: a node's measured box runs a little past what's
 * drawn of it, its pins and name row.
 */
const ON_SCREEN_SLACK = 40;

/** Whether `box`, in canvas coordinates, is all inside a `width` by `height` view. */
export function onScreen(
  box: { x: number; y: number; width: number; height: number },
  view: { x: number; y: number; zoom: number },
  width: number,
  height: number,
): boolean {
  const slack = ON_SCREEN_SLACK / view.zoom;
  const left = -view.x / view.zoom - slack;
  const top = -view.y / view.zoom - slack;
  return (
    box.x >= left &&
    box.y >= top &&
    box.x + box.width <= left + width / view.zoom + 2 * slack &&
    box.y + box.height <= top + height / view.zoom + 2 * slack
  );
}

/**
 * The placed nodes that aren't where the layout put them. The layout routes
 * every wire for its own positions, so a route to one of these leads where
 * the node isn't: drawn, it's replaced, but framed, it zoomed the view out to
 * take in the empty space the node would have been in.
 */
export function placedElsewhere(
  nodes: readonly Node[],
  positions: Positions,
  placed: ReadonlySet<string>,
): Set<string> {
  return new Set(
    nodes
      .filter((n) => {
        const laid = positions[n.id];
        return (
          placed.has(n.id) &&
          laid !== undefined &&
          (Math.abs(laid.x - n.position.x) > 0.5 || Math.abs(laid.y - n.position.y) > 0.5)
        );
      })
      .map((n) => n.id),
  );
}

/**
 * What a new drawing does to the nodes already drawn: lay them out again, and
 * whether to pin every one where it is. Held, an edit that would lay them out
 * pins them instead, so nothing moves.
 */
export function planFor(change: Change, held: boolean): { relayout: boolean; pin: boolean } {
  if (change.kind !== 'edited') return { relayout: true, pin: false };
  return { relayout: change.relayout && !held, pin: change.relayout && held };
}
