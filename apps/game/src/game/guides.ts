/**
 * The guides that walk a player through a level: level 1's first wires, and
 * the first circuit with ports. A guide is data, its steps and which one the
 * player is on, read from what they've done rather than a Next button, so a
 * wire typed counts the same as one drawn and undoing one steps back.
 * `LevelGuide` draws whichever one a level has.
 */

import { type CircuitIR, TOP_LEVEL_NODE } from '@simten/core/internal';
import { isFirstLevel, LEVEL_ONE_STEPS, levelOneStep, SUBMIT_HINT } from './onboarding';
import type { Level } from './types';

/** What a step points at: a part of the page, or a node on the canvas by name. */
export type GuideTarget = 'canvas' | 'submit' | 'trail' | { node: string };

export interface GuideStep {
  title: string;
  text: string;
  target: GuideTarget;
}

/** What the player has done so far, for working out their step. */
export interface GuideState {
  source: string;
  /** Every circuit the code defines, as last compiled. */
  circuits: readonly CircuitIR[];
  /** The circuit the canvas is showing: the top level, or one opened in it. */
  shown: string | null;
  /** Whether they've flipped every switch the level drives. */
  flipped: boolean;
  solved: boolean;
}

export interface Guide {
  steps: readonly GuideStep[];
  /** The step they're on, or null once the level has passed. */
  stepOf: (state: GuideState) => number | null;
}

/** The first circuit with ports, opened from the test bench it's used in. */
export const COMPONENT_STEPS: readonly GuideStep[] = [
  {
    title: 'A part of your own',
    text: "In older cars, this is what chimed if you opened the door with the lights still on and the key out. You're going to build it from gates, so double-click it to look inside.",
    target: { node: 'reminder' },
  },
  {
    title: 'Build the inside',
    text: "It's empty apart from its ports: lights, door and ignition coming in, and chime going out. An AND checks two things at once, so you'll need a second one for the third, and a NOT turns ignition on into ignition off.",
    target: 'canvas',
  },
  {
    title: 'Go back out',
    text: 'Click TestBench, up here, to go back out.',
    target: 'trail',
  },
  {
    title: 'From the outside',
    text: "From out here your gates are one box, LightsReminder, a part you designed yourself. That's abstraction. Flip the switches to try it.",
    target: 'canvas',
  },
  { title: 'Check your circuit', text: SUBMIT_HINT, target: 'submit' },
];

const isOwnPort = (nodeId: string) => nodeId === '' || nodeId === TOP_LEVEL_NODE;

/** Whether every one of `circuit`'s ports is wired to something inside it. */
export function portsWired(circuit: CircuitIR | undefined): boolean {
  if (!circuit) return false;
  const used = new Set<string>();
  for (const c of circuit.connections) {
    if (isOwnPort(c.source.nodeId)) used.add(c.source.portName);
    if (isOwnPort(c.target.nodeId)) used.add(c.target.portName);
  }
  return [...circuit.inputs, ...circuit.outputs].every((p) => used.has(p.name));
}

/** Which step of `COMPONENT_STEPS` the player is on, for `level`. */
export function componentStep(level: Level, state: GuideState): number | null {
  if (state.solved) return null;
  const inside = state.shown === level.target;
  if (!portsWired(state.circuits.find((c) => c.name === level.target))) return inside ? 1 : 0;
  if (inside) return 2;
  return state.flipped ? 4 : 3;
}

/** The guide `level` opens with, if it has one. */
export function guideFor(level: Level): Guide | null {
  if (isFirstLevel(level.id)) {
    return { steps: LEVEL_ONE_STEPS, stepOf: (state) => levelOneStep(state.source, state) };
  }
  if (level.id === 'making-a-component') {
    return { steps: COMPONENT_STEPS, stepOf: (state) => componentStep(level, state) };
  }
  return null;
}
