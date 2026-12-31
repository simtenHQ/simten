// @vitest-environment jsdom

import type { Monaco } from '@monaco-editor/react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importsPackage, useTypeAcquisition } from '../useTypeAcquisition';

const CDN = '/vendor/typescript.js';
const monaco = {} as Monaco;
const compilerScript = () => document.head.querySelector(`script[src="${CDN}"]`);

describe('importsPackage', () => {
  it('finds imports and requires of packages', () => {
    expect(importsPackage("import { z } from 'zod';")).toBe(true);
    expect(importsPackage('import "reflect-metadata";')).toBe(true);
    expect(importsPackage("const m = await import('@scope/pkg');")).toBe(true);
    expect(importsPackage("const fs = require('fs');")).toBe(true);
  });

  it('ignores relative imports and code with none', () => {
    expect(importsPackage("import { a } from './a';")).toBe(false);
    expect(importsPackage("export default circuit('Not', { a: 1 }, ({ a }) => nand(a, a));")).toBe(
      false,
    );
  });
});

describe('useTypeAcquisition', () => {
  afterEach(() => vi.useRealTimers());

  it('loads the compiler only once the source imports a package', () => {
    vi.useFakeTimers();
    const { rerender } = renderHook(
      ({ source }) => useTypeAcquisition(source, monaco, { typescriptCdn: CDN }),
      { initialProps: { source: "export default circuit('Not', {}, () => ({}));" } },
    );
    vi.runAllTimers();
    expect(compilerScript()).toBeNull();

    rerender({ source: "import { z } from 'zod';" });
    vi.runAllTimers();
    expect(compilerScript()).not.toBeNull();
  });
});
