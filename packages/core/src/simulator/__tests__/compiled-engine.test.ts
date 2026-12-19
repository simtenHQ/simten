/**
 * The compiled engine against the interpreter (decision 0011).
 *
 * Every bundled example runs on both engines with the same inputs, and every
 * port value and every piece of state must match after every tick. Snapshot,
 * restore, setNode and reset are checked the same way. Each standard part's
 * translated eval is also checked against its own JavaScript eval on random
 * inputs, so a translation bug shows up at the part, not three layers up.
 */

import { describe, expect, it } from 'vitest';
import { internalsOf } from '../../circuit/internals.js';
import { EXAMPLES } from '../../examples/catalog.js';
import type { CircuitIR, MemoryType, PortType } from '../../ir/circuit-ir.js';
import { executeCircuitCode } from '../../source/execute.js';
import { getStdLibrary } from '../../std/library.js';
import type { CompiledSimulatorEngine } from '../compiled/compiled-engine.js';
import { translate, Untranslatable } from '../compiled/translate.js';
import { buildModule } from '../compiled/wasm.js';
import { createEngine } from '../engine.js';
import { elaborate } from '../index.js';
import type { PrimitiveState, SimulatorEngine } from '../types.js';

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
  const make = (engine: 'interpreter' | 'compiled') =>
    createEngine(elaborate(top, compiled.library.definitions), {
      library: compiled.library,
      engine,
    });
  const inputs = top.inputs.map((p) => ({
    name: p.name,
    mask: p.portType.kind === 'bus' ? 2 ** p.portType.width - 1 : 1,
  }));
  return { make, inputs };
}

/** State with absent memory words and stored zeros treated alike. */
function normalize(state: PrimitiveState | Record<string, PrimitiveState>): unknown {
  if (state instanceof Map)
    return [...state].filter(([, v]) => v !== 0).sort((a, b) => a[0] - b[0]);
  if (state !== null && typeof state === 'object') {
    return Object.fromEntries(
      Object.entries(state).map(([k, v]) => [k, normalize(v as PrimitiveState)]),
    );
  }
  return state;
}

function expectSame(a: SimulatorEngine, b: SimulatorEngine, at: string) {
  const pa = a.getPortValues();
  const pb = b.getPortValues();
  for (const [key, value] of pa) {
    if (pb.get(key) !== value)
      expect.fail(`${at}: port ${key} interpreter ${value}, compiled ${pb.get(key)}`);
  }
  const sa = a.getState()?.currentState ?? new Map();
  const sb = b.getState()?.currentState ?? new Map();
  for (const [node, value] of sa) {
    expect(normalize(sb.get(node)), `${at}: state of ${node}`).toEqual(normalize(value));
  }
}

// Examples that run synchronously enough for CI, with ticks to compare.
const RUNS: [string, number][] = [
  ['half-adder', 50],
  ['alu', 300],
  ['hack-alu', 300],
  ['rule30', 500],
  ['fibonacci', 500],
  ['tpu-3x3', 300],
  ['snake', 1500],
  ['rv32i-computer', 1500],
  ['6502-computer', 1500],
  ['nes', 1500],
];

describe('compiled engine matches the interpreter', () => {
  for (const [id, ticks] of RUNS) {
    it(`${id}: every port and all state, every tick`, async () => {
      const { make, inputs } = await load(id);
      const interp = make('interpreter');
      const compiled = make('compiled');
      const ra = rng();
      const rb = rng();
      expectSame(interp, compiled, 'start');
      for (let t = 1; t <= ticks; t++) {
        for (const { name, mask } of inputs) {
          interp.setInput(name, ra() & mask);
          compiled.setInput(name, rb() & mask);
        }
        interp.tick();
        compiled.tick();
        expectSame(interp, compiled, `tick ${t}`);
      }
    }, 60_000);
  }

  it('snapshot and restore return to the same values and state', async () => {
    const { make } = await load('rv32i-computer');
    const interp = make('interpreter');
    const compiled = make('compiled');
    for (let t = 0; t < 200; t++) {
      interp.tick();
      compiled.tick();
    }
    const si = interp.snapshot();
    const sc = compiled.snapshot();
    for (let t = 0; t < 300; t++) {
      interp.tick();
      compiled.tick();
    }
    interp.restore(si);
    compiled.restore(sc);
    expectSame(interp, compiled, 'after restore');
    for (let t = 0; t < 300; t++) {
      interp.tick();
      compiled.tick();
      expectSame(interp, compiled, `after restore, tick ${t}`);
    }
    // A snapshot's own fields read as the interpreter's do.
    expect(normalize(sc.sequentialState.currentState.get('cpu.core.ID.regfile') ?? 0)).toEqual(
      normalize(si.sequentialState.currentState.get('cpu.core.ID.regfile') ?? 0),
    );
  });

  it('snapshots share the memory pages that did not change', async () => {
    const { make } = await load('rv32i-computer');
    const compiled = make('compiled') as CompiledSimulatorEngine;
    const a = compiled.snapshot() as unknown as { compiled: { pages: Uint8Array[] } };
    compiled.tick();
    const b = compiled.snapshot() as unknown as { compiled: { pages: Uint8Array[] } };
    const shared = a.compiled.pages.filter((p, i) => p === b.compiled.pages[i]).length;
    expect(shared).toBeGreaterThan(a.compiled.pages.length * 0.9);
  });

  it('reset returns both engines to cycle 0', async () => {
    const { make } = await load('snake');
    const interp = make('interpreter');
    const compiled = make('compiled');
    for (let t = 0; t < 400; t++) {
      interp.tick();
      compiled.tick();
    }
    interp.reset();
    compiled.reset();
    expectSame(interp, compiled, 'after reset');
    for (let t = 0; t < 200; t++) {
      interp.tick();
      compiled.tick();
    }
    expectSame(interp, compiled, 'after reset and 200 ticks');
  });

  it('setNode writes switches, registers and memory the same way', async () => {
    const { make } = await load('half-adder');
    const interp = make('interpreter');
    const compiled = make('compiled');
    for (const [path, value] of [
      ['sw_a', 1],
      ['sw_b', 1],
      ['sw_a', 0],
    ] as const) {
      interp.setNode(path, value);
      compiled.setNode(path, value);
      interp.runCombinational();
      compiled.runCombinational();
      expectSame(interp, compiled, `after setting ${path} to ${value}`);
    }
    const rv = await load('rv32i-computer');
    const ri = rv.make('interpreter');
    const rc = rv.make('compiled');
    const program = new Map([
      [0, 0x13],
      [1, 0x05],
      [2, 0x50],
      [3, 0x00],
    ]); // addi a0, zero, 5
    ri.setNode('program', program);
    rc.setNode('program', program);
    ri.reset();
    rc.reset();
    for (let t = 0; t < 50; t++) {
      ri.tick();
      rc.tick();
      expectSame(ri, rc, `program loaded, tick ${t}`);
    }
  });
});

describe('each translated part matches its own eval', () => {
  const lib = getStdLibrary();
  const widths = [1, 4, 8, 13, 16, 31, 32];
  for (const [name, behavior] of lib.behaviors) {
    const component = lib.definitions.resolveCircuit(name);
    if (!component || component.state.length > 0) continue; // stateful parts: covered by the examples
    if (String(behavior.evalFn) === '() => ({})') continue;
    const evalSrc = String(behavior.evalFn);
    const takesWidth = /\bwidth\b/.test(evalSrc);
    for (const width of takesWidth ? widths : [undefined]) {
      const args: Record<string, number> = width === undefined ? {} : { width };
      let t: ReturnType<typeof translate>;
      try {
        t = translate({
          fn: behavior.evalFn,
          role: 'eval',
          inputNames: behavior.inputNames,
          args,
          scalarState: [],
          memoryState: [],
          outputNames: behavior.outputNames,
        });
      } catch (e) {
        if (e instanceof Untranslatable) continue;
        throw e;
      }
      it(`${name}${width === undefined ? '' : ` width ${width}`}`, () => {
        const mem = new WebAssembly.Memory({ initial: 1 });
        const bytes = buildModule([], [{ ...t.func, exportName: 'f' }], 1);
        const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { mem } });
        const f = instance.exports.f as (...xs: number[]) => number | number[];
        const random = rng(7);
        for (let n = 0; n < 2000; n++) {
          const inputs: Record<string, number> = {};
          // Ports hold unsigned 32-bit values; bias toward small and edge values.
          for (const input of behavior.inputNames) {
            const r = random();
            inputs[input] =
              n % 4 === 0
                ? r >>> 0
                : n % 4 === 1
                  ? r & 1
                  : n % 4 === 2
                    ? r & 0xff
                    : [0, 1, 0xffffffff, 0x80000000][r & 3];
          }
          const expected = behavior.evalFn({ ...args, ...inputs });
          const raw = f(...t.params.map((p) => inputs[p.name] | 0));
          const got = Array.isArray(raw) ? raw : [raw];
          behavior.outputNames.forEach((out, k) => {
            const want = expected[out];
            if (want === undefined) return;
            expect(got[k] | 0, `${out} for ${JSON.stringify(inputs)}`).toBe((want as number) | 0);
          });
        }
      });
    }
  }
});

describe('each part in a circuit matches the interpreter', () => {
  // Built the way a circuit uses them: default arguments, inputs from ports,
  // and once more with the last input left off, which reads 0.
  const lib = getStdLibrary();
  const port = (p: { name: string; portType: PortType }, id: string) => ({
    ...p,
    id: `${id}_${p.name}`,
  });
  const wrap = (name: string, component: CircuitIR, dropLast: boolean): CircuitIR => {
    const inputs = dropLast ? component.inputs.slice(0, -1) : component.inputs;
    const wire = (
      from: string,
      fromPort: string,
      to: string,
      toPort: string,
      portType: PortType,
    ) => ({
      id: `${from}.${fromPort}>${to}.${toPort}`,
      source: { nodeId: from, portName: fromPort },
      target: { nodeId: to, portName: toPort },
      portType,
    });
    return {
      version: 1,
      name: `Wrap_${name}`,
      inputs: inputs.map((p) => ({ name: p.name, portType: p.portType })),
      outputs: component.outputs.map((p) => ({ name: p.name, portType: p.portType })),
      clocks: [],
      state: [],
      nodes: [
        {
          id: 'u',
          componentRef: name,
          arguments: {},
          inputs: inputs.map((p) => port(p, 'u')),
          outputs: component.outputs.map((p) => port(p, 'u')),
          clocks: [],
        },
      ],
      connections: [
        ...inputs.map((p) => wire('', p.name, 'u', p.name, p.portType)),
        ...component.outputs.map((p) => wire('u', p.name, '', p.name, p.portType)),
      ],
      implementation: { kind: 'composite' },
    } as CircuitIR;
  };
  for (const [name] of lib.behaviors) {
    const component = lib.definitions.resolveCircuit(name);
    if (!component || component.state.length > 0 || component.inputs.length === 0) continue;
    it(name, () => {
      for (const dropLast of [false, true]) {
        const flat = () => elaborate(wrap(name, component, dropLast), lib.definitions);
        const interp = createEngine(flat(), { library: lib, engine: 'interpreter' });
        const compiled = createEngine(flat(), { library: lib, engine: 'compiled' });
        const random = rng(3);
        const inputs = dropLast ? component.inputs.slice(0, -1) : component.inputs;
        for (let n = 0; n < 200; n++) {
          for (const p of inputs) {
            const mask = p.portType.kind === 'bus' ? 2 ** p.portType.width - 1 : 1;
            const v = random() & mask;
            interp.setInput(p.name, v);
            compiled.setInput(p.name, v);
          }
          interp.runCombinational();
          compiled.runCombinational();
          expectSame(interp, compiled, `${dropLast ? 'last input off, ' : ''}step ${n}`);
        }
      }
    });
  }
});

describe('memory layout', () => {
  it('stores memories at their width', async () => {
    const { make } = await load('rv32i-computer');
    const engine = make('compiled') as CompiledSimulatorEngine;
    expect(engine.report.fallback.map((f) => f.type)).toEqual(['UART_TX']);
  });

  it('memory state types are what the examples declare', () => {
    // Guards the narrow layout's assumption that dataWidth is set on every memory.
    for (const [name] of getStdLibrary().behaviors) {
      const c = getStdLibrary().definitions.resolveCircuit(name);
      for (const b of c?.state ?? []) {
        if (b.stateType.kind === 'memory')
          expect((b.stateType as MemoryType).dataWidth).toBeGreaterThan(0);
      }
    }
  });
});
