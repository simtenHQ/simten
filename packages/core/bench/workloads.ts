import { internalsOf } from '../src/circuit/internals.js';
import { EXAMPLES } from '../src/examples/catalog.js';
import { createEngine, elaborate } from '../src/simulator/index.js';
import type { SimulatorEngine } from '../src/simulator/types.js';
import { executeCircuitCode } from '../src/source/execute.js';

export interface Workload {
  id: string;
  /** The bundled example to run; defaults to `id`. */
  example?: string;
  /** Ticks per timed run, and the point the fingerprint is taken at. */
  ticks: number;
  /** Drive every top-level input with fresh pseudo-random values before each tick. */
  randomInputs: boolean;
  /**
   * Ports to read after every tick, keyed as `getPortValues()` keys them: what
   * a testbench, an audio sample loop or a PC trace does. Reads don't change
   * state, so the fingerprint must match the same example's without them.
   */
  readPorts?: string[];
}

// The bundled examples are what people run in the editor, and the browser
// bench uses the same ones.
export const WORKLOADS: Workload[] = [
  { id: 'rule30', ticks: 60_000, randomInputs: false },
  { id: 'hack-alu', ticks: 90_000, randomInputs: true },
  { id: 'snake', ticks: 15_000, randomInputs: false },
  { id: 'rv32i-computer', ticks: 8_000, randomInputs: false },
  { id: '6502-computer', ticks: 15_000, randomInputs: false },
  // The same runs again, reading a few ports after every tick.
  {
    id: 'rule30+read',
    example: 'rule30',
    ticks: 60_000,
    randomInputs: false,
    readPorts: ['led0.in', 'led1.in', 'led2.in', 'led3.in'],
  },
  {
    id: 'hack-alu+read',
    example: 'hack-alu',
    ticks: 90_000,
    randomInputs: true,
    readPorts: ['out', 'zr', 'ng'],
  },
  {
    id: 'rv32i-computer+read',
    example: 'rv32i-computer',
    ticks: 8_000,
    randomInputs: false,
    readPorts: ['cpu.core.IF.pc.q'],
  },
];

export interface Loaded {
  engine: SimulatorEngine;
  /** Applies the next set of inputs (if any) and ticks once. */
  step(): void;
}

export function load(
  workload: Workload,
  engineKind: 'interpreter' | 'compiled' = 'interpreter',
): Loaded {
  const exampleId = workload.example ?? workload.id;
  const example = EXAMPLES.find((e) => e.id === exampleId);
  if (!example) throw new Error(`no example '${exampleId}'`);
  // Workloads run synchronously, so they use inline examples only.
  if (example.code === undefined) throw new Error(`example '${workload.id}' loads lazily`);
  const compiled = executeCircuitCode(example.code);
  if (compiled.error) throw new Error(`${workload.id}: ${compiled.error}`);
  // An example's top is the last circuit it builds, the one the editor runs.
  const top = internalsOf(compiled.circuits[compiled.circuits.length - 1]).ir;
  const engine = createEngine(elaborate(top, compiled.library.definitions), {
    library: compiled.library,
    engine: engineKind,
  });

  const ports = workload.readPorts ?? [];
  for (const key of ports) {
    if (!engine.getPortValues().has(key)) throw new Error(`${workload.id}: no port '${key}'`);
  }
  const read = () => {
    for (const key of ports) engine.getOutput('', key);
  };
  if (!workload.randomInputs) {
    return {
      engine,
      step: () => {
        engine.tick();
        read();
      },
    };
  }

  const inputs = top.inputs.map((p) => ({
    name: p.name,
    mask: p.portType.kind === 'bus' ? 2 ** p.portType.width - 1 : 1,
  }));
  let seed = 1;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  return {
    engine,
    step: () => {
      for (const { name, mask } of inputs) engine.setInput(name, next() & mask);
      engine.tick();
      read();
    },
  };
}
