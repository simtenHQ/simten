/**
 * One query parameter of the page's URL as React state, through the browser's
 * own history: setting it adds a history entry, so Back undoes it, and Back
 * and Forward set it. It reads and writes `window.history` directly, so it
 * works the same with the router (simten.dev) and without one (the standalone
 * MCP viewer).
 */

import { useCallback, useEffect, useState } from 'react';

function read(name: string): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get(name) ?? '';
}

export function useUrlParam(name: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => read(name));
  useEffect(() => {
    const onPop = () => setValue(read(name));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [name]);
  const set = useCallback(
    (next: string) => {
      const url = new URL(window.location.href);
      if (next) url.searchParams.set(name, next);
      else url.searchParams.delete(name);
      if (url.href !== window.location.href)
        window.history.pushState(window.history.state, '', url);
      setValue(next);
    },
    [name],
  );
  return [value, set];
}
