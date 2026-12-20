/**
 * The text buffer `Console` and `UART_TX` keep: the last 4 KB written, as a
 * ring of bytes in memory, with `head` where the next byte goes and `length`
 * how many are held.
 */

import type { MemoryAccess } from '../circuit/builder-types.js';

/** Bytes a text buffer holds. The onTicks repeat it as a literal: they compile from their own source. */
export const TEXT_BUFFER = 4096;

/** What a text part's `onTick` reads. */
export interface TextTick {
  data: number;
  we: number;
  text: MemoryAccess;
  head: number;
  length: number;
}

/**
 * The text a buffer holds, oldest first: `Console`'s and `UART_TX`'s view.
 * Anything that isn't a buffer is empty. It reads nothing from outside itself
 * (4096 is written out), since a view, like an eval, may be rebuilt from its
 * source text where nothing else in this file exists.
 */
export function bufferText(state: unknown): string {
  if (state === null || typeof state !== 'object') return '';
  const { text, head, length } = state as { text?: unknown; head?: unknown; length?: unknown };
  if (!(text instanceof Map) || typeof head !== 'number' || typeof length !== 'number') return '';
  const codes: number[] = new Array(length);
  const start = head - length + 4096;
  for (let i = 0; i < length; i++) codes[i] = text.get((start + i) % 4096) ?? 0;
  let out = '';
  for (let i = 0; i < codes.length; i += 1024)
    out += String.fromCharCode(...codes.slice(i, i + 1024));
  return out;
}
