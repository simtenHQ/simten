// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CodeEditorHandle } from '../CodeEditor';
import { useSourceEdits } from '../useSourceEdits';

const append = (src: string) => ({ ok: true as const, edits: [], source: `${src}!`, offset: 0 });

describe('useSourceEdits without an editor', () => {
  it('changes the fallback source', () => {
    const setSource = vi.fn();
    const { result } = renderHook(() =>
      useSourceEdits(createRef<CodeEditorHandle>(), { source: 'code', setSource }),
    );
    let r: ReturnType<typeof append> | null = null;
    act(() => {
      r = result.current.run(append);
    });
    expect(r).not.toBeNull();
    expect(setSource).toHaveBeenCalledWith('code!');
  });

  it('keeps the reason a change could not be made', () => {
    const setSource = vi.fn();
    const { result } = renderHook(() =>
      useSourceEdits(createRef<CodeEditorHandle>(), { source: 'code', setSource }),
    );
    act(() => {
      result.current.run(() => ({ ok: false, message: 'no such input' }));
    });
    expect(setSource).not.toHaveBeenCalled();
    expect(result.current.problem).toBe('no such input');
  });

  it('does nothing with neither an editor nor a fallback', () => {
    const { result } = renderHook(() => useSourceEdits(createRef<CodeEditorHandle>()));
    expect(result.current.run(append)).toBeNull();
  });
});
