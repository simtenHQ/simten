/**
 * When a level's stuck hint shows.
 *
 * After the second failed submit, not the first: one miss is part of working a
 * level out, and a hint that arrives straight away takes the puzzle with it.
 * Two misses in one visit is where the players we watched gave up.
 */

import type { Level } from './types';

/** Failed submits, this visit, before the hint shows. */
export const STUCK_AFTER = 2;

/** The hint to show after `failed` failed submits, or null for none yet. */
export function stuckHint(level: Level, failed: number): string | null {
  return failed >= STUCK_AFTER ? (level.stuckHint ?? null) : null;
}
