import { ctaClick } from '@simten/shared/analytics';
import type { ReactNode } from 'react';

const DEFAULT_NOTE =
  'A free puzzle game in your browser: you start with one NAND gate and end with a CPU.';

interface GameLevelLinkProps {
  /** Level id on play.simten.dev, e.g. 'full-adder'. */
  level: string;
  /** Where the link sits, for analytics, e.g. 'learn-adders'. */
  location: string;
  /** What the reader will build, e.g. "Build a full adder yourself, from logic gates". */
  children: ReactNode;
  /** One plain line under the link saying what the game is. */
  note?: string;
}

/**
 * A quiet link from a learn page or post to the game level that builds the
 * same thing. Levels open directly, so a newcomer lands on the level itself.
 * A plain anchor in the same tab, like the nav's Play link: it is the game's
 * own subdomain, not somewhere we send people away to.
 */
export function GameLevelLink({
  level,
  location,
  children,
  note = DEFAULT_NOTE,
}: GameLevelLinkProps) {
  return (
    <div className="mt-8 border-l-2 border-blue-500/40 pl-4">
      <a
        href={`https://play.simten.dev/${level}`}
        onClick={ctaClick('game', location)}
        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
      >
        {children} &rarr;
      </a>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{note}</p>
    </div>
  );
}
