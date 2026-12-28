/**
 * A newcomer's first minute: a welcome, and on level 1 a canvas with hints.
 *
 * The page tour used to start on its own a second or two after a level
 * opened. Almost everyone who saw it left within seconds without touching the
 * circuit, and the one recent player who passed skipped it and was wiring nine
 * seconds later. So the front door is now a single welcome, shown once per
 * browser, and level 1 teaches by doing: a hint on the canvas says what to
 * drag next, and each wire dragged shows up in the code beside it. The welcome and the hints share
 * one bar at the bottom of the canvas, so nothing covers the circuit. The tour was
 * later removed: the guided level 1 covers it.
 *
 * The decisions live here, away from React, so they can be tested.
 */

import { LEVELS, levelIndex } from './levels';
import type { OnboardingAnswer } from './storage';
import type { Level } from './types';

/** What the player picked in the welcome. `closed` is its ×. */
export type OnboardingChoice = 'start' | 'level-1' | 'this-level' | 'closed';

/** A button in the welcome. `quiet` is a text link rather than a button. */
export interface WelcomeOption {
  choice: Exclude<OnboardingChoice, 'closed'>;
  label: string;
  style: 'primary' | 'secondary' | 'quiet';
}

export interface Welcome {
  title: string;
  line: string;
  options: WelcomeOption[];
}

/** Whether `levelId` is where the journey starts. */
export function isFirstLevel(levelId: string): boolean {
  return LEVELS[0]?.id === levelId;
}

/** The answer a welcome choice stores: only its × declines the guide. */
export function answerFor(choice: OnboardingChoice): OnboardingAnswer {
  return choice === 'closed' ? 'closed' : 'start';
}

/**
 * What the level page shows: the welcome, the level's guide at `step`, or
 * nothing. The one place that decides it. `step` is null on a level without a
 * guide, once it has passed, or for someone who solved it before. `levelOne`
 * says whether the guide is level 1's.
 */
export function onboardingView(
  answer: OnboardingAnswer | undefined,
  step: number | null,
  levelOne = true,
): 'welcome' | number | null {
  if (answer === undefined) return 'welcome';
  // Declining the welcome, or closing level 1's guide, is about level 1's
  // guide. A later level's guide teaches something new, so it still shows.
  if (answer === 'closed' && levelOne) return null;
  return step;
}

/**
 * The welcome for `level`. Level 1 gets the pitch and a way in; any later level
 * (someone arriving from a link) is told where they are and offered the start.
 */
export function welcomeFor(level: Pick<Level, 'id' | 'title'>): Welcome {
  if (isFirstLevel(level.id)) {
    return {
      title: 'Build a computer in your browser.',
      line: "Let's start by wiring up a NAND gate.",
      options: [{ choice: 'start', label: 'Start building', style: 'primary' }],
    };
  }
  return {
    title: `You're on level ${levelIndex(level.id) + 1}: ${level.title}.`,
    line: 'Simten is a journey from logic gates to a working computer, in your browser. This level gives you the circuits it builds on, ready-made.',
    options: [
      { choice: 'level-1', label: 'Start from level 1', style: 'secondary' },
      { choice: 'this-level', label: 'Try this level', style: 'primary' },
    ],
  };
}

/** Level 1's last step: Submit, with the truth table lit up below it. */
export const SUBMIT_HINT =
  'Press Submit to check your circuit against the truth table, lit up below.';

/** Drops `//` comments, so a wire still commented out in the stub does not count. */
function uncommented(source: string): string {
  return source.replace(/\/\/.*$/gm, '');
}

/** Whether `source` has a wire from `from` into `to`, e.g. `b.out` into `n1.b`. */
function hasWire(source: string, from: string, to: string): boolean {
  const literal = (s: string) => s.replace(/\./g, '\\.');
  return new RegExp(`\\b${literal(from)}\\.to\\([^)]*\\b${literal(to)}\\b`).test(
    uncommented(source),
  );
}

/** Level 1's steps, in order: a title, what to do, and the part of the page it's about. */
export const LEVEL_ONE_STEPS: {
  title: string;
  text: string;
  target: 'canvas' | 'submit';
}[] = [
  {
    title: 'Draw your first wire',
    text: "Drag a wire from b's out port to the NAND's b port.",
    target: 'canvas',
  },
  {
    title: 'Connect the result',
    text: "Now drag one from the NAND's output port to result's in port.",
    target: 'canvas',
  },
  {
    title: 'Test it',
    text: 'Flip both switches on. A NAND gate turns off only when both its inputs are on.',
    target: 'canvas',
  },
  { title: 'Check your circuit', text: SUBMIT_HINT, target: 'submit' },
];

/**
 * Which of level 1's steps the player is on, read from their code (so a wire
 * typed counts the same as one dragged, and removing one steps back), or
 * `null` once it has passed. The stub already wires `a` into the gate.
 */
export function levelOneStep(
  source: string,
  progress: { flipped: boolean; solved: boolean },
): number | null {
  if (progress.solved) return null;
  if (!hasWire(source, 'b.out', 'n1.b')) return 0;
  if (!hasWire(source, 'n1.out', 'result.in')) return 1;
  if (!progress.flipped) return 2;
  return 3;
}

/** The text of the step the player is on, or `null` once level 1 has passed. */
export function levelOneHint(source: string, progress: { flipped: boolean; solved: boolean }) {
  const step = levelOneStep(source, progress);
  return step === null ? null : LEVEL_ONE_STEPS[step].text;
}
