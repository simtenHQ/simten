/**
 * When a level's stuck hint shows.
 *
 * Whenever the player asks for it, and by itself after the second failed
 * submit, not the first: one miss is part of working a level out, and a hint
 * that arrives straight away takes the puzzle with it. Two misses in one visit
 * is where the players we watched gave up. Asking covers the ones who never
 * submit at all: one sat on OR for twelve minutes, with the right gate on the
 * canvas, and left without a single submit.
 */

import type { Level } from './types';

/** Failed submits, this visit, before the hint shows. */
export const STUCK_AFTER = 2;

/** The hint to show after `failed` failed submits, or once `asked`; null for none yet. */
export function stuckHint(level: Level, failed: number, asked = false): string | null {
  return asked || failed >= STUCK_AFTER ? (level.stuckHint ?? null) : null;
}
