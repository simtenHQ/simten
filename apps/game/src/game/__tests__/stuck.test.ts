import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { STUCK_AFTER, stuckHint } from '../stuck';

const or = LEVELS.find((l) => l.id === 'or');
const nand = LEVELS.find((l) => l.id === 'nand');

describe('stuckHint', () => {
  it('waits for the second failed submit', () => {
    if (!or) throw new Error('no OR level');
    expect(stuckHint(or, 0)).toBeNull();
    expect(stuckHint(or, STUCK_AFTER - 1)).toBeNull();
    expect(stuckHint(or, STUCK_AFTER)).toBe(or.stuckHint);
    expect(stuckHint(or, STUCK_AFTER + 3)).toBe(or.stuckHint);
  });

  it('shows as soon as the player asks, with no failed submit', () => {
    if (!or) throw new Error('no OR level');
    expect(stuckHint(or, 0, true)).toBe(or.stuckHint);
  });

  it('is null on a level without one, however many fails', () => {
    if (!nand) throw new Error('no NAND level');
    expect(nand.stuckHint).toBeUndefined();
    expect(stuckHint(nand, 10)).toBeNull();
    expect(stuckHint(nand, 0, true)).toBeNull();
  });

  it('covers the levels where players stopped', () => {
    const hinted = LEVELS.filter((l) => l.stuckHint).map((l) => l.id);
    expect(hinted).toEqual([
      'or',
      'nor',
      'buses',
      'wider-gates',
      'four-way-multiplexer',
      'equality',
      'parity',
      'half-adder',
      'full-adder',
      '4-bit-adder',
      'negative-numbers',
      'subtractor',
      'sr-latch',
      'counter',
      'register',
      'register-file',
      'program-counter',
      'arithmetic-logic-unit',
      'load',
      'compute',
      'jump',
    ]);
  });

  // A hint that names a gate the level forbids sends the player into a
  // `forbidden` failure, which is worse than no hint.
  it.each(LEVELS.filter((l) => l.stuckHint))('$id names only what the level has', (level) => {
    const names = [...(level.stuckHint ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const known = new Set([...level.allowed, ...level.inputs, ...level.outputs]);
    expect(names.filter((n) => !known.has(n as string))).toEqual([]);
  });
});
