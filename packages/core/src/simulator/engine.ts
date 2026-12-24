/**
 * The default simulator engine and the factories that build one.
 *
 * `DefaultSimulatorEngine` implements `SimulatorEngine` with typed arrays and
 * numeric indices in the hot loop.
 */

import type { ArgumentValue, BitValue, BusValue } from '../ir/circuit-ir.js';
import { getDefaultValue } from '../ir/circuit-ir.js';
import {
  compileForSimulation,
  createNumericSequentialState,
  toFlatSequentialState,
} from './compile-circuit.js';
import { CompiledSimulatorEngine } from './compiled/compiled-engine.js';
import { NumericEventQueue } from './numeric-event-queue.js';
// Numeric simulator imports
import type { NumericCircuit, NumericSequentialState } from './numeric-types.js';
import type { NumericPortValues } from './numeric-values.js';
import { createNumericPortValues } from './numeric-values.js';
import { PortReader } from './port-reader.js';
import {
  commitSequentialState,
  fromFlatPortValueMap,
  propagate,
  propagateToTopLevelOutputs,
  seedAllNodes,
  seedInitialQueue,
  seedStateOutputNodes,
  toFlatPortValueMap,
  updateSequentialStates,
} from './propagate.js';
import { initializeFlatSequentialState } from './sequential-init.js';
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
} from './types.js';

/**
 * Simulator engine implementation.
 *
 * Uses typed arrays and numeric indices in the hot loop for speed.
 * Implements the SimulatorEngine interface from types/simulator.ts.
 */
class DefaultSimulatorEngine implements SimulatorEngine {
  private flatCircuit: FlatCircuit | null = null;
  private options: InitOptions | null = null;

  // Compiled numeric circuit (computed once during initialization)
  private numericCircuit: NumericCircuit | null = null;

  // Numeric state (fast internal representation)
  private numericSeqState: NumericSequentialState | null = null;
  private numericValues: NumericPortValues | null = null;
  private eventQueue: NumericEventQueue | null = null;

  // Top-level input values (for API compatibility)
  private topLevelInputs: Map<string, BitValue | BusValue> = new Map();

  // Nodes whose `value` argument setNode has written (Switch, Input), with the
  // value each had before the first write. snapshot()/restore() carry these so
  // a rewind puts the switches back too.
  private originalNodeValues: Map<string, ArgumentValue | undefined> = new Map();
  private nodesById: Map<string, FlatNode> = new Map();

  // The string-keyed views of the numeric state, built on first read. A tick
  // drops them rather than rebuilding them, since most ticks are never read.
  private cachedFlatSeqState: FlatSequentialState | null = null;
  private cachedPortValues: Map<string, BitValue | BusValue> | null = null;
  private portReader: PortReader | null = null;
  // The numeric values have propagated since the last input or state write.
  private settled = false;
  // Bumped whenever the state moves, so a TickResult read late can tell.
  private generation = 0;

  // Metrics
  private totalTicks = 0;
  private totalEvaluations = 0;

  initialize(circuit: FlatCircuit, options: InitOptions): void {
    this.flatCircuit = circuit;
    this.options = options;

    // Compile circuit to numeric representation
    this.numericCircuit = compileForSimulation(circuit, options.library);
    this.portReader = new PortReader(this.numericCircuit);

    // Initialize flat sequential state (memory data loaded later via setNode)
    const flatSeqState = initializeFlatSequentialState(circuit, options.library.definitions);

    // Convert to numeric sequential state
    this.numericSeqState = createNumericSequentialState(this.numericCircuit, flatSeqState);

    // Create numeric port values
    this.numericValues = createNumericPortValues(this.numericCircuit.portCount);

    // Create event queue
    this.eventQueue = new NumericEventQueue(this.numericCircuit.nodeCount);

    // Initialize top-level inputs
    this.topLevelInputs = new Map();
    this.originalNodeValues = new Map();
    this.nodesById = new Map(circuit.nodes.map((n) => [n.id, n]));
    for (const input of circuit.topLevelInputs) {
      this.topLevelInputs.set(input.name, getDefaultValue(input.portType));
    }

    this.settleFromScratch();

    this.totalTicks = 0;
    this.totalEvaluations = 0;
    this.invalidate();
  }

  /**
   * The first propagate after compile or reset. The usual seeds go first, so
   * every loop they reach settles exactly as it always has; then every node
   * runs once more. A settled node recomputes the same outputs and wakes
   * nothing, so this only reaches the nodes the seeds never did: a loop of
   * gates fed only by itself.
   */
  private settleFromScratch(): void {
    const { numericCircuit: circuit, eventQueue: queue, numericValues: values } = this;
    if (!circuit || !queue || !values) return;
    const state = this.numericSeqState ?? undefined;
    queue.clear();
    seedInitialQueue(circuit, queue);
    propagate(circuit, queue, values, state, this.topLevelInputs);
    seedAllNodes(circuit, queue);
    propagate(circuit, queue, values, state, this.topLevelInputs);
  }

  setInput(name: string, value: BitValue | BusValue): void {
    if (!this.flatCircuit) return;
    if (!this.topLevelInputs.has(name)) {
      throw new Error(unknownInputMessage(name, this.topLevelInputs));
    }
    this.topLevelInputs.set(name, value);
    this.invalidate();
  }

  setNode(path: string, value: PrimitiveState): void {
    if (!this.flatCircuit || !this.numericCircuit) return;

    const node = this.nodesById.get(path);
    if (!node) throw new Error(unknownNodeMessage(path, this.flatCircuit));
    if (value instanceof Map && !this.hasMemory(node)) {
      throw new Error(`setNode: '${path}' has no memory to load contents into.`);
    }

    // If it has sequential state (ROM, RAM, Register, DFlipFlop) → write state
    const idx = this.numericCircuit.nodeIdToIndex.get(node.id);
    if (
      idx !== undefined &&
      this.numericSeqState &&
      this.numericSeqState.currentState[idx] !== undefined
    ) {
      this.numericSeqState.currentState[idx] = value;
      this.invalidate();

      // Persist memory data so reset() preserves it (like flashing ROM)
      if (value instanceof Map && this.options) {
        if (!this.options.initialMemory) {
          this.options.initialMemory = new Map();
        }
        this.options.initialMemory.set(node.id, value as Map<number, number>);
      }
      return;
    }

    // Otherwise → write arguments (Switch, Input). `PrimitiveState` excludes
    // boolean, so callers pass 0/1; there is no coercion here on purpose.
    if (typeof value === 'number' || typeof value === 'string') {
      if (!this.originalNodeValues.has(node.id)) {
        this.originalNodeValues.set(node.id, node.arguments.value);
      }
      node.arguments = { ...node.arguments, value };
      this.invalidate();
    }
  }

  /** Whether `node` has a memory state block, so memory contents can load into it. */
  private hasMemory(node: FlatNode): boolean {
    const component = this.options?.library.definitions.resolveCircuit(node.primitiveType);
    return component?.state.some((block) => block.stateType.kind === 'memory') ?? false;
  }

  tick(): TickResult {
    if (!this.numericCircuit || !this.numericSeqState || !this.numericValues || !this.eventQueue) {
      throw new Error('Simulator not initialized');
    }

    // Phase 1: Combinational evaluation from current (pre-edge) register state
    this.eventQueue.clear();
    seedInitialQueue(this.numericCircuit, this.eventQueue);

    const phase1Evals = propagate(
      this.numericCircuit,
      this.eventQueue,
      this.numericValues,
      this.numericSeqState,
      this.topLevelInputs,
    );

    // Phase 2: Capture sequential inputs and compute next state
    updateSequentialStates(
      this.numericCircuit,
      this.numericValues,
      this.numericSeqState,
      this.eventQueue,
    );

    // Phase 3: Commit state (registers update)
    commitSequentialState(this.numericSeqState);

    // Phase 4: Full propagation with committed (post-edge) state
    this.eventQueue.clear();
    seedStateOutputNodes(this.numericCircuit, this.eventQueue);

    const phase2Evals = propagate(
      this.numericCircuit,
      this.eventQueue,
      this.numericValues,
      this.numericSeqState,
      this.topLevelInputs,
    );

    // ── Observable snapshot: post-commit (Phase 4) ──
    //
    // Each tick() = one completed clock cycle. Reads reflect the settled state
    // AFTER the clock edge, equivalent to Verilog: @(posedge clk); #1;
    //   counter starts at 0 → tick() → counter is now 1
    //
    // The string-keyed snapshot is built only if something reads it: a run of
    // ticks reads at most the last one.
    this.invalidate();
    this.settled = true;

    const totalEvals = phase1Evals + phase2Evals;
    this.totalTicks++;
    this.totalEvaluations += totalEvals;

    return this.tickResult({ phase1Evals, phase2Evals, totalEvals });
  }

  /** The values a tick left, read on demand; reading after the state moves on throws. */
  private tickResult(metrics: TickResult['metrics']): TickResult {
    const engine = this;
    const generation = this.generation;
    const current = () => {
      if (engine.generation !== generation) {
        throw new Error(
          'TickResult read after the simulation moved on; read it before the next tick or write.',
        );
      }
    };
    return {
      get portValues() {
        current();
        return engine.getPortValues();
      },
      get sequentialState() {
        current();
        const state = engine.getState();
        if (!state) throw new Error('Simulator not initialized');
        return state;
      },
      metrics,
    };
  }

  /** The state moved: drop both views and mark the values unsettled. */
  private invalidate(): void {
    this.cachedPortValues = null;
    this.cachedFlatSeqState = null;
    this.settled = false;
    this.generation++;
  }

  runCombinational(): CombinationalResult {
    if (!this.numericCircuit || !this.numericValues || !this.eventQueue) {
      throw new Error('Simulator not initialized');
    }

    // Nothing changed since last propagation.
    if (this.settled) return this.combinationalResult();

    this.eventQueue.clear();
    seedInitialQueue(this.numericCircuit, this.eventQueue);

    try {
      propagate(
        this.numericCircuit,
        this.eventQueue,
        this.numericValues,
        this.numericSeqState ?? undefined,
        this.topLevelInputs,
      );
    } catch (e) {
      const portValues = toFlatPortValueMap(
        this.numericCircuit,
        this.numericValues,
        this.topLevelInputs,
      );
      return {
        portValues,
        metrics: { totalEvals: 0 },
        error: e instanceof Error ? e.message : 'Unknown error',
      };
    }

    this.settled = true;
    // The map is built only if someone reads it: most settles are followed by
    // a read of one or two ports, or none.
    return this.combinationalResult();
  }

  getOutput(nodeId: string, portName: string): BitValue | BusValue | undefined {
    if (!this.numericCircuit || !this.numericValues) return undefined;

    return this.getPortValue(nodeId === '' ? portName : `${nodeId}.${portName}`);
  }

  getPortValue(key: string): BitValue | BusValue | undefined {
    if (!this.portReader || !this.numericValues) return undefined;
    return this.portReader.read(key, this.numericValues, this.topLevelInputs);
  }

  /** A settle's result whose port map is built on first read; reading after the state moves on throws. */
  private combinationalResult(): CombinationalResult {
    const engine = this;
    const generation = this.generation;
    return {
      get portValues() {
        if (engine.generation !== generation) {
          throw new Error(
            'CombinationalResult read after the simulation moved on; read it before the next tick or write.',
          );
        }
        return engine.getPortValues();
      },
      metrics: { totalEvals: 0 },
    };
  }

  getPortValues(): ReadonlyMap<string, BitValue | BusValue> {
    if (!this.numericCircuit || !this.numericValues) return new Map();

    if (!this.cachedPortValues) {
      this.cachedPortValues = toFlatPortValueMap(
        this.numericCircuit,
        this.numericValues,
        this.topLevelInputs,
      );
      propagateToTopLevelOutputs(this.numericCircuit, this.numericValues, this.cachedPortValues);
    }

    return this.cachedPortValues;
  }

  getState(): FlatSequentialState | null {
    if (!this.numericCircuit || !this.numericSeqState) return null;

    if (!this.cachedFlatSeqState) {
      this.cachedFlatSeqState = toFlatSequentialState(this.numericCircuit, this.numericSeqState);
    }

    return this.cachedFlatSeqState;
  }

  getNodeState(nodeId: string): PrimitiveState | undefined {
    return this.getState()?.currentState.get(nodeId);
  }

  snapshot(): SimulatorSnapshot {
    if (!this.numericSeqState || !this.numericCircuit || !this.numericValues) {
      throw new Error('No sequential state to snapshot');
    }

    const portValues = toFlatPortValueMap(
      this.numericCircuit,
      this.numericValues,
      this.topLevelInputs,
    );
    propagateToTopLevelOutputs(this.numericCircuit, this.numericValues, portValues);
    const seqState = toFlatSequentialState(this.numericCircuit, this.numericSeqState);

    const nodeValues = new Map<string, ArgumentValue | undefined>();
    for (const id of this.originalNodeValues.keys()) {
      nodeValues.set(id, this.nodesById.get(id)?.arguments.value);
    }

    return {
      portValues,
      sequentialState: seqState,
      cycleCount: this.numericSeqState.cycleCount,
      inputs: new Map(this.topLevelInputs),
      nodeValues,
    };
  }

  restore(snapshot: SimulatorSnapshot): void {
    if (!this.numericCircuit || !this.numericValues) return;

    // Restore what drives the circuit from outside: top-level inputs and the
    // values setNode wrote into Switch/Input arguments.
    if (snapshot.inputs) {
      for (const [key, value] of snapshot.inputs) {
        if (this.topLevelInputs.has(key)) this.topLevelInputs.set(key, value);
      }
    }
    if (snapshot.nodeValues) this.restoreNodeValues(snapshot.nodeValues);

    // Restore sequential state
    this.numericSeqState = createNumericSequentialState(
      this.numericCircuit,
      snapshot.sequentialState,
    );

    // Restore port values
    fromFlatPortValueMap(this.numericCircuit, this.numericValues, snapshot.portValues);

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
    }
  }

  reset(): void {
    if (!this.flatCircuit || !this.options || !this.numericCircuit) return;

    // Re-initialize flat sequential state
    const flatSeqState = initializeFlatSequentialState(
      this.flatCircuit,
      this.options.library.definitions,
      this.options.initialMemory,
    );

    // Convert to numeric
    this.numericSeqState = createNumericSequentialState(this.numericCircuit, flatSeqState);

    // Reset port values
    this.numericValues = createNumericPortValues(this.numericCircuit.portCount);

    this.settleFromScratch();

    this.totalTicks = 0;
    this.totalEvaluations = 0;
    this.invalidate();
  }

  getMetrics(): SimulatorMetrics {
    return {
      totalTicks: this.totalTicks,
      totalEvaluations: this.totalEvaluations,
      avgEvalsPerTick: this.totalTicks > 0 ? this.totalEvaluations / this.totalTicks : 0,
      nodeCount: this.flatCircuit?.nodes.length ?? 0,
    };
  }
}

/**
 * Create a new simulator engine instance.
 *
 * Uses a numeric simulator with typed arrays for optimal performance.
 *
 * **Behavior:** the engine runs the behavior in `options.library` and nothing
 * else. Every primitive type in the flattened circuit needs an entry there;
 * `libraryOf` collects the library for a built circuit tree. A primitive
 * with no entry throws on its first dispatch, naming it.
 *
 * @param circuit - The flattened circuit to simulate
 * @param options - Initialization options
 * @returns A new simulator engine instance
 */
export function createEngine(circuit: FlatCircuit, options: InitOptions): SimulatorEngine {
  const engine: SimulatorEngine =
    options.engine === 'interpreter' ? new DefaultSimulatorEngine() : new CompiledSimulatorEngine();
  engine.initialize(circuit, options);
  return engine;
}

/** The error for a `setInput` name that isn't a top-level input. Names the inputs there are. */
function unknownInputMessage(name: string, topLevelInputs: ReadonlyMap<string, unknown>): string {
  const inputs = [...topLevelInputs.keys()];
  return `setInput: "${name}" is not a top-level input. Inputs: ${inputs.length > 0 ? inputs.join(', ') : '(none)'}.`;
}

/**
 * The error for a `setNode` path that isn't a node. Names the nodes the path
 * is a suffix of, since a short name for a nested node is the usual mistake.
 */
export function unknownNodeMessage(path: string, circuit: FlatCircuit): string {
  const nested = circuit.nodes.filter((n) => n.id.endsWith(`.${path}`)).map((n) => n.id);
  let message = `setNode: "${path}" is not a node path.`;
  if (nested.length > 0) message += ` Nodes ending in "${path}": ${nested.slice(0, 5).join(', ')}.`;
  return message;
}
