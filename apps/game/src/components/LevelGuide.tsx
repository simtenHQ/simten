/**
 * The guide a newcomer gets, drawn with driver.js: the welcome in
 * the middle of the dimmed page, then on level 1 one step at a time (wire b,
 * wire the light, flip the switches, press Submit), the highlight gliding from
 * the canvas up to Submit, with the truth table lit up below it.
 *
 * The three canvas steps are one driver.js step whose text is swapped in place:
 * driver.js fades the card out and in on every step change, which flickers when
 * the highlight isn't moving.
 *
 * It follows the player rather than a Next button: the step comes from their
 * code (`levelOneStep`), so a wire typed counts the same as one dragged, and
 * taking one away steps back. It ends once the level passes or they close it.
 * The highlighted part of the page stays usable, so the canvas can be wired
 * while the rest is dimmed.
 */

import { track } from '@simten/shared/analytics';
import type { Driver, DriveStep } from 'driver.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import {
  isFirstLevel,
  LEVEL_ONE_STEPS,
  levelOneStep,
  type OnboardingChoice,
  type Welcome,
  type WelcomeOption,
} from '../game/onboarding';
import { readProgress } from '../game/storage';
import { Logo } from './Logo';

/** driver.js and its stylesheet, fetched only when the guide is about to show. */
const loadDriver = () =>
  Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]).then(([m]) => m.driver);

/**
 * Level 1's step for the level page, and a callback for when a switch is
 * flipped. Testing counts as done once every switch has been flipped at least
 * once, so the guide doesn't send them to Submit after trying only one.
 */
export function useLevelOneStep(
  levelId: string,
  switches: readonly string[],
  source: string,
  solved: boolean,
) {
  // Someone who solved it on an earlier visit needs no guide.
  const [solvedBefore] = useState(() => levelId in readProgress());
  const [tried, setTried] = useState<ReadonlySet<string>>(() => new Set());
  const onFlip = useCallback(
    (name: string) => setTried((seen) => (seen.has(name) ? seen : new Set(seen).add(name))),
    [],
  );
  const flipped = switches.every((s) => tried.has(s));
  const step =
    isFirstLevel(levelId) && !solvedBefore ? levelOneStep(source, { flipped, solved }) : null;
  return { step, onFlip };
}

const BUTTON: Record<WelcomeOption['style'], string> = {
  primary:
    'rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90',
  secondary:
    'rounded-full border border-border px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent',
  quiet:
    'rounded-sm px-2 py-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
};

function WelcomeCard({
  welcome,
  onChoose,
}: {
  welcome: Welcome;
  onChoose: (choice: OnboardingChoice) => void;
}) {
  return (
    <>
      <Logo size={28} className="mb-5 text-popover-foreground" />
      <h2 className="text-xl font-semibold leading-snug text-popover-foreground">
        {welcome.title}
      </h2>
      <p className="mt-2 text-base leading-relaxed text-muted-foreground">{welcome.line}</p>
      <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
        {[
          ...welcome.options.filter((o) => o.style === 'quiet'),
          ...welcome.options.filter((o) => o.style !== 'quiet'),
        ].map((o) => (
          <button
            key={o.choice}
            type="button"
            onClick={() => onChoose(o.choice)}
            className={BUTTON[o.style]}
          >
            {o.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** Which of level 1's steps are one driver.js step, by where they point. */
const DRIVER_STEP = { canvas: 1, submit: 2 } as const;

/** Writes level 1's `step` into the card on screen, if one is showing. */
function fillCard(step: number) {
  const s = LEVEL_ONE_STEPS[step];
  const card = document.querySelector('.driver-popover');
  if (!card || !s) return;
  const set = (selector: string, text: string) => {
    const el = card.querySelector<HTMLElement>(selector);
    if (el) el.textContent = text;
  };
  set('.driver-popover-title', s.title);
  set('.driver-popover-description', s.text);
  set('.driver-popover-progress-text', `${step + 1} of ${LEVEL_ONE_STEPS.length}`);
}

/**
 * Shows the guide while `ready` (the page has faded in and no dialog is up). `welcome` is the welcome to show first, or null once answered;
 * `step` is level 1's step, or null on other levels and once it has passed.
 */
export function useLevelGuide({
  ready,
  level,
  welcome,
  onChoose,
  step,
}: {
  ready: boolean;
  /** For analytics: which level the guide is on. */
  level: string;
  welcome: Welcome | null;
  onChoose: (choice: OnboardingChoice) => void;
  step: number | null;
}) {
  // Closing a step ends the guide for this visit.
  const [dismissed, setDismissed] = useState(false);
  const guide = useRef<Driver | null>(null);
  const root = useRef<Root | null>(null);
  // The welcome card renders from these, so a choice always reads the latest.
  const latest = useRef({ welcome, onChoose, step, level });
  latest.current = { welcome, onChoose, step, level };

  // driver.js step 0 is the welcome, then the canvas, then Submit.
  const want = !ready
    ? null
    : welcome
      ? 0
      : step !== null && !dismissed
        ? DRIVER_STEP[LEVEL_ONE_STEPS[step].target]
        : null;

  // Each step shown counts once, so the funnel shows where players stop.
  const counted = useRef<number | null>(null);
  useEffect(() => {
    if (want === null || want === 0 || step === null || counted.current === step) return;
    counted.current = step;
    track('guide_step', { level, step: step + 1 });
  }, [want, step, level]);

  // Moving between steps on the canvas changes only the words, in place.
  useEffect(() => {
    if (step === null || !guide.current?.isActive() || guide.current.getActiveIndex() !== want)
      return;
    fillCard(step);
    // New words can change the card's height; keep it in place beside the canvas.
    guide.current.refresh();
  }, [step, want]);

  useEffect(() => {
    if (want === null) {
      guide.current?.destroy();
      return;
    }
    const go = (g: Driver) => {
      if (!g.isActive()) g.drive(want);
      else if (g.getActiveIndex() !== want) g.moveTo(want);
    };
    if (guide.current) {
      go(guide.current);
      return;
    }
    let cancelled = false;
    void loadDriver().then((driver) => {
      if (cancelled) return;
      const unmount = () => {
        root.current?.unmount();
        root.current = null;
      };
      const welcomeStep: DriveStep = {
        popover: {
          title: '',
          description: ' ',
          popoverClass: 'simten-tour simten-tour-wide',
          showButtons: ['close'],
          // driver.js takes text or HTML, so the card's buttons are mounted
          // into it as React, then re-measured so the card stays centred.
          onPopoverRender: (popover) => {
            unmount();
            const card = latest.current.welcome;
            if (!card) return;
            popover.description.style.display = 'block';
            root.current = createRoot(popover.description);
            flushSync(() =>
              root.current?.render(
                <WelcomeCard welcome={card} onChoose={(c) => latest.current.onChoose(c)} />,
              ),
            );
            requestAnimationFrame(() => g.refresh());
          },
        },
        onDeselected: unmount,
      };
      // Filled from the current step as it renders, so it's never a step behind.
      const SIDE = { canvas: 'left', submit: 'bottom' } as const;
      const levelStep = (target: 'canvas' | 'submit'): DriveStep => ({
        element: `[data-tour="${target}"]`,
        popover: {
          title: ' ',
          description: ' ',
          side: SIDE[target],
          align: 'start',
          // No Next: it moves on by itself as they wire, test and submit.
          showButtons: ['close'],
          showProgress: true,
          onPopoverRender: () => {
            const current = latest.current.step;
            if (current !== null) fillCard(current);
          },
        },
      });
      const steps: DriveStep[] = [welcomeStep, levelStep('canvas'), levelStep('submit')];
      const g = driver({
        steps,
        popoverClass: 'simten-tour',
        overlayOpacity: 0.55,
        stagePadding: 6,
        stageRadius: 8,
        // Only the × ends it. A stray click or an arrow key shouldn't.
        overlayClickBehavior: 'none',
        allowKeyboardControl: false,
        onDestroyStarted: () => {
          const { welcome, onChoose, step, level } = latest.current;
          if (g.getActiveIndex() === 0 && welcome) onChoose('closed');
          else {
            setDismissed(true);
            if (step !== null) track('guide_closed', { level, step: step + 1 });
          }
          g.destroy();
        },
        onDestroyed: unmount,
      });
      guide.current = g;
      go(g);
    });
    return () => {
      cancelled = true;
    };
  }, [want]);

  // Leaving the page takes the guide with it.
  useEffect(
    () => () => {
      guide.current?.destroy();
      root.current?.unmount();
    },
    [],
  );
}
