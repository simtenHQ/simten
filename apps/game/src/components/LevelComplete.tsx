/**
 * The moment a level is finished.
 *
 * Deliberately arrives *after* the victory run, not instead of it. The run
 * (switches flipping, lamp following the truth table) is the proof; this is the
 * receipt. Opening a dialog over a circuit still demonstrating itself would
 * step on the better of the two.
 *
 * Dismissible on purpose. `par` only means something if you can close this, go
 * back, and try to beat it, so the X, Escape and a click outside all return to
 * the circuit. That exit is not a button, though: it competes with the next
 * level for attention, and the next level is what almost everyone wants.
 */

import { ctaClick } from '@simten/shared/analytics';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@simten/shared/primitives/dialog';
import { Link } from '@tanstack/react-router';
import { ALL_GATES, gatesGainedAfter, LEVELS } from '../game/levels';
import { DISCORD_URL } from '../game/paths';
import type { Level } from '../game/types';
import { BoldText } from './BoldText';
import { DiscordMark } from './DiscordLink';
import { GitHubMark } from './GitHubLink';

interface LevelCompleteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  level: Level;
  /** The level after this one, or undefined at the end of the campaign. */
  next: Level | undefined;
}

export function LevelComplete({ open, onOpenChange, level, next }: LevelCompleteProps) {
  /**
   * What the next level lets you use that this one did not, and the full set it
   * joins.
   *
   * Both derived, so the card can only ever name something the grader accepts
   * and the editor offers; a hardcoded "unlocked!" would be a promise the game
   * does not keep.
   */
  const unlocked = gatesGainedAfter(level, next);
  const owned = next?.allowed ?? level.allowed;
  const gained = unlocked.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 sm:max-w-lg">
        <DialogHeader className="space-y-2">
          {/* Fixed text, not the level name. `{level.title} solved` reads
              "NOT SOLVED" on the NOT level and "AND SOLVED" on the next one:
              the titles are gate names, so appending a past participle turns
              half of them into a denial of the thing that just happened. */}
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
            {next ? 'Level complete' : 'Game complete'}
          </p>
          <DialogTitle className="text-2xl leading-tight">{level.outro.headline}</DialogTitle>
        </DialogHeader>

        {/* The body doubles as the dialog's accessible description. Radix warns
            when a DialogContent has none, and this is the text that describes
            it, since a separate sr-only line would say the same thing twice. */}
        <DialogDescription className="mt-4 text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
          <BoldText text={level.outro.body} />
        </DialogDescription>
        {level.outro.proof && (
          <dl className="mt-3 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 text-sm">
            {level.outro.proof.map((step) => (
              <div key={step.expr} className="contents">
                <dt className="font-mono text-[13px] text-foreground">{step.expr}</dt>
                <dd className="text-muted-foreground">{step.why}</dd>
              </div>
            ))}
          </dl>
        )}

        {/* What you leave with, as things rather than a sentence about things.
            The row grows by one on each of the first seven levels, so the
            reward is watching the set fill up, which a line of prose saying
            "Xor unlocked" cannot do.

            Only when a gate actually changed hands. Levels that add none used
            to show `level.target` here to keep every card the same shape, which
            meant printing "You built Toggle1", a variable name, and no answer
            to a question anyone was asking. A missing block is better than a
            block with nothing in it. */}
        {gained && (
          <div className="mt-5">
            <p className="mb-2 text-[11px] uppercase tracking-wider text-muted-foreground">
              Your gates
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {ALL_GATES.map((name) => {
                const isNew = unlocked.includes(name);
                const isOwned = owned.includes(name);
                return (
                  <li
                    key={name}
                    // Green means "yours", so every earned gate is green and the
                    // row reads as a collection filling up. The newest is the
                    // filled one: same hue, more of it. A second accent colour
                    // was tried and read as a warning rather than a reward,
                    // which is what amber means everywhere else in a UI.
                    //
                    // Locked gates are dashed and dimmed. The contrast floor
                    // does not apply to them (WCAG exempts inactive components,
                    // and these are not actionable), but they stay readable on
                    // purpose: wanting `Xor` before you have it is the reason to
                    // show the whole row rather than just what you own.
                    className={
                      isNew
                        ? 'motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-300 rounded border border-emerald-700 bg-emerald-700 px-2 py-1 font-mono text-xs font-medium text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-emerald-950'
                        : isOwned
                          ? 'rounded border border-emerald-600/40 bg-emerald-500/10 px-2 py-1 font-mono text-xs font-medium text-emerald-600 dark:text-emerald-400'
                          : 'rounded border border-dashed border-border px-2 py-1 font-mono text-xs text-muted-foreground opacity-60'
                    }
                  >
                    {name}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {!next && <WhatYouBuilt />}
        {!next && <StayInTouch />}

        {/* One action. Going back to the circuit to beat par is still there,
            the dialog closes on its X, on Escape and on a click outside, but
            it does not need a button competing with the only thing most people
            want at this point, which is the next level. */}
        <DialogFooter className="mt-6 gap-2">
          {next ? (
            <Link
              to="/computer/$levelId"
              params={{ levelId: next.id }}
              className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground no-underline"
            >
              Next: {next.title} →
            </Link>
          ) : (
            <>
              {/* End of the campaign, and the highest-intent moment the game
                  gets. Sending them back to a map of levels they have already
                  solved wastes it. `/circuit` opens on the example catalog:
                  Snake, a RISC-V computer, npm output baked into a ROM, so the
                  next thing they see is the range, and they pick. */}
              <a
                href="https://simten.dev/circuit"
                className="rounded-md border border-border px-4 py-2 text-sm font-semibold text-foreground no-underline"
              >
                More demos →
              </a>
              {/* The computer they built is right behind the card. Looking
                  inside it, down to the gates, is the payoff of the whole
                  game, so it is the main action here. */}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                Look inside your CPU
              </button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The end of the game says what it added up to: every level, from the first
 * gate to a computer running its own program, and that all of it can still be
 * opened, down to the gates it was made from.
 */
function WhatYouBuilt() {
  return (
    <div className="mt-5 rounded-md border border-emerald-600/40 bg-emerald-500/10 p-4">
      <p className="text-[11px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
        What you built
      </p>
      <p className="mt-2 text-sm leading-relaxed text-foreground">
        {LEVELS.length} levels, from one NAND gate to a computer that runs its own program.
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Close this and double-click any part of your CPU to open it. The ALU, the registers, the
        counter: each one opens all the way down to the gates you wired at the start.
      </p>
    </div>
  );
}

const STAY_LINK =
  'inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground no-underline transition-colors hover:bg-muted';

/**
 * The end of the campaign is the one moment a player has run out of levels, so
 * it is where asking them to keep in touch costs nothing: a star helps the next
 * player find the game, and Discord is where new levels get announced.
 */
function StayInTouch() {
  return (
    <div className="mt-5 rounded-md border border-border p-4">
      <p className="text-sm leading-relaxed text-muted-foreground">
        That's the whole game for now. Next come levels where you program this computer, then give
        it more memory and a screen. New levels are announced on the Discord first, and a star on
        GitHub helps other people find Simten.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href="https://github.com/simtenHQ/simten"
          target="_blank"
          rel="noopener noreferrer"
          onClick={ctaClick('github', 'campaign-complete')}
          className={STAY_LINK}
        >
          <GitHubMark />
          Star on GitHub
        </a>
        <a
          href={DISCORD_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={ctaClick('discord', 'campaign-complete')}
          className={STAY_LINK}
        >
          <DiscordMark />
          Join the Discord
        </a>
      </div>
    </div>
  );
}
