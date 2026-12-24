import { describe, expect, it } from 'vitest';
import { movedTo } from '../redirects';

describe('movedTo', () => {
  it('sends the old NAND-to-6502 address to the post', () => {
    expect(movedTo('/blog/building-a-cpu')).toBe('/blog/from-nand-to-6502');
  });

  it('leaves everything else alone', () => {
    for (const path of ['/', '/blog', '/blog/from-nand-to-6502', '/blog/building-a-cpu/x']) {
      expect(movedTo(path), path).toBeNull();
    }
  });
});
