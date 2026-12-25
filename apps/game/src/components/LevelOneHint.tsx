/**
 * Level 1's hints, on the canvas: one short line saying what to do next.
 *
 * Learn by doing rather than by reading a tour. The line follows the player
 * (wire b, wire the light, flip the switches, press Submit; see
 * `levelOneHint`) and goes once the level has passed. Other levels get none.
 */

import { useCallback, useState } from 'react';
import { isFirstLevel, levelOneHint } from '../game/onboarding';
import { readProgress } from '../game/storage';

/** The hint for the level page, and a callback for when a switch is flipped. */
export function useLevelOneHint(levelId: string, source: string, solved: boolean) {
  // Someone who solved it on an earlier visit needs no hints.
  const [solvedBefore] = useState(() => levelId in readProgress());
  const [flipped, setFlipped] = useState(false);
  const onFlip = useCallback(() => setFlipped(true), []);
  const hint =
    isFirstLevel(levelId) && !solvedBefore ? levelOneHint(source, { flipped, solved }) : null;
  return { hint, onFlip };
}

export function LevelOneHint({ hint }: { hint: string | null }) {
  if (!hint) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-6 z-10 flex justify-center px-4">
      <p
        role="status"
        className="rounded-full border border-border bg-background/95 px-4 py-2 text-sm text-foreground shadow-sm"
      >
        {hint}
      </p>
    </div>
  );
}
