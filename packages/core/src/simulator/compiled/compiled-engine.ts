/**
 * The compiled engine: the NumericCircuit the interpreter runs, compiled to
 * one WebAssembly module (decision 0011).
 *
 * Memory layout, in one WebAssembly memory:
 *
 *   [ port values: u32 per port ][ scalar state: f64 per field ][ runtime args: f64 ]
 *   [ dirty bytes: one per 4 KB memory page ][ memories, each page-aligned ]
 *
 * Port values are the same Uint32Array the interpreter keeps, slot for slot,
 * so everything that reads values reads them unchanged. Parts run once each
 * in dependency order, their translated eval inlined into one settle
 * function; a loop of parts repeats until it settles. A tick is: settle if an
 * input changed, every onTick, then settle.
 *
 * A part whose eval or onTick doesn't translate still runs, through the
 * interpreter's own wrapper. That path is transitional: decision 0011 makes
 * untranslatable behavior an error once the text and screen parts keep their
 * contents in memory.
 */

import { parse } from 'acorn';
import { NO_EVAL } from '../../circuit/behavior.js';
import type { ArgumentValue, BitValue, BusValue, MemoryType } from '../../ir/circuit-ir.js';
import { getDefaultValue } from '../../ir/circuit-ir.js';
import {
  compileForSimulation,
  createNumericSequentialState,
  nodeMemories,
} from '../compile-circuit.js';
import { unknownNodeMessage } from '../engine.js';
import type { EvalContext } from '../evaluators/types.js';
import { NumericEventQueue } from '../numeric-event-queue.js';
import type { NumericCircuit, NumericSequentialState } from '../numeric-types.js';
import type { NumericPortValues } from '../numeric-values.js';
import {
  maxPropagationIterations,
  missingBehaviorMessage,
  propagateToTopLevelOutputs,
  toFlatPortValueMap,
  updateNodeState,
} from '../propagate.js';
import { initializeFlatSequentialState } from '../sequential-init.js';
import type {
  CombinationalResult,
  FlatCircuit,
  FlatNode,
  FlatSequentialState,
  InitOptions,
  PrimitiveState,
  SimulatorEngine,
  SimulatorMetrics,
  SimulatorSnapshot,
  TickResult,
} from '../types.js';
import {
  type MemorySpec,
  NarrowFail,
  type Translated,
  type TranslateSpec,
  translate,
  Untranslatable,
} from './translate.js';
import { BLOCK_VOID, buildModule, type FuncDef, i32Const, memArg, Op, T, uleb } from './wasm.js';

const PAGE = 4096;
/** A memory bigger than this, in bytes, stays in JavaScript. */
const MAX_COMPILED_MEMORY = 256 * 1024 * 1024;
/** All of a circuit's compiled state together, in 64 KB WebAssembly pages: 2 GB. */
const MAX_PAGES = 32768;
/** The argument `setNode` writes on a node without state (Switch, Input, Constant). */
const VALUE_ARG = 'value';

const IMPORT_EVAL = 0;
const IMPORT_TICK = 1;
const IMPORT_UNSTABLE = 2;
const IMPORTS = 3;

interface Compiled {
  fn: number;
  t: Translated;
  spec: TranslateSpec;
  /** The copy inlined into the settle function, made on first use. */
  inline?: { base: number; t: Translated };
}

interface MemorySlot {
  name: string;
  /** Byte address in WebAssembly memory. */
  addr: number;
  depth: number;
  /** Data width in bits. */
  width: number;
  bytes: MemorySpec['bytes'];
}

interface NodePlan {
  index: number;
  type: string;
  evalFn?: Compiled;
  tickFn?: Compiled;
  /** Runs through the interpreter's wrapper (transitional). */
  fallbackEval: boolean;
  fallbackTick: boolean;
  /** State fields kept in WebAssembly memory: byte address of each scalar, and each memory. */
  scalars: Map<string, number>;
  memories: MemorySlot[];
  /** Byte address of the runtime `value` argument, when the node has one. */
  argAddr?: number;
  /** Inputs the eval reads, for ordering. Undefined: all of them. */
  reads?: Set<string>;
  /** State fields, in declaration order, for rebuilding the interpreter's form. */
  stateNames: string[];
}

/** What compiling found: how much compiled, and why anything didn't. */
export interface CompileReport {
  nodes: number;
  compiled: number;
  fallback: { node: string; type: string; why: string }[];
  moduleBytes: number;
  compileMs: number;
}

/** A snapshot: the interpreter's fields, built on first read, over a copy of the engine's memory. */
interface CompiledSnapshot extends SimulatorSnapshot {
  readonly compiled: {
    values: Uint32Array;
    initialized: Uint8Array;
    scalars: Float64Array;
    args: Float64Array;
    /** One entry per memory page; unchanged pages are shared with earlier snapshots. */
    pages: Uint8Array[];
    fallbackState: (PrimitiveState | undefined)[];
    /** An input or node was written after the last settle. */
    needsSettle: boolean;
  };
}

export class CompiledSimulatorEngine implements SimulatorEngine {
  report!: CompileReport;

  private flat!: FlatCircuit;
  private options!: InitOptions;
  private nc!: NumericCircuit;
  private plans: NodePlan[] = [];
  private nodesById = new Map<string, FlatNode>();
  private seq!: NumericSequentialState;
  private memory!: WebAssembly.Memory;
  private exports!: { settle: () => void; tick: () => void };

  // Layout (byte offsets)
  private scalarBase = 0;
  private scalarBytes = 0;
  private argBase = 0;
  private argBytes = 0;
  private dirtyBase = 0;
  private memoriesBase = 0;
  private pageCount = 0;

  private values!: NumericPortValues;
  private scalars!: Float64Array;
  private args!: Float64Array;
  private dirty!: Uint8Array;
  /** The pages the last snapshot saw, shared by the next one where clean. */
  private lastPages: Uint8Array[] = [];
  private fallbackStateful: number[] = [];

  private topLevelInputs = new Map<string, BitValue | BusValue>();
  private originalNodeValues = new Map<string, ArgumentValue | undefined>();
  private needsSettle = true;
  private settled = false;
  private generation = 0;
  private cachedPortValues: Map<string, BitValue | BusValue> | null = null;
  private cachedState: FlatSequentialState | null = null;
  private cycleCount = 0;
  private totalTicks = 0;
  private totalEvaluations = 0;
  private evaluatedNodes = 0;
  private tickMetrics: TickResult['metrics'] = { phase1Evals: 0, phase2Evals: 0, totalEvals: 0 };

  initialize(circuit: FlatCircuit, options: InitOptions): void {
    const t0 = performance.now();
    this.flat = circuit;
    this.options = options;
    this.nodesById = new Map(circuit.nodes.map((n) => [n.id, n]));
    this.nc = compileForSimulation(circuit, options.library);
    this.seq = this.initialState();
    const { bytes, report } = this.compile();
    const evals = this.evaluatedNodes;
    this.tickMetrics = Object.freeze({
      phase1Evals: evals,
      phase2Evals: evals,
      totalEvals: 2 * evals,
    });
    this.instantiate(bytes);
    this.topLevelInputs = new Map(
      circuit.topLevelInputs.map((p) => [p.name, getDefaultValue(p.portType)]),
    );
    this.originalNodeValues = new Map();
    this.loadAll();
    this.report = { ...report, moduleBytes: bytes.length, compileMs: performance.now() - t0 };
  }

  // ── compiling ─────────────────────────────────────────────────────────

  private initialState(): NumericSequentialState {
    const flatState = initializeFlatSequentialState(
      this.flat,
      this.options.library.definitions,
      this.options.initialMemory,
    );
    return createNumericSequentialState(this.nc, flatState);
  }

  private compile(): {
    bytes: Uint8Array<ArrayBuffer>;
    report: Omit<CompileReport, 'moduleBytes' | 'compileMs'>;
  } {
    const funcs: FuncDef[] = [];
    const fallback: CompileReport['fallback'] = [];
    const translator = this.cachedTranslator(funcs);
    this.fallbackStateful = [];
    const pending = this.planNodes();
    const placed = pending.map(({ plan, memories }) =>
      this.translateNode(plan, memories, translator, fallback),
    );
    const totalBytes = this.placeMemories(placed);
    this.addDirtyPages(funcs);

    const { settle, locals } = this.emitSettle();
    const maxScalars = Math.max(1, ...this.plans.map((p) => p.scalars.size));
    funcs.push(
      { type: { params: [], results: [] }, locals, body: settle, exportName: 'settle' },
      {
        type: { params: [], results: [] },
        locals: Array(maxScalars).fill(T.f64),
        body: this.emitTick(),
        exportName: 'tick',
      },
    );
    const pages = Math.ceil(totalBytes / 65536) + 1;
    if (pages > MAX_PAGES) {
      const mb = Math.round(totalBytes / 2 ** 20);
      throw new Error(
        `This circuit's state needs ${mb} MB; the compiled engine holds at most 2048 MB.`,
      );
    }
    this.memory = new WebAssembly.Memory({ initial: pages });
    const bytes = buildModule(
      [
        { module: 'env', name: 'evalNode', type: { params: [T.i32], results: [T.i32] } },
        { module: 'env', name: 'tickNode', type: { params: [T.i32], results: [] } },
        { module: 'env', name: 'unstable', type: { params: [T.i32], results: [] } },
      ],
      funcs,
      pages,
    );
    const compiled = this.plans.filter((p) => !p.fallbackEval && !p.fallbackTick).length;
    return { bytes, report: { nodes: this.nc.nodeCount, compiled, fallback } };
  }

  /** Translate through a cache: parts with the same behavior, shape and arguments share one function. */
  private cachedTranslator(funcs: FuncDef[]) {
    const cache = new Map<string, Compiled | Untranslatable>();
    return (key: string, spec: TranslateSpec): Compiled | Untranslatable => {
      let hit = cache.get(key);
      if (!hit) {
        try {
          const t = translate(spec);
          hit = { fn: IMPORTS + funcs.length, t, spec };
          funcs.push(t.func);
        } catch (e) {
          if (!(e instanceof Untranslatable)) throw e;
          hit = e;
        }
        cache.set(key, hit);
      }
      return hit;
    };
  }

  /**
   * One plan per node, with its scalar state and runtime argument given slots.
   * Memories are sized here and placed once translation shows which compile.
   */
  private planNodes(): { plan: NodePlan; memories: MemorySpec[] }[] {
    const nc = this.nc;
    const out: { plan: NodePlan; memories: MemorySpec[] }[] = [];
    this.plans = [];
    let scalarCount = 0;
    let argCount = 0;
    for (let i = 0; i < nc.nodeCount; i++) {
      const type = nc.primitiveTypeNames[nc.primitiveTypeIndex[i]];
      const blocks = this.options.library.definitions.resolveCircuit(type)?.state ?? [];
      const plan: NodePlan = {
        index: i,
        type,
        fallbackEval: false,
        fallbackTick: false,
        scalars: new Map(),
        memories: [],
        stateNames: blocks.map((b) => b.name),
      };
      this.plans.push(plan);
      const sizes = nodeMemories(this.flat.nodes[i], this.options.library.definitions);
      const memories = [...sizes].map(([name, type]) => this.memorySpec(i, name, type));
      out.push({ plan, memories });
      if (blocks.length === 0) plan.argAddr = argCount++;
      for (const b of blocks)
        if (b.stateType.kind !== 'memory') plan.scalars.set(b.name, scalarCount++);
    }
    this.scalarBase = align8(nc.portCount * 4);
    this.scalarBytes = scalarCount * 8;
    this.argBase = this.scalarBase + this.scalarBytes;
    this.argBytes = argCount * 8;
    for (const plan of this.plans) {
      for (const [name, k] of plan.scalars) plan.scalars.set(name, this.scalarBase + k * 8);
      if (plan.argAddr !== undefined) plan.argAddr = this.argBase + plan.argAddr * 8;
    }
    return out;
  }

  /** A memory at its data width, unless its initial contents don't fit (then 8 bytes a word). */
  private memorySpec(i: number, name: string, type: MemoryType): MemorySpec {
    const contents = this.stateField(i, name);
    const fits =
      !(contents instanceof Map) ||
      [...contents.values()].every((v) => Number.isInteger(v) && v >= 0 && v < 2 ** type.dataWidth);
    const bytes = fits ? narrowBytes(type.dataWidth) : 8;
    return { name, depth: 2 ** type.addressWidth, width: type.dataWidth, bytes };
  }

  /**
   * Translate one node's eval and onTick. Its state lives in WebAssembly only
   * when both translate; a node whose eval reads no state can still compile
   * its eval when its onTick doesn't.
   */
  private translateNode(
    plan: NodePlan,
    memories: MemorySpec[],
    translator: ReturnType<CompiledSimulatorEngine['cachedTranslator']>,
    fallback: CompileReport['fallback'],
  ): { plan: NodePlan; mems: MemorySpec[]; inWasm: boolean } {
    const node = this.flat.nodes[plan.index];
    const behavior = this.options.library.behaviors.get(plan.type);
    if (!behavior) throw new Error(missingBehaviorMessage(plan.type));
    // The part's declared inputs: one the node leaves out reads 0, as in the interpreter.
    const declared = this.options.library.definitions.resolveCircuit(plan.type)?.inputs ?? [];
    const ports = [
      ...node.inputs,
      ...declared.filter((d) => !node.inputs.some((p) => p.name === d.name)),
    ];
    const inputNames = ports.map((p) => p.name);
    const scalarState = [...plan.scalars.keys()];
    const runtimeArgs = plan.argAddr !== undefined ? [VALUE_ARG] : [];
    const args: Record<string, unknown> = { ...node.arguments };
    if (plan.argAddr !== undefined) delete args[VALUE_ARG];
    const common = {
      inputNames,
      inputWidths: Object.fromEntries(ports.map((p) => [p.name, portBits(p.portType)])),
      args,
      scalarState,
      outputNames: node.outputs.map((p) => p.name),
      runtimeArgs,
    };
    const hasEval = behavior.evalFn !== NO_EVAL;
    const onTick = behavior.onTickFn;
    const translateBoth = (memoryState: MemorySpec[]) => {
      const key = JSON.stringify([plan.type, common, memoryState, primitiveArgs(args)]);
      const evalR = hasEval
        ? translator(`eval ${key} ${String(behavior.evalFn)}`, {
            ...common,
            memoryState,
            fn: behavior.evalFn,
            role: 'eval',
          })
        : undefined;
      const tickR = onTick
        ? translator(`tick ${key} ${String(onTick)}`, {
            ...common,
            memoryState,
            fn: onTick,
            role: 'onTick',
          })
        : undefined;
      return { evalR, tickR };
    };
    let mems = memories;
    let { evalR, tickR } = translateBoth(mems);
    if (evalR instanceof NarrowFail || tickR instanceof NarrowFail) {
      // A write might not fit: keep every memory of this node at 8 bytes a word.
      mems = mems.map((m) => ({ ...m, bytes: 8 }));
      ({ evalR, tickR } = translateBoth(mems));
    }
    const stateOk =
      mems.every((m) => m.depth * m.bytes <= MAX_COMPILED_MEMORY) &&
      scalarState.every((k) => typeof this.stateField(plan.index, k) === 'number');
    const evalOk = evalR === undefined || !(evalR instanceof Untranslatable);
    const tickOk = tickR === undefined || !(tickR instanceof Untranslatable);
    const inWasm = plan.stateNames.length > 0 && stateOk && evalOk && tickOk;
    this.assignBehavior(plan, evalR, tickR, inWasm, hasEval);
    if (plan.fallbackEval || plan.fallbackTick) {
      const why =
        evalR instanceof Untranslatable
          ? `eval: ${evalR.message}`
          : tickR instanceof Untranslatable
            ? `onTick: ${tickR.message}`
            : 'state is not numeric, or memory is too large';
      fallback.push({ node: node.id, type: plan.type, why });
    }
    plan.reads = plan.fallbackEval
      ? paramNames(behavior.evalFn, inputNames)
      : new Set(plan.evalFn?.t.params.filter((p) => p.from === 'input').map((p) => p.name) ?? []);
    if (!inWasm) plan.scalars.clear();
    return { plan, mems, inWasm };
  }

  private assignBehavior(
    plan: NodePlan,
    evalR: Compiled | Untranslatable | undefined,
    tickR: Compiled | Untranslatable | undefined,
    inWasm: boolean,
    hasEval: boolean,
  ): void {
    const evalC = evalR instanceof Untranslatable ? undefined : evalR;
    const tickC = tickR instanceof Untranslatable ? undefined : tickR;
    const evalReadsState =
      evalC?.t.params.some((p) => p.from === 'state' || p.from === 'memory') ?? false;
    if (evalC && (inWasm || !evalReadsState)) plan.evalFn = evalC;
    else plan.fallbackEval = hasEval;
    if (tickR === undefined) return;
    if (inWasm && tickC) {
      plan.tickFn = tickC;
    } else {
      plan.fallbackTick = true;
      this.fallbackStateful.push(plan.index);
    }
  }

  /** Place compiled memories, page-aligned, after the dirty bytes. Returns the bytes used. */
  private placeMemories(placed: { plan: NodePlan; mems: MemorySpec[]; inWasm: boolean }[]): number {
    const inWasm = placed.filter((d) => d.inWasm);
    const total = inWasm
      .flatMap((d) => d.mems)
      .reduce((n, m) => n + alignPage(m.depth * m.bytes), 0);
    this.pageCount = total / PAGE;
    this.dirtyBase = this.argBase + this.argBytes;
    this.memoriesBase = alignPage(this.dirtyBase + this.pageCount);
    let at = this.memoriesBase;
    for (const { plan, mems } of inWasm) {
      for (const m of mems) {
        plan.memories.push({
          name: m.name,
          addr: at,
          depth: m.depth,
          width: m.width,
          bytes: m.bytes,
        });
        at += alignPage(m.depth * m.bytes);
      }
    }
    return at;
  }

  /**
   * Memory writes mark their page dirty. The dirty bytes' address wasn't known
   * when the onTicks were first translated, so translate the ones that write
   * memory again now that it is.
   */
  private addDirtyPages(funcs: FuncDef[]): void {
    const dirtyPages = { dirtyBase: this.dirtyBase, memoriesBase: this.memoriesBase };
    const done = new Map<Compiled, Compiled>();
    for (const plan of this.plans) {
      const c = plan.tickFn;
      if (!c?.spec.memoryState.length) continue;
      let r = done.get(c);
      if (!r) {
        const spec = { ...c.spec, dirtyPages };
        const t = translate(spec);
        funcs[c.fn - IMPORTS] = t.func;
        r = { fn: c.fn, t, spec };
        done.set(c, r);
      }
      plan.tickFn = r;
    }
  }

  /** Every evaluated part once, in dependency order; a loop repeats until nothing changes. */
  private emitSettle(): { settle: number[]; locals: T[] } {
    const nc = this.nc;
    const maxOut = Math.max(1, ...Array.from(nc.nodeOutputCount));
    const locals: T[] = [...Array(maxOut).fill(T.i32), T.i32, T.i32];
    const changed = maxOut;
    const iter = maxOut + 1;
    const cap = maxPropagationIterations(nc.nodeCount);
    const settle: number[] = [];
    this.evaluatedNodes = 0;
    for (const comp of this.components()) {
      this.evaluatedNodes += comp.nodes.length;
      if (!comp.cyclic) {
        append(settle, this.emitEval(comp.nodes[0], false, changed, locals));
        continue;
      }
      const limit = Math.ceil(cap / comp.nodes.length);
      // biome-ignore format: one WebAssembly instruction per row
      append(settle, [
        ...i32Const(0), Op.local_set, ...uleb(iter),
        Op.loop, BLOCK_VOID,
        ...i32Const(0), Op.local_set, ...uleb(changed),
      ]);
      // A loop of parts can be most of a gate-level design: appended, not spread.
      for (const n of comp.nodes) append(settle, this.emitEval(n, true, changed, locals));
      // biome-ignore format: one WebAssembly instruction per row
      append(settle, [
        Op.local_get, ...uleb(iter), ...i32Const(1), Op.i32_add, Op.local_tee, ...uleb(iter),
        ...i32Const(limit), Op.i32_gt_u,
        Op.if, BLOCK_VOID, ...i32Const(comp.nodes[0]), Op.call, ...uleb(IMPORT_UNSTABLE), Op.end,
        Op.local_get, ...uleb(changed), Op.br_if, ...uleb(0),
        Op.end,
      ]);
    }
    return { settle, locals };
  }

  /** Every onTick: compiled ones store their next scalar state; the rest call back. */
  private emitTick(): number[] {
    const tick: number[] = [];
    for (const plan of this.plans) {
      if (plan.fallbackTick) {
        tick.push(...i32Const(plan.index), Op.call, ...uleb(IMPORT_TICK));
        continue;
      }
      if (!plan.tickFn) continue;
      const keys = [...plan.scalars.keys()];
      tick.push(...this.pushParams(plan, plan.tickFn.t), Op.call, ...uleb(plan.tickFn.fn));
      for (let k = keys.length - 1; k >= 0; k--) tick.push(Op.local_set, ...uleb(k));
      keys.forEach((key, k) => {
        const addr = plan.scalars.get(key) ?? 0;
        tick.push(...i32Const(addr), Op.local_get, ...uleb(k), Op.f64_store, ...memArg(3, 0));
      });
    }
    return tick;
  }

  private instantiate(bytes: Uint8Array<ArrayBuffer>): void {
    const nc = this.nc;
    const buffer = this.memory.buffer;
    this.values = {
      values: new Uint32Array(buffer, 0, nc.portCount),
      changed: new Uint8Array(nc.portCount),
      initialized: new Uint8Array(nc.portCount),
    };
    this.scalars = new Float64Array(buffer, this.scalarBase, this.scalarBytes / 8);
    this.args = new Float64Array(buffer, this.argBase, this.argBytes / 8);
    this.dirty = new Uint8Array(buffer, this.dirtyBase, this.pageCount);
    const vals = this.values.values;
    const engine = this;
    const ctx: EvalContext = {
      circuit: nc,
      values: this.values,
      // The state is replaced on reset and restore; read the current one.
      get state() {
        return engine.seq;
      },
      queue: new NumericEventQueue(1),
      nodeIndex: 0,
      portStart: 0,
      inputCount: 0,
      outputCount: 0,
    };
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      env: {
        mem: this.memory,
        evalNode: (i: number): number => {
          const start = nc.nodePortStart[i] + nc.nodeInputCount[i];
          const count = nc.nodeOutputCount[i];
          const before = vals.slice(start, start + count);
          ctx.nodeIndex = i;
          ctx.portStart = nc.nodePortStart[i];
          ctx.inputCount = nc.nodeInputCount[i];
          ctx.outputCount = count;
          nc.evaluators[nc.primitiveTypeIndex[i]]?.(ctx);
          for (let k = 0; k < count; k++) if (vals[start + k] !== before[k]) return 1;
          return 0;
        },
        tickNode: (i: number) => {
          updateNodeState(nc, this.seq, ctx, i);
        },
        unstable: (i: number) => {
          throw new Error(
            `Propagation did not stabilize: a combinational loop through '${nc.indexToNodeId[i]}' is oscillating.`,
          );
        },
      },
    });
    this.exports = instance.exports as unknown as CompiledSimulatorEngine['exports'];
  }

  /** Strongly connected groups of evaluated nodes, dependencies first (iterative Tarjan). */
  /** Strongly connected groups of evaluated nodes, dependencies first. */
  private components(): { nodes: number[]; cyclic: boolean }[] {
    const nc = this.nc;
    const evaluated = (i: number) => !!this.plans[i].evalFn || this.plans[i].fallbackEval;
    const deps: number[][] = Array.from({ length: nc.nodeCount }, () => []);
    for (let i = 0; i < nc.nodeCount; i++) {
      if (!evaluated(i)) continue;
      const reads = this.plans[i].reads;
      const start = nc.nodePortStart[i];
      for (let j = 0; j < nc.nodeInputCount[i]; j++) {
        if (reads && !reads.has(nc.inputPortNames[start + j])) continue;
        const src = nc.inputSourceNode[start + j];
        if (src >= 0) deps[i].push(src);
      }
    }
    return stronglyConnected(deps)
      .map((c) => ({ nodes: c.nodes.filter(evaluated), cyclic: c.cyclic }))
      .filter((c) => c.nodes.length > 0);
  }

  private pushParams(plan: NodePlan, t: Translated): number[] {
    const nc = this.nc;
    const node = this.flat.nodes[plan.index];
    const start = nc.nodePortStart[plan.index];
    const code: number[] = [];
    for (const p of t.params) {
      if (p.from === 'input') {
        const j = node.inputs.findIndex((x) => x.name === p.name);
        const src = j >= 0 ? nc.inputSourcePort[start + j] : -1;
        code.push(
          ...(src >= 0 ? [...i32Const(src * 4), Op.i32_load, ...memArg(2, 0)] : i32Const(0)),
        );
      } else if (p.from === 'state') {
        code.push(...i32Const(plan.scalars.get(p.name) ?? 0), Op.f64_load, ...memArg(3, 0));
      } else if (p.from === 'arg') {
        code.push(...i32Const(plan.argAddr ?? 0), Op.f64_load, ...memArg(3, 0));
      } else {
        code.push(...i32Const(plan.memories.find((m) => m.name === p.name)?.addr ?? 0));
      }
    }
    return code;
  }

  private emitEval(i: number, detect: boolean, changedLocal: number, locals: T[]): number[] {
    const plan = this.plans[i];
    const nc = this.nc;
    if (!plan.evalFn) {
      if (!plan.fallbackEval) return [];
      const call = [...i32Const(i), Op.call, ...uleb(IMPORT_EVAL)];
      return detect
        ? [
            ...call,
            Op.local_get,
            ...uleb(changedLocal),
            Op.i32_or,
            Op.local_set,
            ...uleb(changedLocal),
          ]
        : [...call, Op.drop];
    }
    const c = plan.evalFn;
    if (!c.inline) {
      const base = locals.length;
      const t = translate({ ...c.spec, inlineBase: base });
      if (!t.inline) throw new Error('internal: no inline translation');
      locals.push(...t.inline.locals);
      c.inline = { base, t };
    }
    const inl = c.inline.t.inline;
    if (!inl) throw new Error('internal: no inline translation');
    const outStart = nc.nodePortStart[i] + nc.nodeInputCount[i];
    const count = nc.nodeOutputCount[i];
    const code = this.pushParams(plan, c.t);
    for (let k = c.t.params.length - 1; k >= 0; k--)
      code.push(Op.local_set, ...uleb(c.inline.base + k));
    code.push(Op.block, BLOCK_VOID);
    append(code, inl.body);
    code.push(Op.end);
    for (let k = 0; k < count; k++) {
      const addr = (outStart + k) * 4;
      code.push(
        Op.local_get,
        ...uleb(inl.results[k]),
        ...i32Const(nc.portMask[outStart + k]),
        Op.i32_and,
        Op.local_set,
        ...uleb(k),
      );
      if (detect) {
        code.push(
          ...i32Const(addr),
          Op.i32_load,
          ...memArg(2, 0),
          Op.local_get,
          ...uleb(k),
          Op.i32_ne,
          Op.local_get,
          ...uleb(changedLocal),
          Op.i32_or,
          Op.local_set,
          ...uleb(changedLocal),
        );
      }
      code.push(...i32Const(addr), Op.local_get, ...uleb(k), Op.i32_store, ...memArg(2, 0));
    }
    return code;
  }

  // ── state in and out ───────────────────────────────────────────────────

  private stateField(i: number, key: string): unknown {
    const s = this.seq.currentState[i];
    if (s instanceof Map || typeof s !== 'object' || s === null) return s;
    return (s as Record<string, unknown>)[key];
  }

  /** Everything from scratch: state from `this.seq`, arguments from the nodes, values settled. */
  private loadAll(): void {
    new Uint8Array(this.memory.buffer).fill(0);
    this.values.initialized.fill(0);
    for (const plan of this.plans) {
      for (const [key, addr] of plan.scalars)
        this.scalars[(addr - this.scalarBase) / 8] = Number(this.stateField(plan.index, key));
      for (const m of plan.memories)
        this.writeMemory(m, this.stateField(plan.index, m.name), 'reset');
      if (plan.argAddr !== undefined)
        this.writeArg(plan, this.flat.nodes[plan.index].arguments[VALUE_ARG]);
    }
    for (const [name, value] of this.topLevelInputs) this.writeInput(name, value);
    this.dirty.fill(1);
    this.lastPages = [];
    this.cycleCount = this.seq.cycleCount;
    this.runSettle();
    this.markInitialized();
  }

  private memoryView(m: MemorySlot): Uint8Array | Uint16Array | Uint32Array | Float64Array {
    const b = this.memory.buffer;
    if (m.bytes === 1) return new Uint8Array(b, m.addr, m.depth);
    if (m.bytes === 2) return new Uint16Array(b, m.addr, m.depth);
    if (m.bytes === 4) return new Uint32Array(b, m.addr, m.depth);
    return new Float64Array(b, m.addr, m.depth);
  }

  /** Load a memory's contents. A word its width can't hold exactly is an error, named by `who`. */
  private writeMemory(m: MemorySlot, contents: unknown, who: string): void {
    if (contents instanceof Map && m.bytes !== 8) {
      for (const [addr, v] of contents as Map<number, number>) {
        if (!(Number.isInteger(v) && v >= 0 && v < 2 ** m.width))
          throw new Error(
            `${who}: ${v} at address ${addr} doesn't fit '${m.name}', a memory of ${m.width}-bit words.`,
          );
      }
    }
    const view = this.memoryView(m);
    view.fill(0);
    if (contents instanceof Map) {
      for (const [addr, v] of contents as Map<number, number>)
        if (addr >= 0 && addr < m.depth) view[addr] = v;
    }
    const first = (m.addr - this.memoriesBase) / PAGE;
    this.dirty.fill(1, first, first + alignPage(m.depth * m.bytes) / PAGE);
  }

  private writeArg(plan: NodePlan, value: unknown): void {
    if (plan.argAddr === undefined) return;
    // undefined is NaN; the translated code applies any destructuring default.
    this.args[(plan.argAddr - this.argBase) / 8] =
      typeof value === 'number' ? value : typeof value === 'boolean' ? Number(value) : Number.NaN;
  }

  /** The interpreter's form of one node's state, read from `scalars` and memory. */
  private readState(
    plan: NodePlan,
    scalars: Float64Array,
    memoryOf: (m: MemorySlot) => ArrayLike<number>,
  ): PrimitiveState {
    if (!plan.scalars.size && !plan.memories.length) return this.seq.currentState[plan.index];
    const field = (name: string): PrimitiveState => {
      const addr = plan.scalars.get(name);
      if (addr !== undefined) return scalars[(addr - this.scalarBase) / 8];
      const m = plan.memories.find((x) => x.name === name);
      if (!m) return undefined;
      const view = memoryOf(m);
      const map = new Map<number, number>();
      for (let a = 0; a < m.depth; a++) if (view[a] !== 0) map.set(a, view[a]);
      return map;
    };
    if (plan.stateNames.length === 1) return field(plan.stateNames[0]);
    return Object.fromEntries(
      plan.stateNames.map((n) => [n, field(n)]),
    ) as unknown as PrimitiveState;
  }

  private markInitialized(): void {
    const nc = this.nc;
    for (const plan of this.plans) {
      if (!plan.evalFn) continue;
      const start = nc.nodePortStart[plan.index] + nc.nodeInputCount[plan.index];
      this.values.initialized.fill(1, start, start + nc.nodeOutputCount[plan.index]);
    }
  }

  private writeInput(name: string, value: BitValue | BusValue): void {
    const idx = this.nc.portKeyToIndex.get(name);
    if (idx === undefined) return;
    const v = typeof value === 'boolean' ? (value ? 1 : 0) : (value as number);
    this.values.values[idx] = v & this.nc.portMask[idx];
    this.values.initialized[idx] = 1;
  }

  private runSettle(): void {
    try {
      this.exports.settle();
    } catch (e) {
      throw this.asError(e);
    }
    this.needsSettle = false;
    this.totalEvaluations += this.evaluatedNodes;
  }

  /** A trap reads as the error the interpreter would give: an eval that returned nothing. */
  private asError(e: unknown): Error {
    if (e instanceof WebAssembly.RuntimeError) {
      return new Error(
        `A part's eval or onTick ended without returning its outputs (${e.message}).`,
      );
    }
    return e instanceof Error ? e : new Error(String(e));
  }

  private invalidate(): void {
    this.cachedPortValues = null;
    this.cachedState = null;
    this.settled = false;
    this.generation++;
  }

  // ── SimulatorEngine ───────────────────────────────────────────────────

  setInput(name: string, value: BitValue | BusValue): void {
    if (!this.topLevelInputs.has(name)) {
      const inputs = [...this.topLevelInputs.keys()];
      throw new Error(
        `setInput: "${name}" is not a top-level input. Inputs: ${inputs.length > 0 ? inputs.join(', ') : '(none)'}.`,
      );
    }
    this.topLevelInputs.set(name, value);
    this.writeInput(name, value);
    this.needsSettle = true;
    this.invalidate();
  }

  setNode(path: string, value: PrimitiveState): void {
    const node = this.nodesById.get(path);
    if (!node) throw new Error(unknownNodeMessage(path, this.flat));
    const idx = this.nc.nodeIdToIndex.get(node.id);
    if (idx === undefined) return;
    const plan = this.plans[idx];
    if (value instanceof Map && !this.componentHasMemory(plan.type)) {
      throw new Error(`setNode: '${path}' has no memory to load contents into.`);
    }
    if (this.seq.currentState[idx] !== undefined) this.writeNodeState(node, plan, value);
    else if (typeof value === 'number' || typeof value === 'string')
      this.writeNodeValue(node, plan, value);
    else return;
    this.needsSettle = true;
    this.invalidate();
  }

  /** Load a stateful node: memory contents (which `reset` keeps), or a register's value. */
  private writeNodeState(node: FlatNode, plan: NodePlan, value: PrimitiveState): void {
    if (value instanceof Map) {
      const m = plan.memories[0];
      if (m) this.writeMemory(m, value, `setNode: '${node.id}'`);
      this.options.initialMemory ??= new Map();
      this.options.initialMemory.set(node.id, value as Map<number, number>);
    } else {
      const [first] = plan.scalars.values();
      if (first !== undefined) {
        if (typeof value !== 'number' && typeof value !== 'boolean')
          throw new Error(`setNode: '${node.id}' holds a number, not ${typeof value}.`);
        this.scalars[(first - this.scalarBase) / 8] = Number(value);
      }
    }
    this.seq.currentState[plan.index] = value;
  }

  /** Set a Switch, Input or Constant: its `value` argument, remembered so a restore can undo it. */
  private writeNodeValue(node: FlatNode, plan: NodePlan, value: number | string): void {
    if (!this.originalNodeValues.has(node.id))
      this.originalNodeValues.set(node.id, node.arguments.value);
    node.arguments = { ...node.arguments, value };
    this.writeArg(plan, value);
  }

  private componentHasMemory(type: string): boolean {
    const c = this.options.library.definitions.resolveCircuit(type);
    return c?.state.some((b) => b.stateType.kind === 'memory') ?? false;
  }

  tick(): TickResult {
    if (this.needsSettle) this.runSettle();
    try {
      this.exports.tick();
    } catch (e) {
      throw this.asError(e);
    }
    for (const i of this.fallbackStateful) {
      const next = this.seq.nextState[i];
      if (next !== undefined) this.seq.currentState[i] = next;
    }
    this.cycleCount++;
    this.seq.cycleCount = this.cycleCount;
    this.runSettle();
    this.invalidate();
    this.settled = true;
    this.totalTicks++;
    return new CompiledTickResult(this, this.generation, this.tickMetrics);
  }

  /** Which state a TickResult was made from; a write or tick moves it on. */
  get currentGeneration(): number {
    return this.generation;
  }

  runCombinational(): CombinationalResult {
    if (this.settled && !this.needsSettle)
      return {
        portValues: this.getPortValues() as Map<string, BitValue | BusValue>,
        metrics: { totalEvals: 0 },
      };
    try {
      this.runSettle();
    } catch (e) {
      return {
        portValues: toFlatPortValueMap(this.nc, this.values, this.topLevelInputs),
        metrics: { totalEvals: 0 },
        error: e instanceof Error ? e.message : 'Unknown error',
      };
    }
    this.cachedPortValues = null;
    const portValues = this.getPortValues() as Map<string, BitValue | BusValue>;
    this.settled = true;
    return { portValues, metrics: { totalEvals: 0 } };
  }

  getOutput(nodeId: string, portName: string): BitValue | BusValue | undefined {
    return this.getPortValues().get(nodeId === '' ? portName : `${nodeId}.${portName}`);
  }

  getPortValues(): ReadonlyMap<string, BitValue | BusValue> {
    if (!this.cachedPortValues) {
      const m = toFlatPortValueMap(this.nc, this.values, this.topLevelInputs);
      propagateToTopLevelOutputs(this.nc, this.values, m);
      this.cachedPortValues = m;
    }
    return this.cachedPortValues;
  }

  getState(): FlatSequentialState | null {
    if (!this.cachedState) {
      const currentState = new Map<string, PrimitiveState>();
      for (const plan of this.plans) {
        if (
          this.seq.currentState[plan.index] === undefined &&
          !plan.scalars.size &&
          !plan.memories.length
        )
          continue;
        currentState.set(
          this.nc.indexToNodeId[plan.index],
          this.readState(plan, this.scalars, (m) => this.memoryView(m)),
        );
      }
      this.cachedState = {
        currentState,
        nextState: new Map(currentState),
        clocks: new Map(),
        cycleCount: this.cycleCount,
      };
    }
    return this.cachedState;
  }

  snapshot(): SimulatorSnapshot {
    const buffer = this.memory.buffer;
    // Copy only the memory pages written since the last snapshot.
    const pages: Uint8Array[] = new Array(this.pageCount);
    for (let p = 0; p < this.pageCount; p++) {
      const prev = this.lastPages[p];
      pages[p] =
        !this.dirty[p] && prev
          ? prev
          : new Uint8Array(
              buffer.slice(this.memoriesBase + p * PAGE, this.memoriesBase + (p + 1) * PAGE),
            );
    }
    this.dirty.fill(0);
    this.lastPages = pages;
    const compiled = {
      values: this.values.values.slice(),
      initialized: this.values.initialized.slice(),
      scalars: this.scalars.slice(),
      args: this.args.slice(),
      pages,
      fallbackState: this.seq.currentState.slice(),
      needsSettle: this.needsSettle,
    };
    const nodeValues = new Map<string, ArgumentValue | undefined>();
    for (const id of this.originalNodeValues.keys())
      nodeValues.set(id, this.nodesById.get(id)?.arguments.value);
    const engine = this;
    let portValues: Map<string, BitValue | BusValue> | undefined;
    let sequentialState: FlatSequentialState | undefined;
    const inputs = new Map(this.topLevelInputs);
    const cycleCount = this.cycleCount;
    const snap: CompiledSnapshot = {
      compiled,
      cycleCount,
      inputs,
      nodeValues,
      get portValues() {
        if (!portValues) {
          const values = {
            values: compiled.values,
            changed: new Uint8Array(0),
            initialized: compiled.initialized,
          };
          portValues = toFlatPortValueMap(engine.nc, values, inputs);
          propagateToTopLevelOutputs(engine.nc, values, portValues);
        }
        return portValues;
      },
      get sequentialState() {
        if (!sequentialState) {
          const currentState = new Map<string, PrimitiveState>();
          for (const plan of engine.plans) {
            const fromJs = compiled.fallbackState[plan.index];
            if (fromJs === undefined && !plan.scalars.size && !plan.memories.length) continue;
            currentState.set(
              engine.nc.indexToNodeId[plan.index],
              plan.scalars.size || plan.memories.length
                ? engine.readState(plan, compiled.scalars, (m) =>
                    engine.pageView(compiled.pages, m),
                  )
                : fromJs,
            );
          }
          sequentialState = {
            currentState,
            nextState: new Map(currentState),
            clocks: new Map(),
            cycleCount,
          };
        }
        return sequentialState;
      },
    };
    return snap;
  }

  /** A memory's words, read from a snapshot's pages. */
  private pageView(pages: Uint8Array[], m: MemorySlot): ArrayLike<number> {
    const bytes = new Uint8Array(alignPage(m.depth * m.bytes));
    const first = (m.addr - this.memoriesBase) / PAGE;
    for (let p = 0; p < bytes.length / PAGE; p++) bytes.set(pages[first + p], p * PAGE);
    const b = bytes.buffer;
    if (m.bytes === 1) return new Uint8Array(b, 0, m.depth);
    if (m.bytes === 2) return new Uint16Array(b, 0, m.depth);
    if (m.bytes === 4) return new Uint32Array(b, 0, m.depth);
    return new Float64Array(b, 0, m.depth);
  }

  restore(snapshot: SimulatorSnapshot): void {
    if (snapshot.inputs) {
      for (const [key, value] of snapshot.inputs) {
        if (this.topLevelInputs.has(key)) this.topLevelInputs.set(key, value);
      }
    }
    if (snapshot.nodeValues) this.restoreNodeValues(snapshot.nodeValues);
    const saved = (snapshot as Partial<CompiledSnapshot>).compiled;
    if (saved) {
      this.values.values.set(saved.values);
      this.values.initialized.set(saved.initialized);
      this.scalars.set(saved.scalars);
      this.args.set(saved.args);
      const all = new Uint8Array(this.memory.buffer);
      for (const [p, page] of saved.pages.entries()) all.set(page, this.memoriesBase + p * PAGE);
      this.seq.currentState = saved.fallbackState.slice();
      this.seq.nextState = saved.fallbackState.slice();
      this.dirty.fill(0);
      this.lastPages = saved.pages;
      this.cycleCount = snapshot.cycleCount;
      this.needsSettle = saved.needsSettle;
    } else {
      // A snapshot in the interpreter's form: load its state and settle.
      this.seq = createNumericSequentialState(this.nc, snapshot.sequentialState);
      for (const plan of this.plans) {
        for (const [key, addr] of plan.scalars)
          this.scalars[(addr - this.scalarBase) / 8] = Number(this.stateField(plan.index, key));
        for (const m of plan.memories)
          this.writeMemory(m, this.stateField(plan.index, m.name), 'restore');
        if (plan.argAddr !== undefined)
          this.writeArg(plan, this.flat.nodes[plan.index].arguments[VALUE_ARG]);
      }
      for (const [name, value] of this.topLevelInputs) this.writeInput(name, value);
      this.cycleCount = snapshot.cycleCount;
      this.runSettle();
      this.markInitialized();
    }
    this.invalidate();
  }

  /** A node written after the snapshot goes back to its value from before any write. */
  private restoreNodeValues(saved: ReadonlyMap<string, ArgumentValue | undefined>): void {
    for (const [id, original] of this.originalNodeValues) {
      const node = this.nodesById.get(id);
      if (!node) continue;
      const value = saved.has(id) ? saved.get(id) : original;
      const { value: _old, ...rest } = node.arguments;
      node.arguments = value === undefined ? rest : { ...rest, value };
      const idx = this.nc.nodeIdToIndex.get(id);
      if (idx !== undefined) this.writeArg(this.plans[idx], value);
    }
  }

  reset(): void {
    this.seq = this.initialState();
    this.loadAll();
    this.totalTicks = 0;
    this.totalEvaluations = 0;
    this.invalidate();
  }

  getMetrics(): SimulatorMetrics {
    return {
      totalTicks: this.totalTicks,
      totalEvaluations: this.totalEvaluations,
      avgEvalsPerTick: this.totalTicks > 0 ? this.totalEvaluations / this.totalTicks : 0,
      nodeCount: this.flat.nodes.length,
    };
  }
}

/** A tick's values, read on demand; reading after the state moves on throws. One object per tick, no closures. */
class CompiledTickResult implements TickResult {
  constructor(
    private readonly engine: CompiledSimulatorEngine,
    private readonly generation: number,
    readonly metrics: TickResult['metrics'],
  ) {}

  private current(): void {
    if (this.engine.currentGeneration !== this.generation) {
      throw new Error(
        'TickResult read after the simulation moved on; read it before the next tick or write.',
      );
    }
  }

  get portValues(): Map<string, BitValue | BusValue> {
    this.current();
    return this.engine.getPortValues() as Map<string, BitValue | BusValue>;
  }

  get sequentialState(): FlatSequentialState {
    this.current();
    return this.engine.getState() as FlatSequentialState;
  }
}

/** Tarjan's algorithm, iteratively: components in dependency order, each sorted. */
function stronglyConnected(deps: number[][]): { nodes: number[]; cyclic: boolean }[] {
  const n = deps.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  const out: { nodes: number[]; cyclic: boolean }[] = [];
  let counter = 0;
  const pop = (v: number) => {
    const nodes: number[] = [];
    let w: number;
    do {
      w = stack.pop() as number;
      onStack[w] = 0;
      nodes.push(w);
    } while (w !== v);
    nodes.sort((a, b) => a - b);
    out.push({ nodes, cyclic: nodes.length > 1 || deps[v].includes(v) });
  };
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue;
    const work: [number, number][] = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1];
      const [v, k] = top;
      if (k === 0) {
        index[v] = low[v] = counter++;
        stack.push(v);
        onStack[v] = 1;
      }
      if (k < deps[v].length) {
        top[1]++;
        const w = deps[v][k];
        if (index[w] === -1) work.push([w, 0]);
        else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      const parent = work[work.length - 1]?.[0];
      if (parent !== undefined) low[parent] = Math.min(low[parent], low[v]);
      if (low[v] === index[v]) pop(v);
    }
  }
  return out;
}

/** dst.push(...src) without passing src as arguments, which has a size limit. */
function append(dst: number[], src: readonly number[]): void {
  for (let i = 0; i < src.length; i++) dst.push(src[i]);
}

function portBits(t: { kind: string; width?: number }): number {
  return t.kind === 'bus' ? (t.width ?? 1) : 1;
}

function align8(n: number): number {
  return Math.ceil(n / 8) * 8;
}

function alignPage(n: number): number {
  return Math.ceil(n / PAGE) * PAGE;
}

/** Bytes a word of this width takes when stored at its width. */
function narrowBytes(width: number): MemorySpec['bytes'] {
  return width <= 8 ? 1 : width <= 16 ? 2 : width <= 32 ? 4 : 8;
}

function primitiveArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/** The input names a function destructures, or undefined when it can't tell. */
function paramNames(fn: unknown, inputNames: string[]): Set<string> | undefined {
  try {
    const program = parse(`(${String(fn)})`, { ecmaVersion: 'latest' });
    const stmt = program.body[0];
    if (stmt?.type !== 'ExpressionStatement') return undefined;
    const f = stmt.expression;
    if (f.type !== 'ArrowFunctionExpression' && f.type !== 'FunctionExpression') return undefined;
    const p = f.params[0];
    if (!p) return new Set();
    if (p.type !== 'ObjectPattern') return undefined;
    const names = new Set<string>();
    for (const prop of p.properties) {
      if (prop.type !== 'Property' || prop.computed) return undefined;
      const key =
        prop.key.type === 'Identifier'
          ? prop.key.name
          : String((prop.key as { value?: unknown }).value);
      if (inputNames.includes(key)) names.add(key);
    }
    return names;
  } catch {
    return undefined;
  }
}
