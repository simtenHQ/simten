/**
 * A second session in the canvas's sandbox, beside the one the page runs, for
 * a level of the drill-down that doesn't read the page's session: a
 * primitive's reference build (`useReferenceSession`), or a circuit running on
 * its own. It opens while `source` is set, with history off, and closes when
 * `source` changes or goes. `inputs` are its inputs, by the keys `set` takes:
 * it opens with them, and is sent any that change.
 */

import { SandboxError, type SessionSource, type SimulationClient } from '@simten/sandbox';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSandboxClient } from '../sandbox/SandboxProvider';
import type { SessionValues } from './values';

const ignore = () => {};

export interface SideSession extends SessionValues {
  error: string | null;
}

export function useSideSession(
  source: SessionSource | null,
  inputs: Record<string, number> | null,
): SideSession {
  const sandbox = useSandboxClient();
  const [session, setSession] = useState<SimulationClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Input values already sent to the open session, so unchanged ones aren't sent again. */
  const sent = useRef<Record<string, number>>({});
  const inputsRef = useRef(inputs);
  inputsRef.current = inputs;

  useEffect(() => {
    if (!sandbox || !source) return;
    let cancelled = false;
    let opened: SimulationClient | null = null;
    setError(null);
    const initialInputs = inputsRef.current ?? {};
    // The session owns the compile `open` makes for a page-built circuit and
    // frees it when it closes.
    sandbox.open(source, { history: 0, initialInputs }).then(
      (next) => {
        if (cancelled) {
          next.close().catch(ignore);
          return;
        }
        opened = next;
        sent.current = initialInputs;
        setSession(next);
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      cancelled = true;
      opened?.close().catch(ignore);
      setSession(null);
    };
  }, [sandbox, source]);

  useEffect(() => {
    if (!session || !inputs) return;
    const changed: Record<string, number> = {};
    for (const [key, value] of Object.entries(inputs)) {
      if (sent.current[key] !== value) changed[key] = value;
    }
    if (Object.keys(changed).length === 0) return;
    sent.current = { ...sent.current, ...changed };
    session.set(changed).catch((e: unknown) => {
      // Closed: the level went while this was in flight.
      if (e instanceof SandboxError && e.code === 'closed') return;
      setError(e instanceof Error ? e.message : String(e));
    });
  }, [session, inputs]);

  const subscribe = useCallback(
    (listener: () => void) => (session ? session.subscribe(listener) : ignore),
    [session],
  );
  const getSnapshot = useCallback(() => session?.getState() ?? null, [session]);
  const state = useSyncExternalStore(subscribe, getSnapshot, () => null);

  return { ports: state?.ports ?? null, peripherals: state?.peripherals ?? NO_PERIPHERALS, error };
}

const NO_PERIPHERALS: SessionValues['peripherals'] = new Map();
