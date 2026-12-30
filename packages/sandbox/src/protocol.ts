/**
 * Messages between the page, the sandbox iframe (`apps/sandbox/src/main.ts`,
 * the relay) and its worker (`apps/sandbox/src/worker.ts`), which runs all user
 * code and holds all simulation state. Every side imports these types, so a
 * change to one side that another doesn't handle is a type error.
 *
 * Compiles and sessions are named by ids the page makes up. `SandboxClient`
 * and `SimulationClient` send these requests; the worker's `SessionHost`
 * answers them.
 *
 * Request types are verbs, response types are past tense, kebab-case.
 *
 * The format is internal (decision 0010): pages use the clients, hosts use
 * `@simten/sandbox/host`.
 */

import type { CircuitIR, MemoryContents, PeripheralValue } from '@simten/core/internal';
import type { ExportResult, VerilogExportOptions } from '@simten/core/verilog';

/** An eval or onTick function sent as source text (compile-ir) and rebuilt with `new Function`. */
export interface BehaviorSource {
  evalSource: string;
  onTickSource?: string;
  /** The part's `view`, when it has one. */
  viewSource?: string;
  inputNames: string[];
  outputNames: string[];
  stateKeys?: string[];
}

// ============================================================================
// Session messages
// ============================================================================

/** Made up by the page; unique per page. Names one compile in one sandbox. */
export type CompileId = string;
/** Made up by the page; unique per page. Names one running simulation in one sandbox. */
export type SessionId = string;

/** What a session looks like after a request, or in a pushed auto-run frame. */
export interface SessionUpdate {
  /** Clock cycles since the start or the last reset. */
  cycle: number;
  /** Every port value: the circuit's own by name (`sum`), a node's by path (`ha1.x.out`). */
  ports: Map<string, number>;
  /** State of nodes on a peripheral bus (screens, consoles, UARTs); absent when there are none. */
  peripherals?: Map<string, PeripheralValue>;
  /** Where the history cursor is. `{ length: 0, index: -1 }` with history off. */
  history: { length: number; index: number };
  isRunning: boolean;
}

/** Page → iframe → worker. */
export type SessionRequest =
  | { id: string; type: 'compile'; compile: CompileId; source: string }
  | {
      id: string;
      type: 'compile-ir';
      compile: CompileId;
      circuit: CircuitIR;
      libraryCircuits: CircuitIR[];
      behaviors: Record<string, BehaviorSource>;
    }
  | { id: string; type: 'release'; compile: CompileId }
  | {
      id: string;
      type: 'open';
      session: SessionId;
      compile: CompileId;
      /** The name given to `circuit(...)`. */
      circuit: string;
      initialInputs?: Record<string, number>;
      /** Cycles of history. */
      history: number;
      /** Memory contents by node path, loaded before cycle 0 and kept by reset. */
      memory?: Record<string, MemoryContents>;
      /** The engine; compiled when left out. `interpreter` is the off switch. */
      engine?: 'compiled' | 'interpreter';
    }
  | {
      id: string;
      type: 'export';
      compile: CompileId;
      circuit: string;
      options?: VerilogExportOptions;
    }
  | {
      id: string;
      type: 'set';
      session: SessionId;
      /**
       * Values by input port name or by the path of a Switch or Input node, as
       * core's `Simulation.set` takes them. All are written before the circuit
       * settles; if any key doesn't resolve, none are.
       */
      values: Record<string, number>;
    }
  | {
      id: string;
      type: 'toggle';
      session: SessionId;
      /**
       * An input port name or a Switch or Input path, as `set` takes. The
       * worker reads its value and writes 0 if it was 1, else 1, so toggles
       * sent back to back each flip what the one before left.
       */
      name: string;
    }
  | { id: string; type: 'tick'; session: SessionId; count: number }
  | { id: string; type: 'run'; session: SessionId; speed: number; frameRate: number }
  | { id: string; type: 'pause'; session: SessionId }
  | { id: string; type: 'step-back'; session: SessionId }
  | { id: string; type: 'step-forward'; session: SessionId }
  | { id: string; type: 'seek'; session: SessionId; index: number }
  | { id: string; type: 'reset'; session: SessionId }
  /**
   * The power cycle: the session starts over in the state it opened in, with
   * the circuit, inputs, memory and history it was opened with. Same session.
   */
  | { id: string; type: 'restart'; session: SessionId }
  | {
      id: string;
      type: 'sample';
      session: SessionId;
      port: string;
      count: number;
      inputs?: Record<string, number>;
      /**
       * Leave the session's state off the reply unless `SAMPLE_STATE_MS` has
       * passed since it was last sent. An audio loop asks for samples a few
       * milliseconds at a time, and every port's value on every reply costs a
       * large circuit's page more than the samples do.
       */
      sparseState?: boolean;
    }
  /**
   * Tick on demand and send `port`'s value after each tick into `sink`, for a
   * consumer that sets its own pace: an audio worklet, a video frame loop. The
   * consumer posts `StreamWant` to its end and gets one `StreamChunk` back per
   * want, in order, from the session's queue, so `set`s sent meanwhile land
   * between chunks. Answered with `updated`; while it streams the session
   * pushes `updated` frames at most every `SAMPLE_STATE_MS`.
   *
   * `sink` is transferred to the worker (see `transferablesOf`). The stream
   * ends with `stream-stop`, `close`, `restart`, a new `stream`, or a watchdog
   * restart, which closes `sink`: the page starts a new one with a new port.
   */
  | { id: string; type: 'stream'; session: SessionId; port: string; sink: MessagePort }
  | { id: string; type: 'stream-stop'; session: SessionId }
  | {
      id: string;
      type: 'scan';
      session: SessionId;
      /** The input to drive: a port name or a Switch or Input path, as `set` takes. */
      path: string;
      /** The port to read after each value: the circuit's own by name (`sum`), or a node's by path. */
      port: string;
      count: number;
    }
  | { id: string; type: 'close'; session: SessionId };

/**
 * Consumer → worker, over a stream's `sink`: set `inputs`, as `set` takes
 * them, then tick `want` more times. Inputs ride along so a consumer that
 * changes them often (a keyboard) doesn't pay for a `set`'s reply each time.
 */
export interface StreamWant {
  want: number;
  inputs?: Record<string, number>;
}

/**
 * Worker → consumer: the port's value after each of the ticks one
 * `StreamWant` asked for. If its inputs didn't resolve, `error` says why,
 * nothing was set or ticked, and `values` is empty.
 */
export interface StreamChunk {
  values: Float64Array;
  error?: string;
}

/** The most ticks one `StreamWant` gets; a consumer wanting more asks again. */
export const STREAM_MAX_WANT = 16_384;

/** What a request carries that has to be transferred rather than copied: a stream's port. */
export function transferablesOf(request: SessionRequest): Transferable[] {
  return request.type === 'stream' ? [request.sink] : [];
}

/** Why a request failed. `timed-out` and `restarted` come from the relay's watchdog. */
export type FailureCode = 'failed' | 'timed-out' | 'restarted';

/** Worker → iframe → page. */
export type SessionResponse =
  | {
      id: string;
      type: 'compiled';
      compile: CompileId;
      circuits: CircuitIR[];
      exported: CircuitIR[];
      libraryCircuits: CircuitIR[];
    }
  | { id: string; type: 'exported'; result: ExportResult }
  | { id: string; type: 'released' }
  | {
      id: string;
      type: 'opened';
      session: SessionId;
      /** The simulated circuit. */
      circuit: CircuitIR;
      isSequential: boolean;
      state: SessionUpdate;
    }
  | {
      /** Absent on frames the worker pushes while auto-running. */
      id?: string;
      type: 'updated';
      session: SessionId;
      state: SessionUpdate;
      /** For `step-back`, `step-forward` and `seek`: whether the history cursor moved. */
      moved?: boolean;
    }
  /** `state` is missing when the request asked for `sparseState` and it wasn't due. */
  | { id: string; type: 'sampled'; samples: number[]; state?: SessionUpdate }
  | { id: string; type: 'scanned'; values: number[] }
  | { id: string; type: 'closed' }
  | { id: string; type: 'failed'; code: FailureCode; error: string };

/** Pushed by the relay after a watchdog restart has replayed every compile and session. */
export interface RestartedMessage {
  type: 'restarted';
  /** Sessions reopened at cycle 0. Each was sent a fresh `updated` frame first. */
  sessions: SessionId[];
  /** Sessions that couldn't be reopened. They no longer exist in the sandbox. */
  dropped: SessionId[];
  message: string;
}

/** The handshake the iframe sends once it can take requests. */
export interface ReadyMessage {
  type: 'ready';
}

/** Everything the page can receive from the sandbox iframe. */
export type SandboxMessage = SessionResponse | RestartedMessage | ReadyMessage;

/**
 * Worker → relay only: a sliced request is still making progress. Sent at most
 * once a second, so the watchdog measures whether the worker answers, not how
 * long a request takes. The relay doesn't forward it.
 */
export interface ProgressedMessage {
  type: 'progressed';
  id: string;
}

/** Everything the worker's session host sends. */
export type HostMessage = SessionResponse | ProgressedMessage;

// ============================================================================
// Iframe ↔ worker
// ============================================================================

/**
 * The iframe's main thread only relays: a worker handles every page request
 * and its responses go back to the page unchanged, except `progressed`. Most
 * go to the tab's long-lived worker; `export` gets a new one (see relay.ts).
 */
export type WorkerRequest = SessionRequest;
export type WorkerResponse = HostMessage;
