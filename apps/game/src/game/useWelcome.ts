/**
 * When the welcome shows in the canvas bar, and what each choice in it does.
 *
 * Shown once per browser (`shouldShowOnboarding`), a beat after `ready` so it
 * lands on a page that has finished fading in. Any answer, closing it
 * included, counts as seen.
 */

import { track } from '@simten/shared/analytics';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { LEVELS } from './levels';
import { type OnboardingChoice, shouldShowOnboarding } from './onboarding';
import { markOnboarded } from './storage';

/** Long enough for the page's fade-in (150ms) to finish first. */
const SHOW_DELAY_MS = 200;

export function useWelcome(ready: boolean, levelId: string) {
  const [open, setOpen] = useState(false);
  // True from the start for a newcomer, so the hints wait for the welcome
  // rather than showing first and being replaced by it a moment later.
  const [pending, setPending] = useState(() => shouldShowOnboarding());
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready || !shouldShowOnboarding()) return;
    const timer = window.setTimeout(() => {
      setOpen(true);
      track('onboarding_shown', { level: levelId });
    }, SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready, levelId]);

  const choose = useCallback(
    (choice: OnboardingChoice) => {
      markOnboarded();
      setOpen(false);
      setPending(false);
      track('onboarding_chosen', { level: levelId, choice });
      if (choice === 'level-1') {
        void navigate({ to: '/computer/$levelId', params: { levelId: LEVELS[0].id } });
      }
    },
    [levelId, navigate],
  );

  return { open, pending, choose };
}
