/**
 * When the onboarding card shows, and what each choice on it does.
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

/** Long enough for the page's fade-in (150ms) to finish under the card. */
const SHOW_DELAY_MS = 200;

export function useOnboardingCard(ready: boolean, levelId: string, howItWorks: () => void) {
  const [open, setOpen] = useState(false);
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
      track('onboarding_chosen', { level: levelId, choice });
      if (choice === 'how-it-works') howItWorks();
      if (choice === 'level-1') {
        void navigate({ to: '/computer/$levelId', params: { levelId: LEVELS[0].id } });
      }
    },
    [levelId, howItWorks, navigate],
  );

  return { open, choose };
}
