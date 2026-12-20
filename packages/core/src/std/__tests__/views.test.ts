/**
 * A part's `view` crosses to the sandbox as source text and may be rebuilt
 * there with `new Function`, as an eval is, so it can't read anything from the
 * file it was written in. Each std view, rebuilt, must show what it shows now.
 */

import { describe, expect, it } from 'vitest';
import type { StateView } from '../../circuit/behavior.js';
import { getStdLibrary } from '../library.js';

const SAMPLES: Record<string, [state: unknown, args: Record<string, unknown>][]> = {
  Console: [
    [
      {
        text: new Map([
          [4095, 72],
          [0, 105],
        ]),
        head: 1,
        length: 2,
      },
      {},
    ],
  ],
  UART_TX: [
    [
      {
        text: new Map([
          [0, 79],
          [1, 75],
        ]),
        head: 2,
        length: 2,
      },
      {},
    ],
  ],
  PaletteDisplay: [
    [
      new Map([
        [0, 5],
        [3, 63],
        [11, 9],
      ]),
      { width: 4, height: 3 },
    ],
    [new Map([[61439, 1]]), {}],
  ],
};

describe('std views, rebuilt from their source', () => {
  const lib = getStdLibrary();
  const withViews = [...lib.behaviors].filter(([, b]) => b.view);
  it('covers every std part with a view', () => {
    expect(withViews.map(([name]) => name).sort()).toEqual(Object.keys(SAMPLES).sort());
  });
  for (const [name, behavior] of withViews) {
    it(name, () => {
      const view = behavior.view as StateView;
      const rebuilt = new Function(`return (${String(view)})`)() as StateView;
      for (const [state, args] of SAMPLES[name] ?? []) {
        expect(rebuilt(state, args)).toEqual(view(state, args));
      }
    });
  }
});
