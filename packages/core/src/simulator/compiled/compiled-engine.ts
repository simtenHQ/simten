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
 * Every eval and onTick must translate. One that doesn't is a CompileError
 * naming the part, the reason and the line (decision 0011), not a slower path.
 */

import { NO_EVAL } from '../../circuit/behavior.js';
import type { ArgumentValue, BitValue, BusValue, MemoryType } from '../../ir/circuit-ir.js';
import { getDefaultValue } from '../../ir/circuit-ir.js';
import {
  compileForSimulation,
  createNumericSequentialState,
  nodeMemories,
} from '../compile-circuit.js';
import { unknownNodeMessage } from '../engine.js';
import { isControlType } from '../input-keys.js';
import type { NumericCircuit, NumericSequentialState } from '../numeric-types.js';
import type { NumericPortValues } from '../numeric-values.js';
import { PortReader } from '../port-reader.js';
import {
  maxPropagationIterations,
  missingBehaviorMessage,
  propagateToTopLevelOutputs,
  toFlatPortValueMap,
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
  LOOP_LIMIT,
  type MemorySpec,
  NarrowFail,
  type Translated,
  type TranslateSpec,
  translate,
  Untranslatable,
} from './translate.js';
import { BLOCK_VOID, buildModule, type FuncDef, i32Const, memArg, Op, T, uleb } from './wasm.js';

const PAGE = 4096;
/** The largest memory a part can have, in bytes. */
const MAX_COMPILED_MEMORY = 256 * 1024 * 1024;
/** All of a circuit's compiled state together, in 64 KB WebAssembly pages: 2 GB. */
const MAX_PAGES = 32768;
/** The argument `setNode` writes on a node without state (Switch, Input, Constant). */
const VALUE_ARG = 'value';

const IMPORT_UNSTABLE = 0;
const IMPORT_ENDLESS = 1;
const IMPORTS = 2;

interface Compiled {
  fn: number;
  t: Translated;
  spec: TranslateSpec;
}

/**
 * Settle is emitted as a run of functions this size or a little over, called
 * in order. V8 compiles several small functions far sooner than one big one
 * (a 3,000-part synth: 700ms to 240ms), and they run as fast.
 */
const SETTLE_CHUNK_BYTES = 64 * 1024;

/** One of settle's functions as it's emitted. */
interface SettleChunk {
  body: number[];
  locals: T[];
  /** Each part's copy inlined into this function, made on first use, by its locals. */
  inlines: Map<Compiled, { base: number; t: Translated }>;
  /** Ports already computed in this function, by the local holding them. */
  held: Map<number, number>;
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
  moduleBytes: number;
  compileMs: number;
}

/** A node whose eval or onTick can't compile: which node, its circuit, and why. */
export interface CompileProblem {
  node: string;
  type: string;
  why: string;
}

/** Nodes that can't compile. The message names each circuit once, with the reason. */
export class CompileError extends Error {
  constructor(readonly problems: CompileProblem[]) {
    const byType = new Map<string, CompileProblem[]>();
    for (const p of problems) byType.set(p.type, [...(byType.get(p.type) ?? []), p]);
    const lines = [...byType.values()].map((ps) => {
      const more = ps.length > 1 ? ` (and ${ps.length - 1} more like it)` : '';
      return `'${ps[0].node}' (${ps[0].type})${more}: ${ps[0].why}`;
    });
    super(`Can't compile ${problems.length === 1 ? 'a node' : 'nodes'}:\n${lines.join('\n')}`);
    this.name = 'CompileError';
  }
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
    /** State of parts with no state in WebAssembly, which only `setNode` changes. */
    jsState: (PrimitiveState | undefined)[];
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
  /** Clocks as `initializeFlatSequentialState` gives them; nothing changes them. */
  private clocks: FlatSequentialState['clocks'] = new Map();
  /** Each loop of parts, by the index `settle` reports it with. */
  private loops: number[][] = [];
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

  private topLevelInputs = new Map<string, BitValue | BusValue>();
  private originalNodeValues = new Map<string, ArgumentValue | undefined>();
  private needsSettle = true;
  private settled = false;
  private generation = 0;
  private cachedPortValues: Map<string, BitValue | BusValue> | null = null;
  private portReader!: PortReader;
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
    this.portReader = new PortReader(this.nc);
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
    this.clocks = flatState.clocks;
    return createNumericSequentialState(this.nc, flatState);
  }

  private compile(): {
    bytes: Uint8Array<ArrayBuffer>;
    report: Omit<CompileReport, 'moduleBytes' | 'compileMs'>;
  } {
    const funcs: FuncDef[] = [];
    const problems: CompileProblem[] = [];
    const translator = this.cachedTranslator(funcs);
    const pending = this.planNodes();
    const placed = pending.map(({ plan, memories }) =>
      this.translateNode(plan, memories, translator, problems),
    );
    if (problems.length > 0) throw new CompileError(problems);
    const totalBytes = this.placeMemories(placed);
    this.addDirtyPages(funcs);

    // One piece is `settle` itself: a call on every tick costs a small circuit
    // more than the pieces save it.
    const chunks = this.emitSettle();
    let settle: FuncDef;
    if (chunks.length === 1) {
      const [only] = chunks;
      settle = {
        type: { params: [], results: [] },
        locals: only.locals,
        body: only.body,
        exportName: 'settle',
      };
    } else {
      const calls: number[] = [];
      for (const chunk of chunks) {
        calls.push(Op.call, ...uleb(IMPORTS + funcs.length));
        funcs.push({ type: { params: [], results: [] }, locals: chunk.locals, body: chunk.body });
      }
      settle = { type: { params: [], results: [] }, locals: [], body: calls, exportName: 'settle' };
    }
    const maxScalars = Math.max(1, ...this.plans.map((p) => p.scalars.size));
    funcs.push(settle, {
      type: { params: [], results: [] },
      locals: Array(maxScalars).fill(T.f64),
      body: this.emitTick(),
      exportName: 'tick',
    });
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
        { module: 'env', name: 'unstable', type: { params: [T.i32], results: [] } },
        { module: 'env', name: 'endless', type: { params: [], results: [] } },
      ],
      funcs,
      pages,
    );
    return { bytes, report: { nodes: this.nc.nodeCount } };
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
   * Translate one node's eval and onTick, its state living in WebAssembly
   * memory. Anything that doesn't translate, and state that isn't numbers,
   * goes in `problems`.
   */
  private translateNode(
    plan: NodePlan,
    memories: MemorySpec[],
    translator: ReturnType<CompiledSimulatorEngine['cachedTranslator']>,
    problems: CompileProblem[],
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
    const runtime = plan.argAddr !== undefined && !this.baked(plan);
    const runtimeArgs = runtime ? [VALUE_ARG] : [];
    const args: Record<string, unknown> = { ...node.arguments };
    if (runtime) delete args[VALUE_ARG];
    const common = {
      inputNames,
      inputWidths: Object.fromEntries(ports.map((p) => [p.name, portBits(p.portType)])),
      args,
      scalarState,
      outputNames: node.outputs.map((p) => p.name),
      runtimeArgs,
      loopGuard: IMPORT_ENDLESS,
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
    const fail = (why: string) => {
      problems.push({ node: node.id, type: plan.type, why });
      return { plan, mems, inWasm: false };
    };
    if (evalR instanceof Untranslatable) return fail(`eval: ${evalR.message}`);
    if (tickR instanceof Untranslatable) return fail(`onTick: ${tickR.message}`);
    const stateWhy = this.stateProblem(plan, mems, scalarState);
    if (stateWhy) return fail(stateWhy);
    plan.evalFn = evalR;
    plan.tickFn = tickR;
    plan.reads = new Set(plan.evalFn?.t.reads);
    const inWasm = plan.stateNames.length > 0;
    return { plan, mems, inWasm };
  }

  /** Why a node's state can't live in WebAssembly memory, if it can't. */
  private stateProblem(plan: NodePlan, mems: MemorySpec[], scalars: string[]): string | undefined {
    const big = mems.find((m) => m.depth * m.bytes > MAX_COMPILED_MEMORY);
    if (big) return `memory '${big.name}' (${big.depth} words) is larger than 256 MB`;
    const odd = scalars.find((k) => typeof this.stateField(plan.index, k) !== 'number');
    if (odd)
      return `state '${odd}' must be a number, not ${typeof this.stateField(plan.index, odd)}`;
    return undefined;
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
  private emitSettle(): SettleChunk[] {
    this.loops = [];
    const nc = this.nc;
    const maxOut = Math.max(1, ...Array.from(nc.nodeOutputCount));
    const fresh = (): SettleChunk => ({
      body: [],
      locals: [...Array(maxOut).fill(T.i32), T.i32, T.i32],
      inlines: new Map(),
      held: new Map(),
    });
    const changed = maxOut;
    const iter = maxOut + 1;
    const cap = maxPropagationIterations(nc.nodeCount);
    const chunks: SettleChunk[] = [];
    let chunk = fresh();
    this.evaluatedNodes = 0;
    for (const comp of this.components()) {
      if (chunk.body.length >= SETTLE_CHUNK_BYTES) {
        chunks.push(chunk);
        chunk = fresh();
      }
      const settle = chunk.body;
      this.evaluatedNodes += comp.nodes.length;
      if (!comp.cyclic) {
        append(settle, this.emitEval(comp.nodes[0], false, changed, chunk, true));
        continue;
      }
      const limit = Math.ceil(cap / comp.nodes.length);
      const loop = this.loops.push(comp.nodes) - 1;
      // biome-ignore format: one WebAssembly instruction per row
      append(settle, [
        ...i32Const(0), Op.local_set, ...uleb(iter),
        Op.loop, BLOCK_VOID,
        ...i32Const(0), Op.local_set, ...uleb(changed),
      ]);
      // A loop of parts can be most of a gate-level design: appended, not spread.
      for (const n of comp.nodes) append(settle, this.emitEval(n, true, changed, chunk, false));
      // biome-ignore format: one WebAssembly instruction per row
      append(settle, [
        Op.local_get, ...uleb(iter), ...i32Const(1), Op.i32_add, Op.local_tee, ...uleb(iter),
        ...i32Const(limit), Op.i32_gt_u,
        Op.if, BLOCK_VOID, ...i32Const(loop), Op.call, ...uleb(IMPORT_UNSTABLE), Op.end,
        Op.local_get, ...uleb(changed), Op.br_if, ...uleb(0),
        Op.end,
      ]);
    }
    chunks.push(chunk);
    return chunks;
  }

  /** Every onTick: compiled ones store their next scalar state; the rest call back. */
  private emitTick(): number[] {
    const tick: number[] = [];
    for (const plan of this.plans) {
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
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      env: {
        mem: this.memory,
        endless: () => {
          throw new Error(
            `A loop in an eval or onTick turned more than ${LOOP_LIMIT.toLocaleString('en')} times in one call; it looks endless.`,
          );
        },
        // Worded as the interpreter words it, naming the loop's parts.
        unstable: (loop: number) => {
          const parts = this.loops[loop].map((i) => nc.indexToNodeId[i]);
          const more = parts.length > 8 ? `, and ${parts.length - 8} more` : '';
          throw new Error(
            `Propagation did not stabilize after ${maxPropagationIterations(nc.nodeCount)} evaluations: ` +
              `a combinational loop is oscillating. Still changing: ${parts.slice(0, 8).join(', ')}${more}.`,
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
    const evaluated = (i: number) => !!this.plans[i].evalFn;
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

  private pushParams(plan: NodePlan, t: Translated, held?: Map<number, number>): number[] {
    const nc = this.nc;
    const node = this.flat.nodes[plan.index];
    const start = nc.nodePortStart[plan.index];
    const code: number[] = [];
    for (const p of t.params) {
      if (p.from === 'input') {
        const j = node.inputs.findIndex((x) => x.name === p.name);
        const src = j >= 0 ? nc.inputSourcePort[start + j] : -1;
        const local = src >= 0 ? held?.get(src) : undefined;
        if (local !== undefined) code.push(Op.local_get, ...uleb(local));
        else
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

  private emitEval(
    i: number,
    detect: boolean,
    changedLocal: number,
    chunk: SettleChunk,
    hold: boolean,
  ): number[] {
    const { locals } = chunk;
    const held = hold ? chunk.held : undefined;
    const plan = this.plans[i];
    const nc = this.nc;
    const c = plan.evalFn;
    if (!c) return [];
    let inline = chunk.inlines.get(c);
    if (!inline) {
      const base = locals.length;
      const t = translate({ ...c.spec, inlineBase: base });
      if (!t.inline) throw new Error('internal: no inline translation');
      locals.push(...t.inline.locals);
      inline = { base, t };
      chunk.inlines.set(c, inline);
    }
    const inl = inline.t.inline;
    if (!inl) throw new Error('internal: no inline translation');
    const outStart = nc.nodePortStart[i] + nc.nodeInputCount[i];
    const count = nc.nodeOutputCount[i];
    const code = this.pushParams(plan, c.t, held);
    for (let k = c.t.params.length - 1; k >= 0; k--)
      code.push(Op.local_set, ...uleb(inline.base + k));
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
      if (held) {
        const keep = locals.push(T.i32) - 1;
        code.push(Op.local_get, ...uleb(k), Op.local_set, ...uleb(keep));
        held.set(outStart + k, keep);
      }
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
    const before = node.arguments.value;
    node.arguments = { ...node.arguments, value };
    this.writeArg(plan, value);
    if (this.baked(plan) && before !== value) this.rebuild();
  }

  /**
   * Whether a part's `value` is compiled in as a constant rather than read at
   * run time. Controls (Switch, Input) are set while running, so theirs is
   * read; any other part's, a Constant's say, almost never changes, and
   * compiled in it folds into the parts that read it: a shift by a constant
   * becomes one instruction. A large circuit ran about twice as fast.
   */
  private baked(plan: NodePlan): boolean {
    return !isControlType(plan.type, this.options.library.definitions);
  }

  /** A compiled-in value changed: compile again, keeping the state as it was. */
  private rebuild(): void {
    const saved = (this.snapshot() as CompiledSnapshot).compiled;
    const cycleCount = this.cycleCount;
    const { bytes } = this.compile();
    this.instantiate(bytes);
    this.loadCompiled(saved, cycleCount);
    this.needsSettle = true;
    this.invalidate();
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
    if (this.settled && !this.needsSettle) return new CompiledCombinationalResult(this);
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
    this.settled = true;
    // The map is built only if someone reads it: most settles are followed by
    // a read of one or two ports, or none.
    return new CompiledCombinationalResult(this);
  }

  getOutput(nodeId: string, portName: string): BitValue | BusValue | undefined {
    return this.getPortValue(nodeId === '' ? portName : `${nodeId}.${portName}`);
  }

  getPortValue(key: string): BitValue | BusValue | undefined {
    return this.portReader.read(key, this.values, this.topLevelInputs);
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
        clocks: new Map(this.clocks),
        cycleCount: this.cycleCount,
      };
    }
    return this.cachedState;
  }

  getNodeState(nodeId: string): PrimitiveState | undefined {
    if (this.cachedState) return this.cachedState.currentState.get(nodeId);
    const i = this.nc.nodeIdToIndex.get(nodeId);
    if (i === undefined) return undefined;
    return this.readState(this.plans[i], this.scalars, (m) => this.memoryView(m));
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
      jsState: this.seq.currentState.slice(),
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
            const fromJs = compiled.jsState[plan.index];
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
            clocks: new Map(engine.clocks),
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
      this.loadCompiled(saved, snapshot.cycleCount);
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

  private loadCompiled(saved: CompiledSnapshot['compiled'], cycleCount: number): void {
    this.values.values.set(saved.values);
    this.values.initialized.set(saved.initialized);
    this.scalars.set(saved.scalars);
    this.args.set(saved.args);
    const all = new Uint8Array(this.memory.buffer);
    for (const [p, page] of saved.pages.entries()) all.set(page, this.memoriesBase + p * PAGE);
    this.seq.currentState = saved.jsState.slice();
    this.seq.nextState = saved.jsState.slice();
    this.dirty.fill(0);
    this.lastPages = saved.pages;
    this.cycleCount = cycleCount;
    this.needsSettle = saved.needsSettle;
  }

  /** A node written after the snapshot goes back to its value from before any write. */
  private restoreNodeValues(saved: ReadonlyMap<string, ArgumentValue | undefined>): void {
    let rebuild = false;
    for (const [id, original] of this.originalNodeValues) {
      const node = this.nodesById.get(id);
      if (!node) continue;
      const value = saved.has(id) ? saved.get(id) : original;
      const { value: old, ...rest } = node.arguments;
      node.arguments = value === undefined ? rest : { ...rest, value };
      const idx = this.nc.nodeIdToIndex.get(id);
      if (idx === undefined) continue;
      this.writeArg(this.plans[idx], value);
      if (old !== value && this.baked(this.plans[idx])) rebuild = true;
    }
    if (rebuild) this.rebuild();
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

/** A settle's port values, built on first read; reading after the state moves on throws. */
class CompiledCombinationalResult implements CombinationalResult {
  private readonly generation: number;
  readonly metrics = { totalEvals: 0 };

  constructor(private readonly engine: CompiledSimulatorEngine) {
    this.generation = engine.currentGeneration;
  }

  get portValues(): Map<string, BitValue | BusValue> {
    if (this.engine.currentGeneration !== this.generation) {
      throw new Error(
        'CombinationalResult read after the simulation moved on; read it before the next tick or write.',
      );
    }
    return this.engine.getPortValues() as Map<string, BitValue | BusValue>;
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
