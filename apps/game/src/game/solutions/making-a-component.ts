/** Reference solution for `making-a-component`. Proven by `__tests__/levels.test.ts`. */

import { bit, circuit } from '@simten/core';
import { And, Not } from '@simten/core/std';

export const LightsReminder = circuit('LightsReminder', {
  inputs: { lights: bit, door: bit, ignition: bit },
  outputs: { chime: bit },
  nodes: { not1: Not, and1: And, and2: And },
  connect: ({
    inputs: { lights, door, ignition },
    outputs: { chime },
    nodes: { not1, and1, and2 },
  }) => [
    ignition.to(not1.in),
    lights.to(and1.a),
    door.to(and1.b),
    and1.out.to(and2.a),
    not1.out.to(and2.b),
    and2.out.to(chime),
  ],
});
