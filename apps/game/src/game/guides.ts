/**
 * The guides that walk a player through a level: level 1's first wires, and
 * the first circuit with ports. A guide is data, its steps and which one the
 * player is on, read from what they've done rather than a Next button, so a
 * wire typed counts the same as one drawn and undoing one steps back.
 * `LevelGuide` draws whichever one a level has.
 */

import type { CircuitIR } from '@simten/core/internal';
import { isFirstLevel, LEVEL_ONE_STEPS, levelOneStep, SUBMIT_HINT } from './onboarding';
import type { Level } from './types';

/** What a step points at: a part of the page, or a node on the canvas by name. */
export type GuideTarget = 'canvas' | 'submit' | 'trail' | { node: string };

export interface GuideStep {
  title: string;
  /** What to do. A blank line starts a paragraph, and `**words**` are bold. */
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
  /** Every circuit the canvas has shown on this visit, opened ones included. */
  visited: ReadonlySet<string>;
  /** Whether they've flipped every switch the level drives. */
  flipped: boolean;
  solved: boolean;
}

export interface Guide {
  steps: readonly GuideStep[];
  /** The step they're on, or null once the level has passed. */
  stepOf: (state: GuideState) => number | null;
}

/** The first circuit with ports, already built: opened, looked at, and tried from the test bench. */
export const COMPONENT_STEPS: readonly GuideStep[] = [
  {
    title: 'Abstraction',
    text: "Now that we've built the basic logic gates, we can start abstracting the complexity into custom components.\n\n**LightsReminder** is a custom component that chimes if the door opens while the lights are on and the ignition is off. This gives the user a simple interface without having to worry about the internals. Double-click on it to see inside.",
    target: 'canvas',
  },
  {
    title: 'Inside LightsReminder',
    text: "Inside are the three gates that make it work, a NOT and two ANDs. From the outside you don't need to know any of this, which is the point. Click TestBench, top right, to go back out.",
    target: 'canvas',
  },
  {
    title: 'Try it',
    text: 'Flip the switches to test it. The chime only comes on with the lights on, the door open and the ignition off.',
    target: 'canvas',
  },
  { title: 'Check your circuit', text: SUBMIT_HINT, target: 'submit' },
];

/** Which step of `COMPONENT_STEPS` the player is on, for `level`. */
export function componentStep(level: Level, state: GuideState): number | null {
  if (state.solved) return null;
  if (state.shown === level.target) return 1;
  if (!state.visited.has(level.target)) return 0;
  return state.flipped ? 3 : 2;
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
