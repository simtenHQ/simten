import { it } from 'vitest';

/**
 * Tests that run whole frames, or long stretches of PPU dots, through the
 * board. Each takes 7 to 70 seconds here and several times that on a CI
 * runner, about 450 s between them against 4 s for everything else, so they
 * only run with `SLOW=1`: `pnpm test:slow` locally, and in CI the nes-slow
 * workflow, on changes to nes/ or core and nightly.
 */
export const RUN_SLOW = process.env.SLOW === '1';

/** `it`, run only with `SLOW=1`. Skipped (and reported as skipped) otherwise. */
export const itSlow = it.runIf(RUN_SLOW);
