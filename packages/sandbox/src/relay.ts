/**
 * The sandbox iframe's main thread: forwards page requests to the worker and
 * everything the worker sends back to the page, and restarts the worker when
 * it stops answering. `apps/sandbox/src/main.ts` runs it with a real Worker;
 * tests run it over an in-process host.
 *
 * Watchdog. While the worker owes something (a response to an in-flight
 * request, or frames for a running session) it must send some message at
 * least every `timeoutMs`: a response, an `updated` frame, or a `progressed`
 * heartbeat from a sliced request. Silence that long means a single cycle, or
 * a compile, is stuck in user code. The worker is terminated and a new one
 * started; the oldest in-flight request fails `timed-out`, the rest
 * `restarted`.
 *
 * A `stream` owes nothing once it has started: its chunks go straight to the
 * page's port, not through here, and a consumer that stops asking (an audio
 * context suspended in a hidden tab) is not a hang. A consumer that asks and
 * hears nothing starts a new stream instead, and that request is timed like
 * any other.
 *
 * Replay. The relay remembers every live compile by id and every open
 * session's `open` request. After a restart it replays them into the new
 * worker, compiles first, sessions at cycle 0 with history cleared and
 * auto-run off. One that
 * hangs again is dropped and replay starts over on a fresh worker. Then each
 * reopened session gets a pushed `updated` frame and the page gets one
 * `restarted` message naming the reopened and dropped sessions.
 *
 * Export. The long-lived worker runs every compile in the tab, a shared
 * link's included, and what one compile changes there can outlast it. Verilog
 * leaves the tab, so each export runs in a worker of its own: the relay sends
 * it the compile's original request, then the export, forwards the answer and
 * terminates it.
 */

import type {
  SandboxMessage,
  SessionId,
  SessionUpdate,
  WorkerRequest,
  WorkerResponse,
} from './protocol.js';

/** What the relay needs from a worker. */
export interface RelayWorker {
  post(request: WorkerRequest): void;
  terminate(): void;
}

export interface RelayOptions {
  /** Start a worker. Everything it sends goes to `receive`. */
  startWorker(receive: (message: WorkerResponse) => void): RelayWorker;
  /** Send to the page. */
  respond(message: SandboxMessage): void;
  /** Silence allowed while the worker owes something. Default 5000. */
  timeoutMs?: number;
}

export interface Relay {
  /** Take a request from the page. */
  receive(request: WorkerRequest): void;
}

const TIMED_OUT_ERROR = 'Execution timed out. The simulation was restarted from cycle 0.';
const RESTARTED_ERROR = 'Worker restarted';
const RESTARTED_MESSAGE =
  'The simulation stopped responding for 5 seconds and was restarted from cycle 0.';

const EXPORT_TIMED_OUT_ERROR = 'Export timed out.';

type SessionCompile = Extract<WorkerRequest, { type: 'compile' | 'compile-ir' }>;
type ExportRequest = Extract<WorkerRequest, { type: 'export' }>;
type SessionOpen = Extract<WorkerRequest, { type: 'open' }>;

/** The session a message's state belongs to, if it carries one. */
function sessionOf(request: WorkerRequest | undefined): SessionId | undefined {
  return request && 'session' in request ? request.session : undefined;
}

function stateOf(message: WorkerResponse): SessionUpdate | undefined {
  return 'state' in message ? message.state : undefined;
}

export function createRelay(options: RelayOptions): Relay {
  const timeoutMs = options.timeoutMs ?? 5000;
  let worker = options.startWorker(onWorkerMessage);

  /** Page requests sent to the current worker, oldest first. */
  const inFlight = new Map<string, WorkerRequest>();
  /** Sessions whose last reported state was running: they owe frames. */
  const running = new Set<SessionId>();
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const compiles = new Map<string, SessionCompile>();
  const sessions = new Map<SessionId, SessionOpen>();

  /** Replay requests waiting on the new worker, by id. */
  const replays = new Map<string, (message: WorkerResponse) => void>();
  let replayCounter = 0;
  /** Page requests that arrive during a restart; sent once replay is done. */
  let held: WorkerRequest[] | null = null;

  // ── Watchdog ──────────────────────────────────────────────────────────────

  const owesSomething = () => inFlight.size > 0 || running.size > 0;

  /** Start the silence clock again from now, if the worker owes anything. */
  function rearm() {
    clearTimeout(watchdog);
    watchdog = owesSomething() ? setTimeout(onSilence, timeoutMs) : undefined;
  }

  function onSilence() {
    watchdog = undefined;
    const stuck = inFlight.keys().next().value;
    for (const id of inFlight.keys()) {
      const code = id === stuck ? 'timed-out' : 'restarted';
      const error = id === stuck ? TIMED_OUT_ERROR : RESTARTED_ERROR;
      options.respond({ id, type: 'failed', code, error });
    }
    inFlight.clear();
    running.clear();
    void restart();
  }

  // ── Page ↔ worker ─────────────────────────────────────────────────────────

  function send(request: WorkerRequest) {
    if (request.type === 'export') {
      exportInFreshWorker(request);
      return;
    }
    if (held) {
      held.push(request);
      return;
    }
    inFlight.set(request.id, request);
    if (watchdog === undefined) rearm();
    worker.post(request);
  }

  function onWorkerMessage(message: WorkerResponse) {
    if (message.type === 'progressed') {
      rearm();
      return;
    }
    const id = 'id' in message ? message.id : undefined;
    const replay = id === undefined ? undefined : replays.get(id);
    if (id !== undefined && replay) {
      replays.delete(id);
      replay(message);
      return;
    }
    const request = id === undefined ? undefined : inFlight.get(id);
    if (id !== undefined) {
      // A response to nothing in flight belongs to a worker that was restarted.
      if (!request) return;
      inFlight.delete(id);
    }
    trackRunning(message, request);
    if (request) remember(request, message);
    rearm();
    options.respond(message);
  }

  function trackRunning(message: WorkerResponse, request: WorkerRequest | undefined) {
    const session = 'session' in message ? message.session : sessionOf(request);
    const state = stateOf(message);
    if (session === undefined) return;
    if (state?.isRunning) running.add(session);
    else if (state || message.type === 'closed') running.delete(session);
  }

  /** Keep what a new worker would need to get back to here. */
  function remember(request: WorkerRequest, message: WorkerResponse) {
    const isCompile = request.type === 'compile' || request.type === 'compile-ir';
    if (isCompile && message.type === 'compiled') {
      compiles.set(request.compile, request);
    } else if (request.type === 'release' && message.type === 'released') {
      compiles.delete(request.compile);
    } else if (request.type === 'open' && message.type === 'opened') {
      sessions.set(request.session, request);
    } else if (request.type === 'close' && message.type === 'closed') {
      sessions.delete(request.session);
    }
  }

  // ── Restart and replay ────────────────────────────────────────────────────

  async function restart() {
    held = [];
    const dropped: SessionId[] = [];
    let reopened: Map<SessionId, SessionUpdate>;
    for (;;) {
      worker.terminate();
      worker = options.startWorker(onWorkerMessage);
      const result = await replayAll(dropped);
      if (result) {
        reopened = result;
        break;
      }
    }
    for (const [session, state] of reopened) {
      options.respond({ type: 'updated', session, state });
    }
    options.respond({
      type: 'restarted',
      sessions: [...reopened.keys()],
      dropped,
      message: RESTARTED_MESSAGE,
    });
    const waiting = held;
    held = null;
    for (const request of waiting) send(request);
  }

  /**
   * Replay every compile, then every session, into the new worker. Returns
   * the reopened sessions' states, or null if one hung: it's dropped and the
   * caller starts over with a fresh worker, because the hung one is busy.
   */
  async function replayAll(dropped: SessionId[]): Promise<Map<SessionId, SessionUpdate> | null> {
    if (!(await replayCompiles())) return null;
    return replaySessions(dropped);
  }

  async function replayCompiles(): Promise<boolean> {
    for (const [compile, request] of [...compiles]) {
      const result = await replay(request);
      if (result === 'timeout' || result.type === 'failed') compiles.delete(compile);
      if (result === 'timeout') return false;
    }
    return true;
  }

  async function replaySessions(
    dropped: SessionId[],
  ): Promise<Map<SessionId, SessionUpdate> | null> {
    const reopened = new Map<SessionId, SessionUpdate>();
    for (const [session, request] of [...sessions]) {
      const result = await replay(request);
      if (result !== 'timeout' && result.type === 'opened') {
        reopened.set(session, result.state);
        continue;
      }
      sessions.delete(session);
      dropped.push(session);
      if (result === 'timeout') return null;
    }
    return reopened;
  }

  function replay(request: WorkerRequest): Promise<WorkerResponse | 'timeout'> {
    return new Promise((resolve) => {
      const id = `replay-${++replayCounter}`;
      const timer = setTimeout(() => {
        replays.delete(id);
        resolve('timeout');
      }, timeoutMs);
      replays.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      worker.post({ ...request, id });
    });
  }

  // ── Export ────────────────────────────────────────────────────────────────

  let exportCounter = 0;

  /** Compile and export in a new worker, answer the page, then terminate it. */
  function exportInFreshWorker(request: ExportRequest) {
    const compile = compiles.get(request.compile);
    if (!compile) {
      const error = `No compile '${request.compile}' in this sandbox.`;
      options.respond({ id: request.id, type: 'failed', code: 'failed', error });
      return;
    }
    const n = ++exportCounter;
    const compileId = `export-${n}-compile`;
    const exportId = `export-${n}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;

    const finish = (message: WorkerResponse) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fresh.terminate();
      options.respond({ ...message, id: request.id } as SandboxMessage);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          finish({
            id: exportId,
            type: 'failed',
            code: 'timed-out',
            error: EXPORT_TIMED_OUT_ERROR,
          }),
        timeoutMs,
      );
    };

    const fresh = options.startWorker((message) => {
      if (!('id' in message)) return;
      if (message.type === 'progressed') {
        if (message.id === compileId || message.id === exportId) arm();
        return;
      }
      if (message.id === compileId) {
        if (message.type !== 'compiled') return finish(message);
        arm();
        fresh.post({ ...request, id: exportId });
      } else if (message.id === exportId) {
        finish(message);
      }
    });
    arm();
    fresh.post({ ...compile, id: compileId });
  }

  return { receive: send };
}
