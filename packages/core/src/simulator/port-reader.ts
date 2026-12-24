/**
 * One port's value, read without building the whole port map.
 *
 * `getPortValues()` builds a map of every port in the flattened circuit, which
 * is what the canvas wants. A caller reading one or two values every tick (a
 * testbench, an audio sample, a trace) paid for the whole map each time: on a
 * small circuit that was ~98% of the cost of a tick. A `PortReader` works out
 * once, per key, where that key's value lives, and then reads only that slot.
 *
 * It must give exactly what the map gives for every key, so it follows the
 * map's own rules in the map's own order (see `toFlatPortValueMap` and
 * `propagateToTopLevelOutputs`), later rules winning:
 *
 *   1. A top-level input's stored value, keyed by name.
 *   2. Any indexed port: an output (or a top-level input) reads its own slot,
 *      an input reads the output that drives it, 0 when nothing does. A slot
 *      not yet written reads as 0.
 *   3. A top-level output reads the slot wired to it, as stored.
 *
 * Equivalence with the map is tested on every bundled example, every port,
 * every tick, on both engines (`__tests__/port-reader.test.ts`).
 */

import type { BitValue, BusValue } from '../ir/circuit-ir.js';
import type { NumericCircuit } from './numeric-types.js';
import type { NumericPortValues } from './numeric-values.js';
import { TOP_LEVEL_NODE } from './types.js';

/** Where a key's value lives. */
type Route =
  /** A slot, read as 0 until it has been written. */
  | { kind: 'slot'; index: number }
  /** A slot read as stored: how a top-level output reads the port wired to it. */
  | { kind: 'wired'; index: number }
  /** An input with nothing driving it. */
  | { kind: 'zero' }
  /** A top-level input with no slot of its own. */
  | { kind: 'input'; name: string }
  | { kind: 'none' };

const NONE: Route = { kind: 'none' };
const ZERO: Route = { kind: 'zero' };

export class PortReader {
  private readonly routes = new Map<string, Route>();
  private wiredOutputs: Map<string, number> | null = null;

  constructor(private readonly circuit: NumericCircuit) {}

  /** `key`'s value as `getPortValues().get(key)` would give it; undefined for no such port. */
  read(
    key: string,
    values: NumericPortValues,
    topLevelInputs: ReadonlyMap<string, BitValue | BusValue>,
  ): number | undefined {
    let route = this.routes.get(key);
    if (route === undefined) {
      route = this.routeOf(key, topLevelInputs);
      this.routes.set(key, route);
    }
    switch (route.kind) {
      case 'slot':
        return values.initialized[route.index] !== 0 ? values.values[route.index] : 0;
      case 'wired':
        return values.values[route.index];
      case 'zero':
        return 0;
      case 'input':
        return topLevelInputs.get(route.name);
      case 'none':
        return undefined;
    }
  }

  private routeOf(key: string, topLevelInputs: ReadonlyMap<string, BitValue | BusValue>): Route {
    const wired = this.wired().get(key);
    if (wired !== undefined) return { kind: 'wired', index: wired };
    const c = this.circuit;
    const index = c.portKeyToIndex.get(key);
    if (index !== undefined && index < c.portCount) {
      if (c.portIsOutput[index] === 1) return { kind: 'slot', index };
      const source = c.inputSourcePort[index];
      return source >= 0 ? { kind: 'slot', index: source } : ZERO;
    }
    return topLevelInputs.has(key) ? { kind: 'input', name: key } : NONE;
  }

  /** Each top-level output's driving slot; the last connection wins, as in the map. */
  private wired(): Map<string, number> {
    if (this.wiredOutputs) return this.wiredOutputs;
    const wired = new Map<string, number>();
    const c = this.circuit;
    for (const conn of c.flatCircuit.connections) {
      if (conn.target.nodeId !== TOP_LEVEL_NODE && conn.target.nodeId !== '') continue;
      const fromTop = conn.source.nodeId === TOP_LEVEL_NODE || conn.source.nodeId === '';
      const sourceKey = fromTop
        ? conn.source.portName
        : `${conn.source.nodeId}.${conn.source.portName}`;
      const index = c.portKeyToIndex.get(sourceKey);
      if (index !== undefined) wired.set(conn.target.portName, index);
    }
    this.wiredOutputs = wired;
    return wired;
  }
}
