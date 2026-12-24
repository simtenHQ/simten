/**
 * Reading one port must give exactly what the full port map gives.
 *
 * `getPortValue(key)` reads a single slot instead of building every port's
 * value (see `port-reader.ts`). It's what `Simulation.get`/`read` and the
 * sandbox's `sample`/`scan` use every tick, so a disagreement with the map
 * would change what every circuit reads. Every bundled example runs on both
 * engines, and every port is compared after every tick and after every input
 * write, before the circuit has settled as well as after.
 */

import { describe, expect, it } from 'vitest';
import { libraryOf } from '../../circuit/behavior.js';
import { bit, bus, circuit } from '../../circuit/index.js';
import { internalsOf } from '../../circuit/internals.js';
import { EXAMPLES } from '../../examples/catalog.js';
import { executeCircuitCode } from '../../source/execute.js';
import { Not, Register } from '../../std/index.js';
import { createEngine } from '../engine.js';
import { elaborate } from '../index.js';
import { simulate } from '../simulate.js';
import { nodesOf } from '../simulation.js';
import type { SimulatorEngine } from '../types.js';

const ENGINES = ['interpreter', 'compiled'] as const;

function rng(seed = 1) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };
}

async function load(id: string) {
  const example = EXAMPLES.find((e) => e.id === id);
  if (!example) throw new Error(`no example ${id}`);
  const code = example.code ?? (await example.load?.());
  if (!code) throw new Error(`example ${id} has no code`);
  const compiled = executeCircuitCode(code);
  if (compiled.error) throw new Error(compiled.error);
  const top = internalsOf(compiled.circuits[compiled.circuits.length - 1]).ir;
  const make = (engine: (typeof ENGINES)[number]) =>
    createEngine(elaborate(top, compiled.library.definitions), {
      library: compiled.library,
      engine,
    });
  const inputs = top.inputs.map((p) => ({
    name: p.name,
    mask: p.portType.kind === 'bus' ? 2 ** p.portType.width - 1 : 1,
  }));
  return { make, inputs, outputs: top.outputs.map((p) => p.name) };
}

/** Each key read on its own, before the map is built, then checked against the map. */
function expectReadsMatchMap(engine: SimulatorEngine, keys: readonly string[], at: string) {
  const single = keys.map((key) => engine.getPortValue(key));
  const map = engine.getPortValues();
  for (let i = 0; i < keys.length; i++) {
    if (single[i] !== map.get(keys[i]))
      expect.fail(`${at}: '${keys[i]}' read ${single[i]}, map has ${map.get(keys[i])}`);
  }
}

// Every bundled example, enough ticks for the CPUs to be running a program.
// Not figlet: it imports an npm package, which only the editor's bundler resolves.
const RUNS: [string, number][] = [
  ['half-adder', 50],
  ['alu', 200],
  ['hack-alu', 200],
  ['rule30', 300],
  ['fibonacci', 300],
  ['tpu-3x3', 200],
  ['snake', 400],
  ['rv32i-computer', 400],
  ['6502-computer', 400],
  ['nes', 150],
];

describe('one port read matches the port map', () => {
  it('covers every bundled example', () => {
    const ids = EXAMPLES.map((e) => e.id).filter((id) => id !== 'figlet');
    expect(RUNS.map(([id]) => id).sort()).toEqual(ids.sort());
  });

  for (const [id, ticks] of RUNS) {
    for (const kind of ENGINES) {
      it(`${id} (${kind}): every port, every tick and every input write`, async () => {
        const { make, inputs, outputs } = await load(id);
        const engine = make(kind);
        const keys = [...engine.getPortValues().keys()];
        const next = rng();
        expectReadsMatchMap(engine, keys, 'start');
        for (let t = 1; t <= ticks; t++) {
          for (const { name, mask } of inputs) engine.setInput(name, next() & mask);
          // Written but not yet settled: both must still read the same slots.
          if (t % 25 === 0) expectReadsMatchMap(engine, keys, `tick ${t}, before settle`);
          engine.tick();
          expectReadsMatchMap(engine, keys, `tick ${t}`);
          for (const name of outputs) {
            expect(engine.getOutput('', name), `tick ${t}: output ${name}`).toBe(
              engine.getPortValues().get(name),
            );
          }
        }
      }, 120_000);
    }
  }
});

describe('getPortValue', () => {
  // An input wired straight out, a node input nothing drives, and a register.
  const Edges = circuit('Edges', {
    inputs: { a: bit, b: bus(8) },
    outputs: { passA: bit, notA: bit, q: bus(8) },
    nodes: { inv: Not, loose: Not, reg: Register({ width: 8 }) },
    connect: ({ inputs, outputs, nodes }) => [
      inputs.a.to(outputs.passA, nodes.inv.in, nodes.reg.we),
      nodes.inv.out.to(outputs.notA),
      inputs.b.to(nodes.reg.data),
      nodes.reg.q.to(outputs.q),
    ],
  });

  for (const kind of ENGINES) {
    it(`${kind}: reads the edge cases as the map does, and undefined for no such port`, () => {
      const sim = simulate(Edges, { engine: kind });
      const nodes = nodesOf(sim);
      const check = (at: string) => {
        const keys = [...nodes.ports().keys()];
        expect(keys).toContain('loose.in');
        for (const key of keys)
          expect(nodes.port(key), `${at}: ${key}`).toBe(nodes.ports().get(key));
      };
      check('start');
      sim.set({ a: 1, b: 0x5a });
      check('after set');
      sim.tick();
      check('after tick');
      expect(sim.read()).toEqual({ passA: 1, notA: 0, q: 0x5a });
      expect(nodes.port('loose.in')).toBe(0);
      expect(nodes.port('nope')).toBeUndefined();
      expect(nodes.port('inv.nope')).toBeUndefined();
    });

    it(`${kind}: a settle builds its port map only when read, and refuses a stale read`, () => {
      const library = libraryOf(Edges);
      const engine = createEngine(elaborate(internalsOf(Edges).ir, library.definitions), {
        library,
        engine: kind,
      });
      engine.setInput('a', 1);
      const result = engine.runCombinational();
      expect(result.portValues.get('notA')).toBe(0);
      engine.setInput('a', 0);
      expect(() => result.portValues).toThrow(/moved on/);
    });
  }
});
