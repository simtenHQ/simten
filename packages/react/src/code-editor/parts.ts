/**
 * What the "+ Add node" menu needs to know about a part, read from Simten's
 * standard library.
 */

import { isCircuit } from '@simten/core/internal';
import * as std from '@simten/core/std';

const library: Record<string, unknown> = std;

/**
 * Whether a part takes options, so a node of it is written as a call:
 * `ff: DFlipFlop()` rather than `ff: DFlipFlop`. False for a name the standard
 * library doesn't have.
 */
export function isPartFactory(part: string): boolean {
  const value = library[part];
  return typeof value === 'function' && !isCircuit(value);
}
