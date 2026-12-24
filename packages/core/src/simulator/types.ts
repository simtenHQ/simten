/**
 * Flat Circuit Types and Simulator Engine Interface
 *
 * These types describe the elaborated (flattened) circuit representation
 * and the pure simulator engine API.
 *
 * Source: second half of src/core/simulator/types.ts (lines 194-420)
 */

import type { Library } from '../circuit/behavior.js';
import type {
  ArgumentValue,
  BitValue,
  BusValue,
  ClockInstance,
  MemoryType,
  PortDescriptor,
  PortInstance,
  PortPath,
  PortType,
} from '../ir/circuit-ir.js';

// Re-export the types that simulator consumers typically need alongside the
// engine interface, so they can import everything from one place.
export type { BitValue, BusValue, CircuitDefinitions } from '../ir/circuit-ir.js';
// Re-export TOP_LEVEL_NODE so consumers can import it from either file.
export { TOP_LEVEL_NODE } from '../ir/circuit-ir.js';

// ============================================================================
// Sequential Port Classification
// ============================================================================

/**
 * Canonical set of sequential (clocked) input port names.
 * These ports break combinational cycles because writes happen on clock edges.
 * Used by both cycle detection (structural.ts) and topological sort (elaboration.ts).
 */
export const SEQUENTIAL_INPUT_PORTS = new Set([
  'd', // DFlipFlop data input
  'data', // Generic data input
  'data_in', // RAM/ROM data input
  'dataA', // DualPortRAM write data A
  'dataB', // DualPortRAM write data B
  'we', // Write enable
  'weA', // DualPortRAM write enable A
  'weB', // DualPortRAM write enable B
]);

// ============================================================================
// Flat Circuit Types
// ============================================================================

/**
 * Precomputed input source for O(1) lookup.
 */
export interface InputSource {
  portName: string;
  sourceNodeId: string;
  sourcePortName: string;
}

/**
 * A flattened node - always a primitive, never a composite.
 */
export interface FlatNode {
  id: string;
  primitiveType: string;
  arguments: Record<string, ArgumentValue>;
  /** This instance's memory sizes, when they were recorded (see `Node.memories`). */
  memories?: Record<string, MemoryType>;
  inputs: PortInstance[];
  outputs: PortInstance[];
  clocks: ClockInstance[];
  dependents: string[];
  inputSources: InputSource[];
}

/**
 * A flattened connection with full hierarchical paths.
 */
export interface FlatConnection {
  id: string;
  source: PortPath;
  target: PortPath;
  portType: PortType;
}

/**
 * Hierarchy metadata for UI visualization.
 */
export interface HierarchyNode {
  path: string;
  componentName: string;
  children: HierarchyNode[];
  primitives: string[];
}

/**
 * The elaborated (flattened) circuit.
 */
export interface FlatCircuit {
  nodes: FlatNode[];
  connections: FlatConnection[];
  hierarchy: HierarchyNode;
  topLevelInputs: PortDescriptor[];
  topLevelOutputs: PortDescriptor[];
  nodeMap: Map<string, FlatNode>;
}

// ============================================================================
// Simulation State Types
// ============================================================================

/**
 * Port value storage using full paths.
 * Key format: "nodeId.portName"
 */
export type FlatPortValueMap = ReadonlyMap<string, BitValue | BusValue>;

/**
 * State value types for sequential components.
 */
export type PrimitiveState = BitValue | BusValue | Map<number, number> | string | undefined;

/**
 * Clock edge detection result.
 */
export type ClockEdge = 'rising' | 'falling' | 'none';

/**
 * Sequential state for flat circuits.
 */
export interface FlatSequentialState {
  currentState: Map<string, PrimitiveState>;
  nextState: Map<string, PrimitiveState>;
  clocks: Map<string, { value: boolean; edge: 'rising' | 'falling' | 'none' }>;
  cycleCount: number;
}

/**
 * Simulation result.
 */
export interface FlatSimulationResult {
  portValues: FlatPortValueMap;
  sequentialState?: FlatSequentialState;
  error?: string;
}

// ============================================================================
// Simulator Engine Interface
// ============================================================================

/**
 * Options for initializing the simulator.
 */
export interface InitOptions {
  /**
   * The circuit definitions and behavior (eval/onTick) this compile runs. Collect
   * them from the circuit tree with `libraryOf`.
   */
  library: Library;
  /** Initial memory data for ROM/RAM components (nodeId -> address -> value) */
  initialMemory?: Map<string, Map<number, number>>;
  /**
   * Which engine runs the circuit. `compiled`, the default, compiles it to
   * WebAssembly (decision 0011). `interpreter` runs each part's JavaScript; it
   * is the reference the compiled engine is tested against, and an off switch.
   */
  engine?: 'interpreter' | 'compiled';
}

/**
 * Result of a single simulation tick.
 */
export interface TickResult {
  portValues: FlatPortValueMap;
  sequentialState: FlatSequentialState;
  metrics: TickMetrics;
}

/**
 * Metrics from a single tick for performance monitoring.
 */
export interface TickMetrics {
  phase1Evals: number;
  phase2Evals: number;
  totalEvals: number;
}

/**
 * Result of combinational simulation (no clock).
 */
export interface CombinationalResult {
  portValues: FlatPortValueMap;
  metrics: { totalEvals: number };
  error?: string;
}

/**
 * Snapshot of simulator state for save/restore.
 */
export interface SimulatorSnapshot {
  portValues: FlatPortValueMap;
  sequentialState: FlatSequentialState;
  cycleCount: number;
  /** Top-level input values at snapshot time. */
  inputs?: FlatPortValueMap;
  /** `value` arguments of the nodes setNode has written (Switch, Input), by node id. */
  nodeValues?: ReadonlyMap<string, ArgumentValue | undefined>;
}

/**
 * Simulator performance metrics.
 */
export interface SimulatorMetrics {
  totalTicks: number;
  totalEvaluations: number;
  avgEvalsPerTick: number;
  nodeCount: number;
}

/**
 * Pure simulator engine interface.
 *
 * This is the main API for the simulator, completely decoupled from
 * browser/UI concerns. Can be used in Node.js, workers, or tests.
 */
export interface SimulatorEngine {
  // Initialization
  initialize(circuit: FlatCircuit, options: InitOptions): void;

  // Driving the circuit
  /** Drive a top-level input port by name. Unknown names throw. */
  setInput(name: string, value: BitValue | BusValue): void;
  /** Write a node by exact dotted path. The engine dispatches on the node's type:
   *  - Input/Switch → sets arguments.value (combinational)
   *  - ROM/RAM/Register/DFlipFlop → sets sequential state
   *  Unknown paths throw; a top-level input name is not a path. */
  setNode(path: string, value: PrimitiveState): void;

  // Simulation
  tick(): TickResult;
  runCombinational(): CombinationalResult;

  // Output access
  /** A node's port value; `nodeId` '' reads the circuit's own port. */
  getOutput(nodeId: string, portName: string): BitValue | BusValue | undefined;
  getPortValues(): ReadonlyMap<string, BitValue | BusValue>;
  /**
   * One port's value by its `getPortValues()` key (`sum`, `ha1.x.out`), without
   * building every port's: what a per-tick reader wants. Undefined for no such port.
   */
  getPortValue(key: string): BitValue | BusValue | undefined;
  getState(): FlatSequentialState | null;
  /** One node's state, without building every node's: what a canvas reads each frame. */
  getNodeState(nodeId: string): PrimitiveState | undefined;

  // State management
  snapshot(): SimulatorSnapshot;
  restore(snapshot: SimulatorSnapshot): void;
  reset(): void;

  // Metrics (for debugging)
  getMetrics(): SimulatorMetrics;
}
