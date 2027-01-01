/** Reference solution for `rom`. Proven by `__tests__/levels.test.ts`. */

import { bit, circuit } from '@simten/core';
import { And, Led, Nor, Or, Switch } from '@simten/core/std';

const Decoder2 = circuit('Decoder2', {
  inputs: { a1: bit, a0: bit },
  outputs: { y0: bit, y1: bit, y2: bit, y3: bit },
  nodes: { g0: Nor, g1: Nor, g2: Nor, g3: And },
  connect: ({ inputs, outputs, nodes: { g0, g1, g2, g3 } }) => [
    inputs.a1.to(g0.a, g1.a, g3.a),
    inputs.a0.to(g0.b, g2.a, g3.b),
    g0.out.to(g1.b, g2.b, outputs.y0),
    g1.out.to(outputs.y1),
    g2.out.to(outputs.y2),
    g3.out.to(outputs.y3),
  ],
});

// 2, 3, 5 and 8 are 0010, 0011, 0101 and 1000. d1 is on at addresses 0 and
// 1, d0 at 1 and 2; d2 and d3 are each on at one address, so they are that
// line on its own.
export const Rom4 = circuit('Rom4', {
  nodes: {
    a1: Switch,
    a0: Switch,
    lines: Decoder2,
    bit1: Or,
    bit0: Or,
    d3: Led,
    d2: Led,
    d1: Led,
    d0: Led,
  },
  connect: ({ nodes: { a1, a0, lines, bit1, bit0, d3, d2, d1, d0 } }) => [
    a1.out.to(lines.a1),
    a0.out.to(lines.a0),
    lines.y0.to(bit1.a),
    lines.y1.to(bit1.b, bit0.a),
    lines.y2.to(bit0.b, d2.in),
    lines.y3.to(d3.in),
    bit1.out.to(d1.in),
    bit0.out.to(d0.in),
  ],
});
