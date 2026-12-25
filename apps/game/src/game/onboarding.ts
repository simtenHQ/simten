/**
 * A newcomer's first minute: one card, and on level 1 a canvas with hints.
 *
 * The page tour used to start on its own a second or two after a level
 * opened. Almost everyone who saw it left within seconds without touching the
 * circuit, and the one recent player who passed skipped it and was wiring nine
 * seconds later. So the front door is now a single card, shown once per
 * browser, and level 1 teaches by doing: the code starts folded away and a
 * hint on the canvas says what to drag next. The tour is still there, behind
 * "How it works" and "What is this?".
 *
 * The decisions live here, away from React, so they can be tested.
 */

import { LEVELS, levelIndex } from './levels';
import { hasOpenedCode, isOnboarded, readProgress } from './storage';
import type { Level } from './types';

/** What the player picked on the card. `closed` is the ×, Escape or a click outside. */
export type OnboardingChoice = 'start' | 'level-1' | 'this-level' | 'how-it-works' | 'closed';

/** A button on the card. `quiet` is a text link rather than a button. */
export interface CardOption {
  choice: Exclude<OnboardingChoice, 'closed'>;
  label: string;
  style: 'primary' | 'secondary' | 'quiet';
}

export interface OnboardingCard {
  title: string;
  line: string;
  options: CardOption[];
}

const HOW_IT_WORKS: CardOption = { choice: 'how-it-works', label: 'How it works', style: 'quiet' };

/** Whether `levelId` is where the journey starts. */
export function isFirstLevel(levelId: string): boolean {
  return LEVELS[0]?.id === levelId;
}

/** Whether the card is still to be shown in this browser. Anyone who saw the old tour or welcome has been onboarded. */
export function shouldShowOnboarding(): boolean {
  return !isOnboarded();
}

/**
 * The card for `level`. Level 1 gets the pitch and a way in; any later level
 * (someone arriving from a link) is told where they are and offered the start.
 */
export function onboardingCard(level: Pick<Level, 'id' | 'title'>): OnboardingCard {
  if (isFirstLevel(level.id)) {
    return {
      title: 'Build a computer in your browser.',
      line: 'Level 1: wire up your first gate.',
      options: [{ choice: 'start', label: 'Start building', style: 'primary' }, HOW_IT_WORKS],
    };
  }
  return {
    title: `You're on level ${levelIndex(level.id) + 1}: ${level.title}.`,
    line: 'Simten is a journey from logic gates to a working computer, in your browser. This level gives you the circuits it builds on, ready-made.',
    options: [
      { choice: 'level-1', label: 'Start from level 1', style: 'secondary' },
      { choice: 'this-level', label: 'Try this level', style: 'primary' },
      HOW_IT_WORKS,
    ],
  };
}

/**
 * Whether the code panel opens folded to a strip. Only on level 1, and only
 * until the player has opened it once or solved the level (a returning player
 * from before this change has seen the code already).
 */
export function codeStartsCollapsed(levelId: string): boolean {
  if (!isFirstLevel(levelId)) return false;
  return !hasOpenedCode() && !(levelId in readProgress());
}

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

/**
 * Level 1's hint on the canvas: the next thing to do, or `null` once it has
 * passed. The stub already wires `a` into the gate; `b` and the light are left
 * for the player.
 */
export function levelOneHint(source: string, progress: { flipped: boolean; solved: boolean }) {
  if (progress.solved) return null;
  if (!hasWire(source, 'b.out', 'n1.b'))
    return "Drag a wire from b's output to the gate's b input.";
  if (!hasWire(source, 'n1.out', 'result.in'))
    return "Now drag a wire from the gate's output to the light.";
  if (!progress.flipped)
    return 'Now flip the switches: the light should go off only when both are on.';
  return 'When it works, press Submit.';
}
