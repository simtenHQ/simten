/** Reference solution for `making-a-component`. Proven by `__tests__/levels.test.ts`. */

import { bit, circuit } from '@simten/core';
import { Not, Xor } from '@simten/core/std';

export const MyXnor = circuit('MyXnor', {
  inputs: { a: bit, b: bit },
  outputs: { result: bit },
  nodes: { xor1: Xor, not1: Not },
  connect: ({ inputs: { a, b }, outputs: { result }, nodes: { xor1, not1 } }) => [
    xor1.out.to(not1.in),
    a.to(xor1.a),
    b.to(xor1.b),
    not1.out.to(result),
  ],
});
