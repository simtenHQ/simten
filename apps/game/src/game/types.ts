/**
 * What a level is.
 *
 * A level is data, not code. It names the signals the grader will drive and
 * read, the primitives you may build from, and the truth table that decides
 * whether you did. Nothing here executes, which is the point: levels can move
 * to R2 later and be fetched as plain JSON without shipping executable content
 * to the browser.
 *
 * Signals are named, not typed as ports. That is deliberate: early levels are
 * self-contained circuits wiring `Switch` nodes to `Led` nodes, and later ones
 * declare real top-level ports once abstraction has been taught. The grader
 * resolves a name against either shape (see `resolveOutput` in `grade.ts`), so
 * one format spans the whole campaign and no level has to declare which kind
 * it is.
 *
 * The grader lives in `grade.ts` and is the only thing that interprets these.
 */

/**
 * One row of the truth table. `inputs` are driven onto the named signals;
 * every key in `expect` is compared against the signal of that name.
 *
 * Values are 0/1 numbers rather than booleans, since the simulator reports bits as
 * numbers, and one representation avoids a coercion layer in the grader.
 */
export interface Vector {
  inputs: Record<string, number>;
  expect: Record<string, number>;
}

export interface Level {
  /** Stable URL segment. Public surface once shared; do not rename. */
  id: string;
  title: string;
  /**
   * One line, in the header beside the title: what this level is about.
   *
   * Separate from `brief` because the two are read at different moments. The
   * header is a glance while you work, and it truncates, so putting the problem
   * statement there meant the first thing on screen was a half-sentence of
   * instructions. This says what you are making; `brief` says what counts as
   * done.
   */
  tagline: string;
  /**
   * The problem, in a sentence or two of plain prose. This is player-facing
   * copy on a public site, so it gets written like a human wrote it.
   */
  brief: string;
  /** The circuit name the player must define. Looked up by name, not position. */
  target: string;
  /**
   * The circuit the canvas opens on, when it isn't `target`: a test bench the
   * stub wires `target` into, so the player sees their circuit as other
   * circuits will, one box, and goes inside it to build it.
   */
  show?: string;
  /**
   * Signals the grader drives. Each must exist as a `Switch` node (or, in a
   * port-based level, a top-level input) of that name.
   */
  inputs: string[];
  /**
   * Signals the grader reads. Each must exist as an `Led` node (or a top-level
   * output) of that name.
   */
  outputs: string[];
  /**
   * Primitives the solution may be built from. Checked after elaboration, so it
   * constrains what the answer is *made of*, not what the source mentions; a
   * helper circuit built from allowed primitives is fine.
   *
   * This list also defines the score: gates used is the count of nodes whose
   * type appears here. Structural nodes are simply absent from it, so they
   * never need excluding.
   */
  allowed: string[];
  /**
   * A one-time explainer, shown on first arrival at this level.
   *
   * For a band that introduces something the player has never met and cannot
   * discover from the brief; the clock arrives this way, with no wire to
   * connect and no gate to place, so nothing on screen would otherwise account
   * for it. Shown once, then never again.
   */
  intro?: {
    headline: string;
    body: string;
    /**
     * Somewhere to read more. Kept as data rather than markup so a level stays
     * plain JSON; see the note at the top of this file.
     */
    link?: { label: string; href: string };
  };
  /**
   * A nudge for a level where players get stuck, shown under the feedback
   * after a few failed submits (see `stuckHint`). For the levels where we have
   * watched people stop, not every level: a hint on an easy one only gets in
   * the way.
   */
  stuckHint?: string;
  /** Starting source in the editor. */
  stub: string;
  /**
   * Where the starting code's nodes sit on the canvas, by label, before the
   * player has a layout of their own: with room between the inputs and
   * outputs for the gates this level needs, which the layout engine can't
   * know from an empty circuit. Dragging or wiring replaces it, Tidy hands
   * the canvas back to the layout engine for good, and Reset brings it back.
   */
  start?: Record<string, { x: number; y: number }>;
  /**
   * The truth table. Exhaustive up to 16 combinations. Past that it is a chosen
   * set of at most 16, picked to cover the edge cases, because 16 columns is
   * about as wide as the spec panel reads comfortably.
   *
   * On a `sequential` level these are ordered steps, not independent cases, and
   * reordering or deduplicating them destroys what they assert.
   */
  vectors: Vector[];
  /**
   * Does this level's answer have memory?
   *
   * The grader needs no help; it drives one vector per clock tick and does not
   * reset between them, so state already carries. This exists for the spec
   * panel, which otherwise presents ordered steps as an unordered truth table
   * and tells the player the opposite of the lesson: on a latch the same inputs
   * appear twice with different outputs, which is a contradiction in a truth
   * table and the definition of memory in a sequence.
   */
  sequential?: boolean;
  /**
   * Bit groups the spec panel should read back as numbers.
   *
   * Keyed by prefix: `a` gathers `a3 a2 a1 a0` into one value, most significant
   * digit first. Twelve columns of bits are hard to check by eye, so the panel
   * says what the column in focus means ("a = 5, b = 3, s = 8"). `signed` adds
   * the two's complement reading where it differs, so a negated 3 shows as
   * "13 (-3)". Data rather than a formatter, so a level stays plain JSON.
   */
  numbers?: Record<string, 'unsigned' | 'signed'>;
  /**
   * A program the level runs, one instruction per line, shown under the goal.
   * Only the CPU level has one: its inputs are machine code, which is
   * unreadable as numbers in the table.
   */
  program?: string[];
  /**
   * What each vector means, one per vector: the instruction a CPU step runs.
   * The spec panel shows it for the column in focus.
   */
  labels?: string[];
  /**
   * Gate count worth beating. Used for scoring; not shown on the completion
   * dialog, where a par figure reads as a mark out of ten rather than an
   * invitation. `undefined` means the level has no interesting optimum.
   */
  par?: number;
  /**
   * What the completion dialog says. Written per level so finishing one names
   * what you just built and points at what is coming, instead of repeating a
   * generic "solved" every time.
   */
  outro: {
    /** The reaction, not the fact. Short. */
    headline: string;
    /** A sentence or two: what you made, and the hook into the next level. */
    body: string;
    /**
     * Why it works, as a derivation under the body: each step's expression,
     * and the reason it follows from the one before.
     */
    proof?: readonly { expr: string; why: string }[];
  };
}

/** Why a submission was rejected. Each case carries what the player needs to fix it. */
export type GradeFailure =
  /** No circuit of that name in the compiled source. */
  | { kind: 'missing-circuit'; expected: string; found: string[] }
  /** Circuit exists but does not expose the signals the level named. */
  | { kind: 'interface'; problems: string[] }
  /** Elaborated netlist contains primitives the level does not permit. */
  | { kind: 'forbidden'; used: string[]; allowed: string[] }
  /**
   * A vector came out wrong: the first one, not all of them. `index` is its
   * position in `level.vectors`. On a sequential level the same inputs can
   * appear at several steps, so the inputs alone do not say which step failed.
   * `widths` is how many bits each of the level's signals carries, so a
   * multi-bit value can be shown in binary too.
   */
  | {
      kind: 'vector';
      index: number;
      vector: Vector;
      actual: Record<string, number>;
      widths: Record<string, number>;
    };

export type GradeResult =
  | { status: 'pass'; gates: number }
  | { status: 'fail'; failure: GradeFailure }
  /** Compile error, sandbox error: anything that is not a verdict on the design. */
  | { status: 'error'; message: string };
