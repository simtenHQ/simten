/**
 * The level page's simulation, with its clock controls recorded.
 *
 * Returns the same simulation with the clock actions wrapped, for
 * `ClockControls` only: the victory run drives the same simulation and is not
 * the player's doing, so it keeps the plain actions. Changing level, leaving,
 * or closing the tab sends any burst still waiting.
 */

import type { UseSimulationResult } from '@simten/react';
import { track } from '@simten/shared/analytics';
import { useEffect, useMemo, useRef } from 'react';
import { createClockTracker } from './clock-tracking';

export function useTrackedClock(
  simulation: UseSimulationResult,
  level: string,
): UseSimulationResult {
  const latest = useRef(simulation);
  latest.current = simulation;

  const tracker = useMemo(
    () =>
      createClockTracker({
        level,
        cycle: () => latest.current.state.cycle,
        send: (event, properties, leaving) => track(event, properties, { leaving }),
      }),
    [level],
  );

  useEffect(() => {
    const onPageHide = () => tracker.flush(true);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      tracker.flush();
    };
  }, [tracker]);

  const { actions } = simulation;
  const wrapped = useMemo(
    () => ({
      ...actions,
      tick: (count?: number) => {
        tracker.stepped();
        return actions.tick(count);
      },
      run: (speed?: number) => {
        const { isRunning, speed: current } = latest.current.state;
        tracker.played(speed ?? current, isRunning);
        return actions.run(speed);
      },
      pause: () => {
        tracker.paused();
        return actions.pause();
      },
      reset: () => {
        tracker.reset();
        return actions.reset();
      },
      stepBack: () => {
        tracker.rewound();
        return actions.stepBack();
      },
      stepForward: () => {
        tracker.rewound();
        return actions.stepForward();
      },
      seek: (index: number) => {
        tracker.rewound();
        return actions.seek(index);
      },
    }),
    [actions, tracker],
  );

  return useMemo(
    () => ({ state: simulation.state, actions: wrapped }),
    [simulation.state, wrapped],
  );
}
