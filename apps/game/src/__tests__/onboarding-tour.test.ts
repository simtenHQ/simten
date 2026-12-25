// @vitest-environment jsdom

/**
 * The page tour no longer starts by itself: a newcomer gets the welcome and
 * the level 1 guide instead, and the tour runs only when asked for, from
 * "What is this?". driver.js is replaced so the test can see whether it ran.
 */

import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const drive = vi.fn();
vi.mock('driver.js', () => ({
  driver: () => ({
    drive,
    destroy: vi.fn(),
    refresh: vi.fn(),
    getConfig: () => ({ steps: [] }),
    isLastStep: () => false,
    getActiveIndex: () => 0,
  }),
}));
vi.mock('driver.js/dist/driver.css', () => ({}));

const { useOnboardingTour } = await import('../components/OnboardingTour');

beforeEach(() => {
  window.localStorage.clear();
  drive.mockClear();
});
afterEach(cleanup);

describe('useOnboardingTour', () => {
  it('does not start for a newcomer who has not asked for it', async () => {
    const { result } = renderHook(() => useOnboardingTour(true, 0, 'nand'));
    expect(result.current).toBe(false);
    // Longer than the tour's own pause before it shows.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(drive).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
  });

  it('runs when asked for', async () => {
    const { result, rerender } = renderHook(
      ({ replays }) => useOnboardingTour(true, replays, 'nand'),
      {
        initialProps: { replays: 0 },
      },
    );
    rerender({ replays: 1 });
    expect(result.current).toBe(true);
    await waitFor(() => expect(drive).toHaveBeenCalledTimes(1));
  });
});
