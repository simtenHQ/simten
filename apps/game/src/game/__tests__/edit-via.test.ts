import { describe, expect, it } from 'vitest';
import { editVia } from '../edit-via';

const change = { fromCanvas: false, pasting: false, undoing: false };

describe('editVia', () => {
  it('calls a change written by the canvas a canvas edit, pasted or not', () => {
    expect(editVia({ ...change, fromCanvas: true })).toBe('canvas');
    expect(editVia({ ...change, fromCanvas: true, pasting: true })).toBe('canvas');
  });

  it('tells pasting from typing', () => {
    expect(editVia({ ...change, pasting: true })).toBe('pasted');
    expect(editVia(change)).toBe('typed');
  });

  it("doesn't count undo or redo as a change", () => {
    expect(editVia({ ...change, undoing: true })).toBeNull();
    expect(editVia({ ...change, fromCanvas: true, undoing: true })).toBeNull();
  });
});
