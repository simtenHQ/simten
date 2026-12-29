/**
 * The compiled engine compiles a part's `value` in as a constant unless the
 * part is a control (Switch, Input). Changing one anyway, a Constant from the
 * canvas or a history step past such a change, compiles the module again.
 * These check that the circuit then behaves as the interpreter does, and that
 * nothing else (registers, memory, the cycle count) is lost in the rebuild.
 */

import { describe, expect, it } from 'vitest';
import { bus, circuit } from '../../circuit/index.js';
import { Adder, Constant, Input, Register } from '../../std/index.js';
import { simulate } from '../simulate.js';
import { nodesOf } from '../simulation.js';

/** total += step each tick, where step is a Constant plus an Input. */
const Accumulator = circuit('BakedAccumulator', {
  outputs: { total: bus(16), step: bus(16) },
  nodes: {
    k: Constant({ value: 3, width: 16 }),
    extra: Input({ width: 16 }),
    stepSum: Adder({ width: 16 }),
    add: Adder({ width: 16 }),
    acc: Register({ width: 16 }),
    on: Constant({ value: 1 }),
  },
  connect: ({ outputs, nodes: n }) => [
    n.k.out.to(n.stepSum.a),
    n.extra.out.to(n.stepSum.b),
    n.stepSum.sum.to(n.add.a, outputs.step),
    n.acc.q.to(n.add.b),
    n.add.sum.to(n.acc.data),
    n.on.out.to(n.acc.we),
    n.acc.q.to(outputs.total),
  ],
});

const both = (history = 0) =>
  (['interpreter', 'compiled'] as const).map((engine) =>
    simulate(Accumulator, { engine, history }),
  );

describe('compiled-in values', () => {
  it('a changed Constant takes effect, and the running total carries on', () => {
    for (const sim of both()) {
      sim.tick(4);
      expect(sim.get('total')).toBe(12);
      nodesOf(sim).set('k', 10);
      expect(sim.get('step')).toBe(10);
      sim.tick(2);
      expect(sim.get('total')).toBe(32);
      expect(sim.cycle).toBe(6);
    }
  });

  it('an Input is still read as it runs, alongside a Constant', () => {
    for (const sim of both()) {
      nodesOf(sim).set('extra', 2);
      sim.tick(3);
      expect(sim.get('total')).toBe(15);
      nodesOf(sim).set('k', 0);
      nodesOf(sim).set('extra', 1);
      sim.tick(1);
      expect(sim.get('total')).toBe(16);
    }
  });

  it('stepping back past a change to a Constant puts the old value back', () => {
    const [interp, compiled] = both(16);
    for (const sim of [interp, compiled]) {
      sim.tick(2);
      nodesOf(sim).set('k', 100);
      sim.tick(1);
      expect(sim.get('total')).toBe(106);
      sim.stepBack();
      expect(sim.get('step')).toBe(interp.get('step'));
      sim.tick(1);
    }
    expect(compiled.get('total')).toBe(interp.get('total'));
    expect(compiled.get('step')).toBe(interp.get('step'));
  });
});
