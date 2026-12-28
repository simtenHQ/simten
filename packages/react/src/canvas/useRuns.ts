/**
 * Which session each level of the drill-down reads.
 *
 * A level reads the page's session, live, unless it's in a run: a circuit
 * running as a session of its own (`useSideSession`). A run starts at one
 * level, and the levels opened inside it read it too. Two things start one:
 *
 * - A primitive's gate-level reference build (`MADE_OF`). It isn't in the
 *   running netlist, so it always runs on its own, following the inputs the
 *   primitive has where it was opened. The builds are combinational, so its
 *   outputs can't drift from the primitive they explain.
 * - Flipping one of its inputs. The circuit opened runs by itself from then
 *   on, from the values its inputs had with the flip applied, and later
 *   flips go to it. Leaving it ends that. Its
 *   registers start from reset: it isn't the page's run any more.
 *
 * Both on one level is the reference build taking its own inputs. A stack has
 * at most one reference build (made-of.test.ts) and one level on its own, so
 * at most two runs, one inside the other.
 *
 * A run's session keys its values from the circuit it runs, so a level in a
 * run reads them at its path from where the run starts.
 */

import type { CircuitDefinitions } from '@simten/core/internal';
import type { Compiled, SessionSource } from '@simten/sandbox';
import { useCallback, useMemo, useRef, useState } from 'react';
import { portKey } from './circuit-to-flow';
import type { InspectorFrame } from './types';
import { useSideSession } from './useSideSession';
import { type CanvasActions, useValueStore, type ValueStore } from './values';

/** A level on its own: where it is in the stack, and the inputs it's given, by the keys `set` takes. */
export interface OnItsOwn {
  index: number;
  /** Which level it was, so a different one at `index` doesn't inherit it. */
  at: string;
  inputs: Record<string, number>;
}

const atOf = (frame: InspectorFrame) => `${frame.componentName}@${frame.path}`;

/** `path` from `base`: `cpu.ha.x` from `cpu` is `ha.x`. */
export function pathFrom(path: string, base: string): string {
  if (!base) return path;
  if (path === base) return '';
  return path.startsWith(`${base}.`) ? path.slice(base.length + 1) : path;
}

/** The levels of `stack` that runs start at, outermost first. */
export function runStarts(stack: readonly InspectorFrame[], own: OnItsOwn | null): number[] {
  const starts = new Set<number>();
  const reference = stack.findIndex((frame) => frame.reference);
  if (reference >= 0) starts.add(reference);
  if (own) starts.add(own.index);
  return [...starts].sort((a, b) => a - b);
}

interface Values {
  ports: ReadonlyMap<string, number> | null;
  store: ValueStore;
}

interface Run extends Values {
  error: string | null;
}

/**
 * The run starting at `stack[start]`, read by the levels from there down;
 * nothing without `start`. `outside` is what the levels above it read.
 */
function useRun(
  stack: readonly InspectorFrame[],
  start: number | undefined,
  own: OnItsOwn | null,
  compiled: Compiled | undefined,
  outside: Values,
  outsideBase: string,
): Run {
  const frame = start === undefined ? undefined : stack[start];
  const reference = frame?.reference;
  const name = frame?.componentName;
  const source = useMemo((): SessionSource | null => {
    if (reference) return { circuit: reference.circuit };
    return name && compiled ? { compiled, circuit: name } : null;
  }, [reference, name, compiled]);

  const given = own && own.index === start ? own.inputs : null;
  const outsidePorts = outside.ports;
  const inputs = useMemo(() => {
    if (given || !frame) return given;
    // Not on its own, so a reference build: it follows the primitive's inputs.
    if (!reference || !outsidePorts) return null;
    const instance = pathFrom(reference.instance, outsideBase);
    const values: Record<string, number> = {};
    for (const port of frame.componentDef.inputs) {
      const value = outsidePorts.get(instance ? `${instance}.${port.name}` : port.name);
      if (value !== undefined) values[port.name] = value;
    }
    return values;
  }, [given, frame, reference, outsidePorts, outsideBase]);

  const session = useSideSession(source, inputs);
  const store = useValueStore(session.ports, session.peripherals);
  return { ports: session.ports, store, error: session.error };
}

export interface Level {
  /** The values it reads. */
  values: ValueStore;
  /** Its path in the session it reads. */
  path: string;
  /** It reads the page's session. */
  live: boolean;
  /** Where the run it's in starts, if it's in one. */
  start: number | null;
}

export interface Runs {
  /** How `frame`, at `index` down the stack or just past it got ready, reads. */
  levelAt(index: number, frame: InspectorFrame): Level;
  /** The level on its own, if one is. */
  own: OnItsOwn | null;
  /**
   * What a click on the level at `index` does: a switch or number input there
   * is set on its own run, which the first one starts.
   */
  actionsAt(index: number): CanvasActions;
  /** Why a run didn't open. */
  error: string | null;
}

/** What `frame`'s inputs are where it sits, at `path` in a session with `ports`, by port name. */
function inputsOf(
  frame: InspectorFrame,
  path: string,
  ports: ReadonlyMap<string, number> | null,
  definitions: CircuitDefinitions,
): Record<string, number> {
  const inputs: Record<string, number> = {};
  for (const port of frame.componentDef.inputs) {
    const key = portKey(port.name, frame.componentName, path, definitions);
    const value = key === undefined ? undefined : ports?.get(key);
    if (value !== undefined) inputs[port.name] = value;
  }
  return inputs;
}

export function useRuns(
  stack: readonly InspectorFrame[],
  definitions: CircuitDefinitions,
  live: { ports: ReadonlyMap<string, number> | null; store: ValueStore },
  compiled: Compiled | undefined,
  loadMemory?: CanvasActions['loadMemory'],
): Runs {
  const [stored, setOwn] = useState<OnItsOwn | null>(null);
  // Leaving the level, or opening a different one in its place, ends it.
  const ownFrame = stored ? stack[stored.index] : undefined;
  const own = stored && ownFrame && atOf(ownFrame) === stored.at ? stored : null;
  if (stored && !own) setOwn(null);

  const starts = runStarts(stack, own);
  const main: Values = live;
  const baseOf = (start: number | undefined) =>
    start === undefined ? '' : (stack[start]?.path ?? '');
  const outer = useRun(stack, starts[0], own, compiled, main, '');
  const inner = useRun(stack, starts[1], own, compiled, outer, baseOf(starts[0]));

  const runs = [outer, inner];
  /**
   * The run the level at `index` reads, and the session it reads. A run on
   * its own that hasn't sent values yet isn't read: until it has, its levels
   * show what they did, so nothing blinks to 0 on the first flip. A reference
   * build has nothing else to show.
   */
  const readBy = (index: number) => {
    let k = starts.filter((start) => start <= index).length - 1;
    while (k >= 0 && !runs[k]?.ports && !stack[starts[k] ?? -1]?.reference) k--;
    const start = starts[k];
    const run = runs[k] ?? main;
    return { start: start ?? null, run, base: baseOf(start) };
  };

  const levelAt = (index: number, frame: InspectorFrame): Level => {
    const { start, run, base } = readBy(index);
    return {
      values: run.store,
      path: pathFrom(frame.path, base),
      live: start === null,
      start,
    };
  };

  // Clicks read the latest render, so each level's actions keep one identity.
  const latest = useRef({ stack, own, readBy, definitions });
  latest.current = { stack, own, readBy, definitions };
  const click = useCallback((index: number, path: string, change: (now: number) => number) => {
    const { stack, own, readBy, definitions } = latest.current;
    const frame = stack[index];
    if (!frame) return;
    const { run, base } = readBy(index);
    const at = pathFrom(frame.path, base);
    // A port's switch is at the port's name; a switch inside, at its path.
    const key = at && path.startsWith(`${at}.`) ? path.slice(at.length + 1) : path;
    const inputs =
      own?.index === index
        ? own.inputs
        : inputsOf(frame, at, run.ports, frame.definitions ?? definitions);
    const now = inputs[key] ?? run.ports?.get(`${path}.out`) ?? 0;
    setOwn({ index, at: atOf(frame), inputs: { ...inputs, [key]: change(now) } });
  }, []);

  const cache = useRef(new Map<string, CanvasActions>());
  const actionsAt = (index: number): CanvasActions => {
    // A memory in a run isn't in the page's session, so nothing loads there.
    const loads = readBy(index).start === null ? loadMemory : undefined;
    const id = `${index}:${loads ? 'loads' : ''}`;
    let actions = cache.current.get(id);
    if (!actions) {
      actions = {
        toggle: (path) => click(index, path, (now) => (now ? 0 : 1)),
        set: (path, value) => click(index, path, () => value),
        ...(loads && { loadMemory: loads }),
      };
      cache.current.set(id, actions);
    }
    return actions;
  };
  // A new loadMemory makes new actions.
  const loads = useRef(loadMemory);
  if (loads.current !== loadMemory) {
    loads.current = loadMemory;
    cache.current.clear();
  }

  return { levelAt, own, actionsAt, error: inner.error ?? outer.error };
}
