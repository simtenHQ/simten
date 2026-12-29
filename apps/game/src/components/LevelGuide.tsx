/**
 * The guide a newcomer gets, drawn with driver.js: the welcome in the middle
 * of the dimmed page, then a level's guide one step at a time (`guides.ts`),
 * the highlight gliding between the parts of the page each step is about. On
 * level 1 that's wire b, wire the light, flip the switches, press Submit.
 *
 * Steps in a row about the same part of the page are one driver.js step whose
 * text is swapped in place: driver.js fades the card out and in on every step
 * change, which flickers when the highlight isn't moving.
 *
 * It follows the player rather than a Next button: the step comes from what
 * they've done (`Guide.stepOf`), so a wire typed counts the same as one
 * dragged, and taking one away steps back. It ends once the level passes or
 * they close it. The highlighted part of the page stays usable, so the canvas
 * can be wired while the rest is dimmed.
 */

import { track } from '@simten/shared/analytics';
import type { Driver, DriveStep } from 'driver.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { Guide, GuideState, GuideStep, GuideTarget } from '../game/guides';
import type { OnboardingChoice, Welcome, WelcomeOption } from '../game/onboarding';
import { blocksOf, type Span } from '../game/rich-text';
import { readProgress } from '../game/storage';
import { Logo } from './Logo';

/** driver.js and its stylesheet, fetched only when the guide is about to show. */
const loadDriver = () =>
  Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]).then(([m]) => m.driver);

/**
 * The step of `guide` the player is on, and a callback for when a switch is
 * flipped. Testing counts as done once every switch has been flipped at least
 * once, so the guide doesn't send them to Submit after trying only one.
 */
export function useGuideStep(
  guide: Guide | null,
  levelId: string,
  switches: readonly string[],
  state: Omit<GuideState, 'flipped'>,
) {
  // Someone who solved it on an earlier visit needs no guide.
  const [solvedBefore] = useState(() => levelId in readProgress());
  const [tried, setTried] = useState<ReadonlySet<string>>(() => new Set());
  const onFlip = useCallback(
    (name: string) => setTried((seen) => (seen.has(name) ? seen : new Set(seen).add(name))),
    [],
  );
  const flipped = switches.every((s) => tried.has(s));
  const step = guide && !solvedBefore ? guide.stepOf({ ...state, flipped }) : null;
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

const sameTarget = (a: GuideTarget, b: GuideTarget) =>
  typeof a === 'string' || typeof b === 'string' ? a === b : a.node === b.node;

/**
 * Each step's driver.js step, after the welcome at 0: a new one wherever the
 * target changes, so steps in a row about one part of the page share it.
 */
function stationsOf(steps: readonly GuideStep[]): { targets: GuideTarget[]; at: number[] } {
  const targets: GuideTarget[] = [];
  const at = steps.map((s) => {
    const last = targets.at(-1);
    if (!last || !sameTarget(last, s.target)) targets.push(s.target);
    return targets.length;
  });
  return { targets, at };
}

/** Where each target is on the page, and which side of it the card goes. */
function placeOf(target: GuideTarget): { element: string; side: 'left' | 'bottom' } {
  if (typeof target !== 'string') {
    return {
      element: `[data-tour="canvas"] .react-flow__node[data-id="${target.node}"]`,
      side: 'bottom',
    };
  }
  if (target === 'trail') return { element: '[data-trail]', side: 'bottom' };
  return { element: `[data-tour="${target}"]`, side: target === 'submit' ? 'bottom' : 'left' };
}

/** Writes `steps[step]` into the card on screen, if one is showing. */
function fillCard(steps: readonly GuideStep[], step: number) {
  const s = steps[step];
  const card = document.querySelector('.driver-popover');
  if (!card || !s) return;
  const set = (selector: string, text: string) => {
    const el = card.querySelector<HTMLElement>(selector);
    if (el) el.textContent = text;
  };
  set('.driver-popover-title', s.title);
  const description = card.querySelector<HTMLElement>('.driver-popover-description');
  if (description) description.replaceChildren(...nodesOf(s.text));
  set('.driver-popover-progress-text', `${step + 1} of ${steps.length}`);
}

/**
 * A step's text as nodes: bold where it says, and numbered lines as a list.
 * Built as elements, never as HTML, so nothing in the text is read as markup.
 */
function nodesOf(text: string): Node[] {
  return blocksOf(text).map((block) => {
    if (block.kind === 'text') return spanNodes(block.spans);
    const list = document.createElement('ol');
    for (const item of block.items) {
      const li = document.createElement('li');
      li.append(spanNodes(item));
      list.append(li);
    }
    return list;
  });
}

function spanNodes(spans: readonly Span[]): DocumentFragment {
  const out = document.createDocumentFragment();
  for (const span of spans) {
    if (!span.bold) {
      out.append(span.text);
      continue;
    }
    const strong = document.createElement('strong');
    strong.className = 'font-semibold text-popover-foreground';
    strong.textContent = span.text;
    out.append(strong);
  }
  return out;
}

/**
 * Shows the guide while `ready` (the page has faded in and no dialog is up).
 * `welcome` is the welcome to show first, or null once answered; `step` is
 * the step of `steps` the player is on, or null with no guide or once it has
 * passed.
 */
export function useLevelGuide({
  ready,
  level,
  welcome,
  onChoose,
  onClose,
  steps,
  step,
}: {
  ready: boolean;
  /** For analytics: which level the guide is on. */
  level: string;
  welcome: Welcome | null;
  onChoose: (choice: OnboardingChoice) => void;
  /** The guide's ×, on a step after the welcome. */
  onClose: () => void;
  steps: readonly GuideStep[];
  step: number | null;
}) {
  const guide = useRef<Driver | null>(null);
  const root = useRef<Root | null>(null);
  // The welcome card renders from these, so a choice always reads the latest.
  const latest = useRef({ welcome, onChoose, onClose, step, level, steps });
  latest.current = { welcome, onChoose, onClose, step, level, steps };

  // driver.js step 0 is the welcome, then one for each part of the page in turn.
  const stations = stationsOf(steps);
  const want = !ready ? null : welcome ? 0 : step !== null ? (stations.at[step] ?? null) : null;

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
    fillCard(latest.current.steps, step);
    // New words can change the card's height; keep it in place beside the canvas.
    guide.current.refresh();
  }, [step, want]);

  // driver.js takes the guide down at once, with no way out but a cut; a
  // guide that ends because the player moved on fades first.
  const fading = useRef<Animation[]>([]);
  useEffect(() => {
    if (want === null) {
      const g = guide.current;
      if (!g?.isActive() || fading.current.length > 0) return;
      const parts = [...document.querySelectorAll('.driver-overlay, .driver-popover')];
      if (parts.length === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        g.destroy();
        return;
      }
      const animations = parts.map((el) =>
        el.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 200,
          easing: 'ease-out',
          fill: 'forwards',
        }),
      );
      fading.current = animations;
      Promise.all(animations.map((a) => a.finished)).then(
        () => {
          if (fading.current !== animations) return;
          fading.current = [];
          g.destroy();
        },
        // Cancelled: shown again before it was gone.
        () => {},
      );
      return;
    }
    // Wanted again before the fade ended: it stays.
    for (const a of fading.current.splice(0)) a.cancel();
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
      const levelStep = (target: GuideTarget): DriveStep => ({
        element: placeOf(target).element,
        popover: {
          title: ' ',
          description: ' ',
          side: placeOf(target).side,
          align: 'start',
          // No Next: it moves on by itself as they wire, test and submit.
          showButtons: ['close'],
          showProgress: true,
          onPopoverRender: () => {
            const current = latest.current.step;
            if (current !== null) fillCard(latest.current.steps, current);
          },
        },
      });
      const drive: DriveStep[] = [
        welcomeStep,
        ...stationsOf(latest.current.steps).targets.map(levelStep),
      ];
      const g = driver({
        steps: drive,
        popoverClass: 'simten-tour',
        overlayOpacity: 0.55,
        stagePadding: 6,
        stageRadius: 8,
        // Only the × ends it. A stray click or an arrow key shouldn't.
        overlayClickBehavior: 'none',
        allowKeyboardControl: false,
        onDestroyStarted: () => {
          const { welcome, onChoose, onClose, step, level } = latest.current;
          if (g.getActiveIndex() === 0 && welcome) onChoose('closed');
          else {
            if (step !== null) track('guide_closed', { level, step: step + 1 });
            onClose();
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
