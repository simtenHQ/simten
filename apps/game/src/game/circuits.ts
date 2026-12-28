/**
 * The finished circuits a level's starter code hands over.
 *
 * Read from the level's own stub, never from the editor, so nothing a player
 * types can change it. Every stub hands a circuit over the same way, as a
 * `const Name = circuit('Name', ...)` above the circuit the player writes, so
 * the list cannot drift from what the editor actually shows.
 *
 * Display only. Whether a submit is allowed is the grader's call, made on the
 * gates the whole circuit breaks down to.
 */

import type { Level } from './types';

export function givenCircuits(level: Level): string[] {
  // Stubs that fold their circuits keep them in one `#region`. Anything after it,
  // like a CPU's Control carried over from the last level, is the player's.
  const start = level.stub.indexOf('// #region');
  const end = level.stub.indexOf('// #endregion');
  const source = start >= 0 && end > start ? level.stub.slice(start, end) : level.stub;

  const given: string[] = [];
  for (const match of source.matchAll(/^const (\w+) = circuit\('\1'/gm)) {
    const body = source.slice(match.index, source.indexOf('\n});', match.index));
    if (match[1] !== level.target && !isSkeleton(body)) given.push(match[1]);
  }
  return given;
}

/**
 * Is this circuit the player's to finish? A stub can declare a circuit with its
 * ports in place and nothing inside, for the player to fill (the CPU's
 * `Control`). Its wiring is only the `//` placeholder, which no finished circuit
 * ever has.
 */
export function isSkeleton(circuitSource: string): boolean {
  return /=> \[\s*\/\/\s*\],/.test(circuitSource);
}

/**
 * A saved draft of `level`, or none when it's from before the level's stub
 * gained the test bench it opens on: that code has no bench to show and may
 * use parts the level no longer allows, so the stub is the better start.
 */
export function usableDraft(level: Level, draft: string | undefined): string | undefined {
  if (draft === undefined || level.show === undefined) return draft;
  return draft.includes(`circuit('${level.show}'`) ? draft : undefined;
}
