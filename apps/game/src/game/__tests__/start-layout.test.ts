// @vitest-environment jsdom

/**
 * A level's starting layout places the nodes its starting code has, and
 * gives way to the player's own layout, even an empty one from Tidy.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { clearLayout, startingLayout, writeLayout } from '../storage';

const started = LEVELS.filter((l) => l.start);

describe('start', () => {
  it('is set on Half Adder', () => {
    expect(started.map((l) => l.id)).toContain('half-adder');
  });

  it.each(started)('$id names only nodes in its starting code', (level) => {
    const names = Object.keys(level.start ?? {});
    const missing = names.filter((name) => !new RegExp(`^\\s+${name}:\\s`, 'm').test(level.stub));
    expect(missing).toEqual([]);
  });
});

describe('startingLayout', () => {
  afterEach(() => window.localStorage.clear());

  const start = { a: { x: 20, y: 20 } };

  it("uses the level's start before the player has a layout", () => {
    expect(startingLayout('half-adder', start)).toEqual(start);
  });

  it("uses the player's placements once they have some", () => {
    writeLayout('half-adder', { a: { x: 5, y: 6 } });
    expect(startingLayout('half-adder', start)).toEqual({ a: { x: 5, y: 6 } });
  });

  it('keeps an empty layout from Tidy, so the layout engine decides from then on', () => {
    writeLayout('half-adder', {});
    expect(startingLayout('half-adder', start)).toEqual({});
  });

  it('comes back after Reset forgets the layout', () => {
    writeLayout('half-adder', {});
    clearLayout('half-adder');
    expect(startingLayout('half-adder', start)).toEqual(start);
  });

  it('is empty for a level without a start', () => {
    expect(startingLayout('nand', undefined)).toEqual({});
  });
});
