/** Reference solution for `counter`. Proven by `__tests__/levels.test.ts`. */

import { circuit } from '@simten/core';
import { DFlipFlop, Led, Xor } from '@simten/core/std';

export const Counter2 = circuit('Counter2', {
  // Synchronous, not ripple. Simten wires one clock to every flip-flop, so the
  // second cannot be clocked off the first; both tick together and the logic
  // decides which of them changes. bit0 flips every tick, and bit1 flips only
  // when bit0 is already set, which is the XOR of the two.
  nodes: {
    dff0: DFlipFlop(),
    dff1: DFlipFlop(),
    x1: Xor,
    bit0: Led,
    bit1: Led,
  },
  connect: ({ nodes: { dff0, dff1, x1, bit0, bit1 } }) => [
    // bit0: hold the opposite of what you hold, so it alternates.
    dff0.q_bar.to(dff0.d),
    dff0.q.to(bit0.in, x1.a),

    // bit1: XOR(bit0, bit1).
    dff1.q.to(bit1.in, x1.b),
    x1.out.to(dff1.d),
  ],
});
