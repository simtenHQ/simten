import { createContext, type ReactNode, useContext } from 'react';

/**
 * Stores a circuit's source and returns its content-addressed hash, which
 * opens at `/circuit/s/<hash>`. The host app provides it: apps/web wires it to
 * its `shareCircuit` server function.
 */
export type ShareCircuitFn = (source: string) => Promise<{ hash: string }>;

const ShareCircuitContext = createContext<ShareCircuitFn | null>(null);

export function ShareCircuitProvider({
  value,
  children,
}: {
  value: ShareCircuitFn;
  children: ReactNode;
}) {
  return <ShareCircuitContext.Provider value={value}>{children}</ShareCircuitContext.Provider>;
}

/** The page's share function. A Fork button outside a `ShareCircuitProvider` is a bug. */
export function useShareCircuit(): ShareCircuitFn {
  const share = useContext(ShareCircuitContext);
  if (!share) throw new Error('ForkButton needs a ShareCircuitProvider');
  return share;
}
