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
import { type BehaviorFn, type Library, libraryOf } from '../../circuit/behavior.js';
import type { Circuit } from '../../circuit/builder-types.js';
import { bus, circuit, mem } from '../../circuit/index.js';
import { internalsOf } from '../../circuit/internals.js';
import { EXAMPLES } from '../../examples/catalog.js';
import {
  Dlatch,
  Mem,
  Pmux,
  RtlAdd,
  RtlAnd,
  RtlConcat2,
  RtlGe,
  RtlGt,
  RtlLe,
  RtlLogicAnd,
  RtlLogicNot,
  RtlLogicOr,
  RtlLt,
  RtlNe,
  RtlNot,
  RtlOr,
  RtlReduceAnd,
  RtlReduceBool,
  RtlReduceOr,
  RtlReduceXor,
  RtlShl,
  RtlShr,
  RtlSlice,
  RtlSshr,
  RtlSub,
  RtlXor,
} from '../../import/primitives.js';
import type { CircuitIR, MemoryType, PortType } from '../../ir/circuit-ir.js';
import { executeCircuitCode } from '../../source/execute.js';
import { Combiner, Constant, DualPortRAM, Splitter } from '../../std/index.js';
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
  const cases: { name: string; args: Record<string, unknown>; library: Library }[] = [
    ...[...lib.behaviors.keys()].map((name) => ({ name, args: {}, library: lib })),
    ...[
      Splitter({ width: 1 }),
      Splitter({ width: 4 }),
      Splitter({ width: 32 }),
      Combiner({ width: 4 }),
      Combiner({ width: 32 }),
      Pmux({ width: 8, sWidth: 3 }),
      Pmux({ width: 32, sWidth: 10 }),
      Dlatch({ width: 8, enPolarity: 1 }),
      Dlatch({ width: 4, enPolarity: 0 }),
      Mem({ rdPorts: 2, wrPorts: 1, abits: 4, width: 8, size: 16 }),
      Mem({ rdPorts: 1, wrPorts: 2, abits: 5, width: 32, size: 32 }),
      RtlSlice({ inWidth: 16, offset: 3, width: 5 }),
      RtlAdd({ aWidth: 8, bWidth: 4, yWidth: 9 }),
      RtlSub({ aWidth: 8, bWidth: 8, yWidth: 8 }),
      RtlAnd({ yWidth: 6 }),
      RtlOr({ yWidth: 32, aWidth: 32, bWidth: 32 }),
      RtlXor(),
      RtlNot({ aWidth: 8, yWidth: 8 }),
      RtlReduceOr(),
      RtlReduceBool(),
      RtlReduceAnd({ aWidth: 5 }),
      RtlReduceXor({ aWidth: 32 }),
      RtlLogicAnd(),
      RtlLogicOr(),
      RtlLogicNot(),
      RtlLt({ aWidth: 8, bWidth: 8, aSigned: 1, bSigned: 1 }),
      RtlLe({ aWidth: 32, bWidth: 32 }),
      RtlGt({ aWidth: 6, bWidth: 4, aSigned: 1, bSigned: 0 }),
      RtlGe(),
      RtlNe({ aWidth: 16, bWidth: 16, aSigned: 1, bSigned: 1 }),
      RtlShl({ aWidth: 8, bWidth: 6, yWidth: 16 }),
      RtlShr({ aWidth: 32, bWidth: 6, yWidth: 32 }),
      RtlSshr({ aWidth: 8, bWidth: 4, yWidth: 8 }),
      RtlConcat2({ hiWidth: 3, loWidth: 5 }),
    ].map((part) => {
      const { ir, args } = internalsOf(part);
      return { name: ir.name, args: args ?? {}, library: libraryOf(part) };
    }),
  ];
  for (const { name, args, library } of cases) {
    const component = library.definitions.resolveCircuit(name);
    if (!component || (component.state.length === 0 && component.inputs.length === 0)) continue;
    const stateful = component.state.length > 0;
    it(`${name} ${JSON.stringify(args)}`, () => {
      for (const dropLast of [false, true]) {
        const ir = wrap(name, component, dropLast);
        ir.nodes[0].arguments = args as CircuitIR['nodes'][number]['arguments'];
        const flat = () => elaborate(ir, library.definitions);
        const interp = createEngine(flat(), { library, engine: 'interpreter' });
        const compiled = createEngine(flat(), {
          library,
          engine: 'compiled',
        }) as CompiledSimulatorEngine;
        const random = rng(3);
        const inputs = dropLast ? component.inputs.slice(0, -1) : component.inputs;
        for (let n = 0; n < 200; n++) {
          for (const p of inputs) {
            const mask = p.portType.kind === 'bus' ? 2 ** p.portType.width - 1 : 1;
            const v = random() & mask;
            interp.setInput(p.name, v);
            compiled.setInput(p.name, v);
          }
          if (stateful) {
            interp.tick();
            compiled.tick();
          } else {
            interp.runCombinational();
            compiled.runCombinational();
          }
          expectSame(interp, compiled, `${dropLast ? 'last input off, ' : ''}step ${n}`);
        }
      }
    });
  }
});

describe('memory layout', () => {
  it('stores memories at their width', async () => {
    const { make } = await load('rv32i-computer');
    const engine = make('compiled') as unknown as {
      plans: { type: string; memories: { name: string; bytes: number }[] }[];
    };
    const widths = Object.fromEntries(
      engine.plans.flatMap((p) => p.memories.map((m) => [`${p.type}.${m.name}`, m.bytes])),
    );
    // Bytes and 32-bit registers at their width; nothing falls back to 8 bytes a word.
    expect(Object.values(widths).every((b) => b <= 4)).toBe(true);
    expect(widths['RV32I_RegisterFile.memory']).toBe(4);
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

describe('JavaScript semantics the translator has to keep', () => {
  /** One circuit on both engines. */
  const both = (top: Circuit) => {
    const library = libraryOf(top);
    const make = (engine: 'interpreter' | 'compiled') =>
      createEngine(elaborate(internalsOf(top).ir, library.definitions), { library, engine });
    return { interp: make('interpreter'), compiled: make('compiled') };
  };
  /** A part `P` with one 32-bit input and one 32-bit output, wrapped as the top. */
  const wrapped = (part: Circuit<{ a: ReturnType<typeof bus> }, { out: ReturnType<typeof bus> }>) =>
    circuit('Top', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      nodes: { p: part },
      connect: ({ inputs, outputs, nodes: { p } }) => [inputs.a.to(p.a), p.out.to(outputs.out)],
    });

  it('a bitwise result on 32-bit values can be negative, and memory keeps it', () => {
    const Store = circuit('Store32', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      state: { memory: mem(4, 32) },
      eval: ({ memory }) => ({ out: memory[0] }),
      onTick: ({ a, memory }) => {
        memory[0] = a | 0;
        return { memory };
      },
    });
    const { interp, compiled } = both(wrapped(Store));
    for (const v of [5, 0xfffffffb, 0x80000000]) {
      interp.setInput('a', v);
      compiled.setInput('a', v);
      interp.tick();
      compiled.tick();
      expectSame(interp, compiled, `stored ${v}`);
    }
  });

  it('Math.random() is not folded into one number', () => {
    expect(() =>
      translate({
        fn: () => ({ out: Math.random() < 0.5 ? 1 : 0 }),
        role: 'eval',
        inputNames: [],
        args: {},
        scalarState: [],
        memoryState: [],
        outputNames: ['out'],
      }),
    ).toThrow(Untranslatable);
  });

  it('?? and typeof see an unset argument as undefined', () => {
    const Defaults = circuit('Defaults', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      eval: ({ a, value }: { a: number; value?: number }) => ({
        out: (value ?? 7) + (typeof value === 'undefined' ? 100 : 0) + (a & 0),
      }),
    });
    const { interp, compiled } = both(wrapped(Defaults));
    interp.runCombinational();
    compiled.runCombinational();
    expect(compiled.getPortValues().get('out')).toBe(107);
    expectSame(interp, compiled, 'unset');
  });

  it('refuses === on a let that holds both booleans and numbers', () => {
    const Mixed = circuit('Mixed', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      eval: ({ a }) => {
        let hit: boolean | number = false;
        if (a & 1) hit = true;
        if (a & 2) hit = 0;
        return { out: hit === true ? 1 : 0 };
      },
    });
    // JavaScript tells true from 1 here, and an f64 can't: refused, not guessed.
    expect(() => both(wrapped(Mixed))).toThrow(/=== on a value that may be a boolean/);
  });

  it('refuses === on a let that starts as a boolean and later holds a number', () => {
    // Found by the fuzzer: 0 === false is false, though the let became an f64.
    const Late = circuit('Late', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      eval: ({ a }) => {
        let v: boolean | number = a === 5;
        const before = a === (v as boolean | number) ? 1 : 0;
        if (a & 2) v = 0;
        return { out: before };
      },
    });
    // JavaScript tells true from 1 here, and an f64 can't: refused, not guessed.
    expect(() => both(wrapped(Late))).toThrow(/=== on a value that may be a boolean/);
  });

  it("a write past a memory's last word is dropped, on both engines", () => {
    // As Verilog drops a write outside an array: a 16-word memory addressed by 8 bits.
    const Small = circuit('Small', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      state: { memory: mem(16, 8) },
      eval: ({ a, memory }) => ({ out: memory[a & 0xff] }),
      onTick: ({ a, memory }) => {
        memory[a & 0xff] = 7;
        return { memory };
      },
    });
    const { interp, compiled } = both(wrapped(Small));
    for (const v of [3, 20, 255, 15]) {
      interp.setInput('a', v);
      compiled.setInput('a', v);
      interp.tick();
      compiled.tick();
      expectSame(interp, compiled, `wrote at ${v}`);
    }
    expect(normalize(interp.getState()?.currentState.get('p') ?? 0)).toEqual([
      [3, 7],
      [15, 7],
    ]);
  });

  it("sizes a memory from its own options, not its component's defaults", () => {
    // The NES cartridge's PRG RAM: DualPortRAM's default is 256 words.
    const Big = circuit('Big', {
      inputs: { addr: bus(13), data: bus(8) },
      outputs: { out: bus(8) },
      // Another DualPortRAM at its default size, so the name has two sizes in this circuit.
      nodes: {
        small: DualPortRAM(),
        ram: DualPortRAM({ addressWidth: 13, dataWidth: 8 }),
        one: Constant({ value: 1 }),
      },
      connect: ({ inputs, outputs, nodes: { ram, one } }) => [
        inputs.addr.to(ram.addrA, ram.addrB),
        inputs.data.to(ram.dataA),
        one.out.to(ram.weA),
        ram.outB.to(outputs.out),
      ],
    });
    const { interp, compiled } = both(Big);
    for (const [addr, data] of [
      [0x1fff, 0xff],
      [0x100, 0],
      [5, 5],
    ]) {
      for (const e of [interp, compiled]) {
        e.setInput('addr', addr);
        e.setInput('data', data);
        e.tick();
      }
      expectSame(interp, compiled, `wrote ${data} at ${addr}`);
    }
    expect(compiled.getPortValues().get('out')).toBe(5);
    expect(normalize(compiled.getState()?.currentState.get('ram') ?? 0)).toEqual([
      [5, 5],
      [0x1fff, 0xff],
    ]);
  });

  it('stops a loop that never ends with an error, not a hung tab', () => {
    const Forever = circuit('Forever', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      eval: ({ a }) => {
        let n = 0;
        while (a >= 0) n = n + 1;
        return { out: n };
      },
    });
    const library = libraryOf(wrapped(Forever));
    const compiled = () =>
      createEngine(elaborate(internalsOf(wrapped(Forever)).ir, library.definitions), {
        library,
        engine: 'compiled',
      });
    expect(compiled).toThrow(/turned more than 10,000,000 times in one call; it looks endless/);
  });

  it('a memory write takes its index before its value', () => {
    const Order = circuit('Order', {
      inputs: { a: bus(32) },
      outputs: { out: bus(32) },
      state: { memory: mem(4, 8) },
      eval: ({ memory }) => ({ out: memory[1] }),
      onTick: ({ memory }) => {
        let i = 0;
        memory[++i] = i;
        return { memory };
      },
    });
    const { interp, compiled } = both(wrapped(Order));
    interp.tick();
    compiled.tick();
    expect(compiled.getPortValues().get('out')).toBe(1);
    expectSame(interp, compiled, 'after one tick');
  });

  it('a part with no behavior is the same error on both', () => {
    const top = wrapped(
      circuit('Known', {
        inputs: { a: bus(32) },
        outputs: { out: bus(32) },
        eval: ({ a }) => ({ out: a }),
      }),
    );
    // The definitions know the part; the behavior table doesn't.
    const library = {
      definitions: libraryOf(top).definitions,
      behaviors: getStdLibrary().behaviors,
    };
    const run = (engine: 'interpreter' | 'compiled') => () =>
      createEngine(elaborate(internalsOf(top).ir, library.definitions), { library, engine });
    expect(run('compiled')).toThrow(/'Known' has no behavior in this compile/);
    expect(run('interpreter')).toThrow(/'Known' has no behavior in this compile/);
  });

  it('setNode refuses what a memory or register cannot hold, rather than changing it', async () => {
    const { make } = await load('rv32i-computer');
    const compiled = make('compiled');
    expect(() => compiled.setNode('program', new Map([[0, -1]]))).toThrow(/doesn't fit/);
    expect(() => compiled.setNode('program', new Map([[0, 0x1ff]]))).toThrow(/8-bit words/);
  });

  it('compiles a loop of thousands of parts', () => {
    // 4,000 AND gates in a ring: one strongly connected group, settled in one loop.
    const n = 4000;
    const nodes = Array.from({ length: n }, (_, i) => ({
      id: `g${i}`,
      componentRef: 'And',
      arguments: {},
      inputs: [
        { id: `g${i}_a`, name: 'a', portType: { kind: 'bit' } },
        { id: `g${i}_b`, name: 'b', portType: { kind: 'bit' } },
      ],
      outputs: [{ id: `g${i}_out`, name: 'out', portType: { kind: 'bit' } }],
      clocks: [],
    }));
    const wire = (from: string, to: string, port: string) => ({
      id: `${from}>${to}.${port}`,
      source: { nodeId: from, portName: 'out' },
      target: { nodeId: to, portName: port },
      portType: { kind: 'bit' },
    });
    const ir = {
      version: 1,
      name: 'Ring',
      inputs: [],
      outputs: [],
      clocks: [],
      state: [],
      nodes,
      connections: nodes.flatMap((_, i) => [
        wire(`g${i}`, `g${(i + 1) % n}`, 'a'),
        wire(`g${i}`, `g${(i + 1) % n}`, 'b'),
      ]),
      implementation: { kind: 'composite' },
    } as unknown as CircuitIR;
    const lib = getStdLibrary();
    const engine = createEngine(elaborate(ir, lib.definitions), {
      library: lib,
      engine: 'compiled',
    });
    engine.tick();
    expect(engine.getPortValues().get('g0.out')).toBe(0);
  });
});

describe('translation errors', () => {
  const tryTranslate = (src: string) => {
    try {
      translate({
        fn: new Function(`return (${src})`)() as BehaviorFn,
        role: 'eval',
        inputNames: ['a'],
        args: {},
        scalarState: [],
        memoryState: [],
        outputNames: ['out'],
      });
    } catch (e) {
      if (e instanceof Untranslatable) return e;
      throw e;
    }
    return expect.fail('translated');
  };

  it('name the line and column of the innermost code that does not translate', () => {
    const e = tryTranslate(
      ['({ a }) => {', '  const x = a + 1;', '  return { out: x * Math.random() };', '}'].join(
        '\n',
      ),
    );
    expect(e.message).toBe('Math.random (line 3)');
    expect([e.line, e.column]).toEqual([3, 21]);
  });

  it('point at the statement when the statement itself is the problem', () => {
    const e = tryTranslate(
      ['({ a }) => {', '  while (a) {}', '  try {} catch {}', '  return { out: a };', '}'].join(
        '\n',
      ),
    );
    expect(e.line).toBe(3);
  });
});

describe('translator rules for loops, the whole parameter and built objects', () => {
  /** Translate `src` as an eval over inputs a and b, run it, and compare with JavaScript. */
  const agree = (src: string, args: Record<string, unknown> = {}) => {
    const fn = new Function(`return (${src})`)() as BehaviorFn;
    const t = translate({
      fn,
      role: 'eval',
      inputNames: ['a', 'b'],
      inputWidths: { a: 8, b: 8 },
      args,
      scalarState: [],
      memoryState: [],
      outputNames: ['out'],
    });
    const mem = new WebAssembly.Memory({ initial: 1 });
    const module = new WebAssembly.Module(buildModule([], [{ ...t.func, exportName: 'f' }], 1));
    const f = new WebAssembly.Instance(module, { env: { mem } }).exports.f as (
      ...xs: number[]
    ) => number;
    for (const [a, b] of [
      [0, 0],
      [1, 2],
      [255, 7],
      [170, 85],
    ]) {
      const want = (fn({ ...args, a, b }) as { out: number }).out | 0;
      expect(f(...t.params.map((p) => (p.name === 'a' ? a : b))) | 0, `a=${a} b=${b}`).toBe(want);
    }
    return t;
  };
  const refuses = (src: string, why: RegExp) => expect(() => agree(src)).toThrow(why);

  it('unrolls a counting loop, so names built from its counter fold', () => {
    agree(
      `(io) => { let s = 0; for (let i = 0; i < 8; i++) s += ((io.a >>> i) & 1) << (7 - i); return { out: s }; }`,
    );
  });

  it('keeps break and continue inside an unrolled loop', () => {
    agree(
      `({ a }) => { let s = 0; for (let i = 0; i < 8; i++) { if (i === 2) continue; if ((a >>> i) === 0) break; s += i; } return { out: s }; }`,
    );
  });

  it('leaves a loop with a bound known only at run time as a loop', () => {
    agree(
      `({ a, b }) => { let s = 0; for (let i = 0; i < (b & 15); i++) s += a; return { out: s }; }`,
    );
  });

  it('reads inputs and arguments through the whole parameter', () => {
    const t = agree(`(io) => ({ out: (io.a + io['b'] * (io.k ?? 3)) & 255 })`, { k: 2 });
    expect([...t.reads].sort()).toEqual(['a', 'b']);
  });

  it('gives % the sign of its dividend, so a zero from a negative one is -0', () => {
    // Found by the fuzzer: 1 / (-2 % 1) is -Infinity.
    agree(`({ a, b }) => ({ out: 1 / (((a - 300) | 0) % ((b + 1) | 0)) < 0 ? 1 : 0 })`);
  });

  it('compares with undefined: false for a port, which is never undefined', () => {
    agree(`({ a, b }) => ({ out: a === undefined ? 7 : b !== undefined ? a : 9 })`);
  });

  it('reports only the inputs the code reads', () => {
    expect(agree(`({ a, b }) => ({ out: a })`).reads).toEqual(['a']);
  });

  it('builds an object field by field and returns it', () => {
    agree(
      `(io) => { const o = {}; for (let i = 0; i < 1; i++) o[\`ou\${'t'}\`] = io.a ^ io.b; return o; }`,
    );
  });

  it('refuses a field first set inside a branch', () => {
    refuses(
      `({ a }) => { const o = {}; if (a) o.out = 1; return o; }`,
      /first set inside a branch/,
    );
  });

  it('refuses reassigning a field the object was declared with', () => {
    refuses(`({ a }) => { const o = { out: 0 }; o.out = a; return o; }`, /declared with/);
  });

  it('refuses a field picked at run time from the parameter', () => {
    refuses(`(io) => ({ out: io[io.a] })`, /known only at run time/);
  });
});
