/**
 * The guides that walk a player through a level: level 1's first wires, and
 * the first circuit with ports. A guide is data, its steps and which one the
 * player is on, read from what they've done rather than a Next button, so a
 * wire typed counts the same as one drawn and undoing one steps back.
 * `LevelGuide` draws whichever one a level has.
 */

import type { CircuitIR } from '@simten/core/internal';
import { isFirstLevel, LEVEL_ONE_STEPS, levelOneStep } from './onboarding';
import type { Level } from './types';

/** What a step points at: a part of the page, or a node on the canvas by name. */
export type GuideTarget = 'canvas' | 'submit' | 'trail' | { node: string };

export interface GuideStep {
  title: string;
  /**
   * What to do. A blank line starts a paragraph, `**words**` are bold, and
   * lines starting `1. `, `2. ` and so on are a numbered list.
   */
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

/** The first circuit with ports, already built: opened, looked at and tried inside; going back out ends it. */
export const COMPONENT_STEPS: readonly GuideStep[] = [
  {
    title: 'Abstraction',
    text:
      'The canvas shows a test circuit, **TestBench**: three switches and a light, with **LightsReminder** as one node between them.\n\n' +
      "LightsReminder is a circuit inside a circuit. It works out when a car should sound its warning chime: when you open the door with the headlights on and the engine off. TestBench only sees its ports, not what's inside.\n\n" +
      '**Double-click LightsReminder** to look inside.',
    target: 'canvas',
  },
  {
    title: 'Inside LightsReminder',
    text:
      '1. Turn **lights** on\n2. Turn **door** on\n3. Watch **chime** light up\n\n' +
      "Switches in here are just for trying it. They don't change the circuit outside.\n\n" +
      'Click **TestBench** to go back, then hit **Submit**.',
    target: 'canvas',
  },
];

/** Which step of `COMPONENT_STEPS` the player is on, for `level`. */
export function componentStep(level: Level, state: GuideState): number | null {
  if (state.solved) return null;
  if (state.shown === level.target) return 1;
  // Back out of it, the guide is done: its last step said how to submit.
  return state.visited.has(level.target) ? null : 0;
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
