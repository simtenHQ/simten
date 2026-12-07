/**
 * Where Fork opens a circuit: a share link in the simten.dev editor. Every
 * shared circuit is stored and opened by its hash, one way, from anywhere.
 */

import type { ShareCircuitFn } from './share-context';

interface ForkTarget {
  /** The source to open. */
  source: string;
  /** Stores the source and returns its hash. */
  shareCircuit: ShareCircuitFn;
  /** The editor's origin, e.g. https://simten.dev. */
  host: string;
}

export async function forkUrl({ source, shareCircuit, host }: ForkTarget): Promise<string> {
  const { hash } = await shareCircuit(source);
  return `${host}/circuit/s/${hash}`;
}
