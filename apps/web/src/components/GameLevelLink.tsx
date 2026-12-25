import { ctaClick } from '@simten/shared/analytics';
import type { ReactNode } from 'react';
import { gameUrl } from '@/lib/game-url';

const DEFAULT_NOTE =
  'A free puzzle game in your browser: you start with one NAND gate and end with a CPU.';

interface GameLevelLinkProps {
  /** Level id in the journey, e.g. 'full-adder'. */
  level: string;
  /** What the reader will build, e.g. "Build a full adder yourself, from logic gates". */
  children: ReactNode;
  /** One plain line under the link saying what the game is. */
  note?: string;
}

/**
 * A quiet link from a post to the game level that builds the same thing.
 * Levels open directly, so a newcomer lands on the level itself. Clicks are
 * `cta_clicked` at 'level-link'; the event's own page path says which post.
 * A plain anchor in the same tab, like the nav's Play link: it is the game's
 * own subdomain, not somewhere we send people away to.
 */
export function GameLevelLink({ level, children, note = DEFAULT_NOTE }: GameLevelLinkProps) {
  return (
    <div className="mt-8 border-l-2 border-blue-500/40 pl-4">
      <a
        href={gameUrl(`/computer/${level}`)}
        onClick={ctaClick('game', 'level-link')}
        className="font-medium text-blue-600 hover:underline dark:text-blue-400"
      >
        {children} &rarr;
      </a>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{note}</p>
    </div>
  );
}
