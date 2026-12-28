/** Reference solution for `making-a-component`. Proven by `__tests__/levels.test.ts`. */

import { bit, circuit } from '@simten/core';
import { And, Not, Or } from '@simten/core/std';

export const MyMux = circuit('MyMux', {
  inputs: { a: bit, b: bit, sel: bit },
  outputs: { out: bit },
  nodes: { not1: Not, and1: And, and2: And, or1: Or },
  connect: ({ inputs: { a, b, sel }, outputs: { out }, nodes: { not1, and1, and2, or1 } }) => [
    not1.out.to(and1.b),
    and1.out.to(or1.a),
    and2.out.to(or1.b),
    a.to(and1.a),
    b.to(and2.a),
    sel.to(not1.in, and2.b),
    or1.out.to(out),
  ],
});
