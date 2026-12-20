import { describe, expect, it } from 'vitest';
import { formatSpeed } from '../ClockControls';

describe('formatSpeed', () => {
  it('fits a speed from one tick to ten million in the bar', () => {
    expect(
      [1, 950, 1000, 1500, 12_345, 999_499, 999_500, 2_500_000, 10_000_000].map(formatSpeed),
    ).toEqual(['1', '950', '1k', '1.5k', '12k', '999k', '1M', '2.5M', '10M']);
  });
});
