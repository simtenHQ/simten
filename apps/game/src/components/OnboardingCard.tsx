/**
 * The front door: one small card over the level, shown once per browser.
 *
 * It replaced the page tour as the thing a newcomer meets first (see
 * `game/onboarding.ts` for why). The copy and the choices come from
 * `onboardingCard`; this only draws them. The backdrop is light so the circuit
 * stays readable behind it.
 */

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@simten/shared/primitives/dialog';
import { useRef } from 'react';
import { type CardOption, type OnboardingChoice, onboardingCard } from '../game/onboarding';
import type { Level } from '../game/types';

const STYLES: Record<CardOption['style'], string> = {
  primary:
    'rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90',
  secondary:
    'rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent',
  quiet:
    'px-1 py-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
};

export function OnboardingCard({
  level,
  open,
  onChoose,
}: {
  level: Pick<Level, 'id' | 'title'>;
  open: boolean;
  onChoose: (choice: OnboardingChoice) => void;
}) {
  const card = onboardingCard(level);
  // Focus lands on the main way in, not on the quiet link that comes first.
  const primary = useRef<HTMLButtonElement>(null);
  // The quiet link sits apart, on the left; the buttons on the right.
  const quiet = card.options.filter((o) => o.style === 'quiet');
  const buttons = card.options.filter((o) => o.style !== 'quiet');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onChoose('closed')}>
      {/* `hidden md:grid` as in `LevelIntro`: the portal escapes <DesktopOnly>. */}
      <DialogContent
        className="hidden gap-0 md:grid sm:max-w-md"
        overlayClassName="bg-black/20"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          primary.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="pr-6 text-xl leading-tight">{card.title}</DialogTitle>
        </DialogHeader>
        <DialogDescription className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {card.line}
        </DialogDescription>
        <div className="mt-6 flex items-center gap-2">
          {quiet.map((o) => (
            <button
              key={o.choice}
              type="button"
              onClick={() => onChoose(o.choice)}
              className={STYLES[o.style]}
            >
              {o.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            {buttons.map((o) => (
              <button
                key={o.choice}
                ref={o.style === 'primary' ? primary : undefined}
                type="button"
                onClick={() => onChoose(o.choice)}
                className={STYLES[o.style]}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
