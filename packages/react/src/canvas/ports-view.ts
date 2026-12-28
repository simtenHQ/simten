/**
 * A circuit's own ports, drawn (#531).
 *
 * The simulation runs the circuit itself. A composite with ports is drawn
 * from the inside, the way the drill-down draws one: its nodes and wires, with
 * a control on each input port (a Switch for a bit, a number Input for a bus)
 * and an indicator on each output (a lamp, or a display for a bus), so it can
 * be wired and edited like a circuit without ports. Every port is drawn, used
 * or not, so there is a pin to wire it from.
 *
 * Each control and indicator is tagged with its port (`port`) and set by it
 * (`path`), so it reads the session's own value for the port, `a`, and a
 * click on `a` is `set({ a: 1 })`. A wire to or from one is a wire on the
 * circuit's own port (`ownEnd`).
 *
 * A primitive has no inside to draw, so it's drawn as one box between its
 * controls and indicators. The box is the session's top level (`path: ''`),
 * so double-clicking it opens the primitive's reference build. Its id is
 * `circuit`, the key a layout places it by. A circuit with no ports is drawn
 * as it is.
 */

import {
  type CircuitDefinitions,
  type CircuitIR,
  createDefinitions,
  internalsOf,
} from '@simten/core/internal';
import { HexDisplay, Input, Led, Switch } from '@simten/core/std';
import { createDrillDownViewCircuit } from './drill-down-view';
import type { DrawnCircuit, DrawnNode } from './types';
import type { WireEnd } from './wiring';

/** The box's node id, and the layout key that places it. */
const BOX = 'circuit';

/** Whether the canvas draws `circuit` with its ports around it. */
export const hasPorts = (circuit: CircuitIR) =>
  circuit.inputs.length > 0 || circuit.outputs.length > 0;

/** The circuit as drawn: a composite from the inside, a primitive as one box. */
export function portsView(circuit: CircuitIR): DrawnCircuit {
  return circuit.implementation.kind === 'primitive'
    ? primitiveView(circuit)
    : createDrillDownViewCircuit(circuit, { atTop: true });
}

/**
 * One end of a wire drawn on `drawn`, as code names it: a pin on a port's
 * control or indicator is the circuit's own port (`node: ''`), and any other
 * pin is the node's own.
 */
export function ownEnd(drawn: DrawnCircuit, end: WireEnd): WireEnd {
  const port = drawn.nodes.find((n) => n.id === end.node)?.port;
  return port === undefined ? end : { node: '', port };
}

/** Whether the node with this id on `drawn` is the circuit's own, rather than a port's. */
export const isOwnNode = (drawn: DrawnCircuit, id: string) =>
  drawn.nodes.some((n) => n.id === id && n.port === undefined);

/** A primitive: its controls, itself as one box, its indicators. */
function primitiveView(circuit: CircuitIR): DrawnCircuit {
  const nodes: DrawnNode[] = [
    {
      id: BOX,
      path: '',
      // The name alone: the node shows its title only when it differs from the component.
      label: circuit.name,
      componentRef: circuit.name,
      arguments: {},
      inputs: circuit.inputs.map((p) => ({
        id: `${BOX}.${p.name}`,
        name: p.name,
        portType: p.portType,
      })),
      outputs: circuit.outputs.map((p) => ({
        id: `${BOX}.${p.name}`,
        name: p.name,
        portType: p.portType,
      })),
      clocks: circuit.clocks.map((c) => ({ id: `${BOX}.${c.name}`, name: c.name })),
    },
  ];
  const connections: CircuitIR['connections'] = [];
  let id = 0;

  for (const input of circuit.inputs) {
    const bit = input.portType.kind === 'bit';
    nodes.push({
      id: input.name,
      port: input.name,
      label: input.name,
      componentRef: bit ? 'Switch' : 'Input',
      arguments: input.portType.kind === 'bus' ? { width: input.portType.width } : {},
      inputs: [],
      outputs: [{ id: `${input.name}.out`, name: 'out', portType: input.portType }],
      clocks: [],
    });
    connections.push({
      id: `c${id++}`,
      source: { nodeId: input.name, portName: 'out' },
      target: { nodeId: BOX, portName: input.name },
      portType: input.portType,
    });
  }

  for (const output of circuit.outputs) {
    const bit = output.portType.kind === 'bit';
    nodes.push({
      id: output.name,
      port: output.name,
      label: output.name,
      componentRef: bit ? 'Led' : 'HexDisplay',
      arguments: output.portType.kind === 'bus' ? { width: output.portType.width } : {},
      inputs: [{ id: `${output.name}.in`, name: 'in', portType: output.portType }],
      outputs: [],
      clocks: [],
    });
    connections.push({
      id: `c${id++}`,
      source: { nodeId: BOX, portName: output.name },
      target: { nodeId: output.name, portName: 'in' },
      portType: output.portType,
    });
  }

  return {
    version: 1,
    name: `${circuit.name}Demo`,
    inputs: [],
    outputs: [],
    clocks: [],
    state: [],
    nodes,
    connections,
    implementation: { kind: 'composite' },
    metadata: { description: `${circuit.name} with its ports drawn` },
  };
}

/** The controls and indicators the drawing adds, built once. */
let portCircuits: CircuitDefinitions | null = null;

/** `definitions`, plus the controls and indicators the drawing adds. */
export function withPortCircuits(definitions: CircuitDefinitions): CircuitDefinitions {
  portCircuits ??= createDefinitions(
    [Switch, Led, Input(), HexDisplay()].map((c) => internalsOf(c).ir),
  );
  return createDefinitions([], definitions, portCircuits);
}
