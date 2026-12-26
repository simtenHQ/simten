/**
 * The welcome's timing and answers. What shows is `onboardingView`'s call.
 *
 * Shown once per browser, a beat after `ready` so it lands on a page that has
 * finished fading in. Its answer is kept: Start building (or either button on
 * a later level) means show level 1's guide; × on it, or on the guide, means
 * no guide, for good.
 */

import { track } from '@simten/shared/analytics';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { LEVELS } from './levels';
import { answerFor, type OnboardingChoice } from './onboarding';
import { type OnboardingAnswer, readOnboarding, writeOnboarding } from './storage';

/** Long enough for the page's fade-in (150ms) to finish first. */
const SHOW_DELAY_MS = 200;

export function useWelcome(ready: boolean, levelId: string) {
  const [answer, setAnswer] = useState<OnboardingAnswer | undefined>(readOnboarding);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready || answer !== undefined) return;
    const timer = window.setTimeout(() => {
      setOpen(true);
      track('onboarding_shown', { level: levelId });
    }, SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready, levelId, answer]);

  const keep = useCallback((next: OnboardingAnswer) => {
    writeOnboarding(next);
    setAnswer(next);
    setOpen(false);
  }, []);

  const choose = useCallback(
    (choice: OnboardingChoice) => {
      keep(answerFor(choice));
      track('onboarding_chosen', { level: levelId, choice });
      if (choice === 'level-1') {
        void navigate({ to: '/computer/$levelId', params: { levelId: LEVELS[0].id } });
      }
    },
    [keep, levelId, navigate],
  );

  /** The guide's own ×. */
  const closeGuide = useCallback(() => keep('closed'), [keep]);

  return { answer, open, choose, closeGuide };
}
