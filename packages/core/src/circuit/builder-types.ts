/**
 * Builder Type System
 *
 * Generic types that enable:
 * - Port name autocomplete in connect() callbacks
 * - Port direction (`.to` only on a source, only sinks as targets)
 * - Typed sim.set() / sim.get()
 *
 * The object config pattern infers all types from a single object literal,
 * so TypeScript resolves everything in one pass — fast at any circuit size.
 */

import type { BitType, BusType, PortType } from '../ir/circuit-ir.js';
import type { StateView } from './behavior.js';

// ============================================================================
// Port types
// ============================================================================

/** Brand keeping SourcePortRef and SinkPortRef disjoint at the type level
 *  even though they share structural fields. Erased at runtime. */
declare const __portDir: unique symbol;

/** A source-direction port reference — values flow OUT of it.
 *  Outer-circuit inputs and inner-node outputs are sources.
 *  Has `.to(...)` to connect downstream into sinks.
 *
 *  NOTE: `.to()` accepts any `SinkPortRef` regardless of `T`. Widths are
 *  checked when the circuit is built, with `bit` counted as `bus(1)`: a
 *  narrower source into a wider sink widens with a warning (e.g. tying a 1-bit
 *  signal into a wider control word), a wider one into a narrower sink is an
 *  error. Once `BusType<W>` carries a literal width (#108), this signature can
 *  tighten to `SinkPortRef<T>[]` for free. */
export interface SourcePortRef<T extends PortType = PortType> {
  /** Direction brand — keeps SourcePortRef and SinkPortRef disjoint at the
   *  type level. Must survive `stripInternal` in the published `.d.ts` or the
   *  empty bundled SinkPortRef becomes structurally assignable from SourcePortRef. */
  readonly [__portDir]: 'source';
  /** Connect this source to one or more sink ports */
  to(...targets: SinkPortRef[]): ConnectionDef;
  /** @internal port path for IR generation */
  readonly _path: { nodeId: string; portName: string };
  /** @internal port type for validation */
  readonly _type: T;
}

/** A sink-direction port reference — values flow INTO it.
 *  Outer-circuit outputs and inner-node inputs are sinks.
 *  Sinks are passive: they appear as `.to(...)` arguments, never as receivers. */
export interface SinkPortRef<T extends PortType = PortType> {
  /** Direction brand — see SourcePortRef. Must survive `stripInternal` so
   *  bundled SinkPortRef stays distinguishable from SourcePortRef. */
  readonly [__portDir]: 'sink';
  /** @internal port path for IR generation */
  readonly _path: { nodeId: string; portName: string };
  /** @internal port type for validation */
  readonly _type: T;
}

/** A connection definition produced by SourcePortRef.to() */
export interface ConnectionDef {
  readonly source: { nodeId: string; portName: string };
  readonly targets: { nodeId: string; portName: string }[];
  readonly portType: PortType;
}

// ============================================================================
// Component shape
// ============================================================================

/** Map of port names to their types */
export type PortMap = Record<string, PortType>;

// ============================================================================
// Connect callback types (generic)
// ============================================================================

/** Resolve a port-map value (PortType or legacy `number` bus-width shorthand)
 *  to a concrete PortType. Single source of truth for port-map normalization;
 *  also re-used by circuit.ts for the public `circuit()` signature. */
type NormalizePort<T> = T extends number ? BusType : T extends PortType ? T : PortType;
export type NormalizePorts<M> = { [K in keyof M]: NormalizePort<M[K]> };

type SourceRefs<M> = { readonly [K in keyof M]: SourcePortRef<NormalizePort<M[K]>> };
type SinkRefs<M> = { readonly [K in keyof M]: SinkPortRef<NormalizePort<M[K]>> };

/**
 * One `nodes` entry: a single component, or an array of them.
 *
 * An array is expanded at build time into `${key}0`, `${key}1`, … so eight
 * NANDs can be declared with `Array.from({ length: 8 }, () => Nand)` instead of
 * eight lines. Arrays are the shape that works because TypeScript *keeps* an
 * array's element type — a dynamically keyed object built with
 * `Object.fromEntries` loses it before `circuit()` ever sees it, so `n[i].a`
 * can autocomplete where `nodes[\`n${i}\`].a` cannot.
 */
export type NodeEntry = Circuit | readonly Circuit[];

/** The connect callback argument — typed from the config's inputs/outputs/nodes.
 *
 * Shape mirrors the config object the user wrote: `{ inputs, outputs, nodes }`.
 * Destructure `nodes` inline (`nodes: { xor1, and1 }`) for terseness on small
 * circuits, or access via `nodes.xor1` for clarity on larger ones.
 *
 * Direction is encoded in the types so that `inputs.a.to(xor1.a, and1.out)`
 * is rejected (and1.out is a source, not a sink) and `xor1.a.to(...)` is
 * rejected (xor1.a is a sink, has no `.to`). See SourcePortRef / SinkPortRef.
 *
 * The conditional on `Nodes[K]` is inlined inside the mapped type so the
 * `infer` substitution happens per-key. Hoisting the conditional out into a
 * named alias causes TS to evaluate the `infer` against `Circuit`'s
 * default generic constraints — yielding an open index signature that made
 * `nodes.xor1.bogusPort` silently typecheck.
 */
export type ConnectContext<
  Ins extends Record<string, PortType | number>,
  Outs extends Record<string, PortType | number>,
  Nodes extends Record<string, NodeEntry>,
> = {
  readonly inputs: SourceRefs<Ins>;
  readonly outputs: SinkRefs<Outs>;
  readonly nodes: {
    // The array case is checked first and its conditional is nested rather
    // than hoisted, for the same reason as below: a named alias would infer
    // against Circuit's defaults and open the refs back up.
    readonly [K in keyof Nodes]: Nodes[K] extends readonly (infer E)[]
      ? E extends Circuit<infer EIns, infer EOuts, infer _ENs>
        ? readonly (SinkRefs<EIns> & SourceRefs<EOuts>)[]
        : never
      : Nodes[K] extends Circuit<infer NIns, infer NOuts, infer _NNs>
        ? SinkRefs<NIns> & SourceRefs<NOuts>
        : never;
  };
};

// ============================================================================
// Eval function types
// ============================================================================

/** Port map → numeric values. What `eval` receives; always numbers. */
export type PortValues<M> = {
  [K in keyof M]: number;
};

/**
 * What `eval` may return: numbers everywhere, booleans on 1-bit ports (they
 * coerce to 1/0 in the typed array, so `{ out: !(a | b) }` is legal).
 *
 * Widened only for `bit`. The exporter emits JS `!` as Verilog `~`, which
 * matches at one bit and diverges above it, so requiring a number on `bus`
 * ports is what keeps that unreachable.
 */
type PortOutputValues<M> = {
  [K in keyof M]: M[K] extends BitType ? number | boolean : number;
};

/**
 * What a `state:` field may hold as authored — number (bit or bus), Map
 * (memory), string (text buffers), or a declarative `reg()` / `mem()`.
 *
 * `boolean` used to be permitted here, for bits. Unlike the boolean widening on
 * `PortOutputValues` — which is a deliberate ergonomic fix, tested in
 * circuit/__tests__/bit-output-booleans.test.ts — this one was incoherent
 * rather than merely redundant: declaring `state: { flag: false }` infers
 * `S = { flag: boolean }`, which forces every `onTick` to keep RETURNING
 * booleans, so the only way to satisfy the type was to store boolean state.
 * Nothing declared one, and `DFlipFlop` was the sole primitive that did it —
 * via its option type, so a grep for literals missed it.
 *
 * The distinction that matters: a boolean *returned from eval* is coerced to
 * 1/0 on the way into the typed array and never stored. A boolean *in state* is
 * stored verbatim.
 *
 * Distinct from the `StateValue` in ../ir/circuit-ir.ts, which is the same
 * concept *after* elaboration into the serialized IR: there, memory is a
 * `MemoryValue` carrying its address/data widths rather than a bare Map, and
 * the declarative forms have already been resolved. circuit() converts this
 * into that. Pairs with the `RegDecl` and `MemDecl` declarations in ./bit-bus.ts.
 */
type StateFieldValue =
  | number
  | Map<number, number>
  | string
  | import('./bit-bus.js').RegDecl
  | import('./bit-bus.js').MemDecl;

/** State shape — plain object where each field is a state value */
export type StateShape = Record<string, StateFieldValue>;

/**
 * The RUNTIME value of a declared state field.
 *
 * `reg(width)` and `mem(depth, width)` are *declarations* — they exist so the
 * Verilog exporter knows the widths. What `eval` reads and `onTick` returns is
 * the value they hold: a number for a reg, a Map for a mem. Without this,
 * `state: { value: reg(8) }` typed `eval`'s `value` as `RegDecl`, so the only
 * way to use it was `value as number` — a cast that does not even compile,
 * because `RegDecl` and `number` do not overlap. Every declarative-state test
 * carried one, and none of them was ever type-checked.
 */
/**
 * A `mem()` field's runtime value: a Map that ALSO supports numeric index get
 * and set, which is how every memory primitive in std actually uses it
 * (`memory[addr]`, `memory[addr] = data_in`). `propagate.ts`'s
 * `wrapMapForOnTick` supplies that with a Proxy, copy-on-write so a read-only
 * ROM costs nothing per tick. Indexed reads return 0 for unset addresses
 * rather than `undefined`, matching the Proxy's `?? 0`.
 */
export type MemoryAccess = Map<number, number> & Record<number, number>;

type ResolvedStateValue<T> = T extends import('./bit-bus.js').RegDecl
  ? number
  : T extends import('./bit-bus.js').MemDecl
    ? MemoryAccess
    : T;

/** State shape as seen by `eval` / `onTick`, with declarations resolved. */
type ResolvedState<S> = { [K in keyof S]: ResolvedStateValue<S[K]> };

/**
 * What `onTick` may RETURN — deliberately looser than what it receives.
 *
 * A `mem()` field arrives as the index-accessible Proxy, but returning a plain
 * `new Map(...)` is equally valid and is what a copy-on-write update naturally
 * produces. `MemoryAccess` is assignable to `Map`, so handing back the received
 * value works too.
 */
type ResolvedStateReturnValue<T> = T extends import('./bit-bus.js').RegDecl
  ? number
  : T extends import('./bit-bus.js').MemDecl
    ? Map<number, number>
    : T;

type ResolvedStateReturn<S> = { [K in keyof S]: ResolvedStateReturnValue<S[K]> };

// ============================================================================
// Component metadata
// ============================================================================

export interface CircuitMeta {
  /** Grouping label for the canvas component picker (e.g. `'logic-gates'`,
   *  `'arithmetic'`, `'sequential'`). Free-form — components with the same
   *  category appear together. */
  category?: string;
  /** Short, one-line description of what the component does. Surfaced in
   *  the canvas component picker as a tooltip. For IDE hover docs, write
   *  JSDoc above the `circuit(...)` declaration — the two have different
   *  consumers (runtime UI vs IDE) and a CI test keeps them in sync. */
  description?: string;
  /** Short visual marker for the canvas (Unicode glyph, emoji, or 1–4
   *  characters). Examples: `'&'` for And, `'+'` for Adder, `'📀'` for ROM. */
  icon?: string;
  /** Free-form tags for search/filter in the component picker. */
  tags?: string[];
  /** Component author (informational; mainly for user-published components). */
  author?: string;
  /** Component version (informational). */
  version?: string;
  /** Key in node.arguments that holds the user-interactive value (Switch, Input) */
  interactiveArg?: string;
  /**
   * Marks this component as a non-synthesizable peripheral (display, console,
   * UART, NIC, segment display). Defaults to `true` when omitted.
   *
   * Two downstream effects:
   * - The synth checker / Verilog emitter treats these as module boundaries,
   *   not logic to transpile.
   * - The sandbox exposes the simulation state of any node on a peripheral's
   *   bus across postMessage — the sim analog of memory-mapped I/O (x86 VGA
   *   at 0xA0000, Game Boy VRAM at 0x8000). A RAM wired to a Screen has its
   *   contents exposed because, in real hardware, the display controller
   *   physically shares that RAM's bus. Internal logic state (registers,
   *   FSMs, pipeline latches) with no connection to any peripheral pin
   *   stays sandbox-internal.
   */
  synthesizable?: boolean;
}

// ============================================================================
// Built component
// ============================================================================

/** Carries a composite's node types, for `CircuitLayout` in `@simten/react`. Type-level only. */
declare const __nodes: unique symbol;

/**
 * A built circuit: what `circuit()` returns, or a factory like `Adder` returns
 * when called. Use it as a node in another circuit, or pass it to `simulate`.
 *
 * Only the name and ports are public. The circuit's insides (its netlist, its
 * behavior, the options it was made with) are Simten's own business and can
 * change in any release.
 */
export interface Circuit<
  Ins extends PortMap = PortMap,
  Outs extends PortMap = PortMap,
  Ns extends Record<string, unknown> = Record<string, unknown>,
> {
  /** The name given to `circuit()`. */
  readonly name: string;
  /** Input ports by name, each a `bit` or `bus(n)`. */
  readonly inputs: Ins;
  /** Output ports by name, each a `bit` or `bus(n)`. */
  readonly outputs: Outs;
  /** The node types of a composite, for type-level helpers to `infer`. Never set at runtime. */
  readonly [__nodes]?: Ns;
}

/** Marks Switch and Input, the components a person at the board can set. Type-level only. */
declare const __control: unique symbol;

/** `C`, marked as a component `set` can write by path. Nothing is added at runtime. */
export type Control<C extends Circuit> = C & { readonly [__control]?: true };

/** Whether a node type is a Switch or an Input. */
type IsControl<T> = typeof __control extends keyof T ? true : false;

/** How many levels of nodes `ControlPaths` looks into. Deeper Switches are reached by a string path. */
type Depth = [never, 0, 1, 2, 3, 4];

/**
 * The paths of the Switch and Input nodes in `Ns`, a composite's node types:
 * `d` at the top, `cpu.kbd` one level down. An array of nodes is expanded as
 * the builder does, `n0`, `n1`, … A primitive's nodes are an open record, which
 * gives nothing.
 */
type ControlPaths<Ns, D extends number = 4> = [D] extends [never]
  ? never
  : string extends keyof Ns
    ? never
    : {
        [K in keyof Ns & string]: Ns[K] extends readonly (infer E)[]
          ?
              | (IsControl<E> extends true ? `${K}${number}` : never)
              | (E extends Circuit<PortMap, PortMap, infer Inner>
                  ? `${K}${number}.${ControlPaths<Inner, Depth[D]>}`
                  : never)
          :
              | (IsControl<Ns[K]> extends true ? K : never)
              | (Ns[K] extends Circuit<PortMap, PortMap, infer Inner>
                  ? `${K}.${ControlPaths<Inner, Depth[D]>}`
                  : never);
      }[keyof Ns & string];

/**
 * What `set` takes for a circuit: its input port names, and the paths of the
 * Switch and Input nodes inside it. A circuit whose type isn't known gives `string`.
 */
export type InputKey<C extends Circuit> =
  C extends Circuit<infer Ins, PortMap, infer Ns>
    ? (keyof Ins & string) | ControlPaths<Ns>
    : string;

// ============================================================================
// Component config (generic)
// ============================================================================

/** Configuration object for circuit() */
export interface CircuitConfig<
  Ins extends Record<string, PortType | number> = Record<string, PortType | number>,
  Outs extends Record<string, PortType | number> = Record<string, PortType | number>,
  Nodes extends Record<string, NodeEntry> = Record<string, NodeEntry>,
  S extends StateShape = StateShape,
> {
  /** Input ports — a map of port names to types (`bit`, `bus(n)`, or a raw
   *  number as shorthand for `bus(n)`). Port names autocomplete inside
   *  `connect`/`eval` callbacks. */
  inputs?: Ins;
  /** Output ports — same shape as `inputs`. */
  outputs?: Outs;
  /** Sub-components used inside this circuit. Map a local name to a
   *  `Circuit` (from the stdlib or another `circuit(...)` call), then
   *  wire them up in `connect`. Parameterized components (e.g. `Register`,
   *  `ROM`, `Constant`) are factories — call them with options to specialize:
   *  `nodes: { reg: Register({ width: 16, value: 100 }) }`. Singletons
   *  (e.g. gates) are used bare: `nodes: { g: And }`.
   *
   *  An entry may also be an array, which is expanded into `${key}0`,
   *  `${key}1`, … — `nodes: { n: Array.from({ length: 8 }, () => Nand) }`
   *  gives `n0`…`n7`, wired in `connect` as `n[i]`. */
  nodes?: Nodes;
  /** Wire sub-nodes and ports together. Receives `{ inputs, outputs, nodes }`
   *  with destructurable port refs and returns an array of connections built
   *  via `port.to(...targets)`. Use this for composite circuits — the
   *  alternative is `eval` for primitives. */
  connect?: (arg: ConnectContext<Ins, Outs, Nodes>) => ConnectionDef[];
  /** Combinational behavior — given input values (and current state), return
   *  output values. Use for primitives (gates, ALUs, decoders) whose output
   *  is a pure function of inputs. Pair with `onTick` for sequential logic. */
  eval?: (inputs: PortValues<Ins> & ResolvedState<S>) => PortOutputValues<Outs>;
  /** Sequential state. Map of named state fields, each a `reg(width)` or
   *  `mem(depth, width)` declaration (for synthesizable Verilog), or a raw
   *  number / Map for simulation-only state. Read inside `eval`, updated by
   *  `onTick`.
   *
   *  A raw number does not say its width, so it is always a 32-bit bus, and a
   *  raw Map is always a memory with 16-bit addresses and 8-bit data. Use
   *  `reg(width)` and `mem(depth, width)` to choose the width.
   *
   *  In a factory, a field's initial value is the one the factory resolved,
   *  defaults included: `({ value = 7 } = {}) => ({ state: { value } })`
   *  starts at 7. */
  state?: S;
  /** Clock-edge state update — given inputs and current state, return the
   *  next state. Runs once per clock tick. Sequential components (registers,
   *  memories, counters) use this in tandem with `state`. */
  onTick?: (inputsAndState: PortValues<Ins> & ResolvedState<S>) => ResolvedStateReturn<S>;
  /**
   * What the canvas shows of this part's state, when that isn't the state
   * itself: `Console` keeps a ring of bytes and shows the text. Runs where the
   * simulation runs, given the state and the node's arguments; never in a tick.
   */
  view?: StateView;
  /** Component metadata — category, description, icon, etc. Used by the
   *  canvas component picker and by tooling. See `CircuitMeta` for fields. */
  meta?: CircuitMeta;
}
