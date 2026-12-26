import { circuit } from '@simten/core';
import { And, Led, Switch, Xor } from '@simten/core/std';
import { ctaClick } from '@simten/shared/analytics';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { CircuitCard } from '@/components/CircuitCard';
import { Container } from '@/components/Container';
import { HighlightedCode } from '@/components/HighlightedCode';
import { Section, SectionHeading } from '@/components/SectionHeading';
import { PONG_GRID, usePongSimulator } from '@/features/blog/pong-in-hardware/usePongSimulator';
import { useSnakeSimulator } from '@/features/blog/snake-in-hardware/useSnakeSimulator';
import { BentoFeatures } from '@/features/landing/BentoFeatures';
import { GAME_FOCUS_RING } from '@/lib/game-keys';
import { gameUrl } from '@/lib/game-url';
import { pageHead, softwareApplicationLd } from '@/lib/seo';

export const Route = createFileRoute('/')({
  head: () => ({
    ...pageHead({
      title: 'Simten | Digital circuits in TypeScript',
      titleExact: true,
      description:
        'Learn how a computer works by building one, gate by gate. Draw circuits or write them in TypeScript, then run them in the browser, in Node or on an FPGA.',
      path: '/',
    }),
    scripts: [softwareApplicationLd()],
  }),
  component: LandingPage,
});

/**
 * The circuit shown beside its own code: a half adder written as the
 * tutorial writes circuits, switches and lights as nodes, so the drawing
 * shows exactly the gates the code lists. (One with inputs and outputs of
 * its own draws as a closed box.)
 */
const HalfAdder = circuit('HalfAdder', {
  nodes: { a: Switch, b: Switch, xor1: Xor, and1: And, sum: Led, carry: Led },
  connect: ({ nodes: { a, b, xor1, and1, sum, carry } }) => [
    a.out.to(xor1.a, and1.a),
    b.out.to(xor1.b, and1.b),
    xor1.out.to(sum.in),
    and1.out.to(carry.in),
  ],
});

const HALF_ADDER_CODE = `export default circuit('HalfAdder', {
  nodes: {
    a: Switch,
    b: Switch,
    xor1: Xor,
    and1: And,
    sum: Led,
    carry: Led,
  },
  connect: ({ nodes: { a, b, xor1, and1, sum, carry } }) => [
    a.out.to(xor1.a, and1.a),
    b.out.to(xor1.b, and1.b),
    xor1.out.to(sum.in),
    and1.out.to(carry.in),
  ],
});`;

/** The tutorial's chapters, from the game's own levels. */
const LADDER: { name: string; what: string }[] = [
  { name: 'Gates', what: 'from one NAND' },
  { name: 'Arithmetic', what: 'up to an ALU' },
  { name: 'Memory', what: 'latches to registers' },
  { name: 'A CPU', what: 'runs your instructions' },
  { name: 'An FPGA', what: 'export to Verilog' },
];

/** The two ways in: the tutorial for anyone, the docs for people who'd rather read. */
function Actions({ location }: { location: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a
        href={gameUrl()}
        onClick={ctaClick('game', location)}
        className="inline-flex items-center rounded-full bg-foreground text-background hover:bg-foreground/90 transition-colors px-5 py-3 text-sm font-medium"
      >
        Learn by building a computer →
      </a>
      <Link
        to="/docs/$"
        params={{ _splat: '' }}
        onClick={ctaClick('docs', location)}
        className="inline-flex items-center rounded-full border border-border bg-card hover:bg-muted transition-colors px-5 py-3 text-sm font-medium text-foreground"
      >
        Read the docs →
      </Link>
    </div>
  );
}

/**
 * Simten is a TypeScript HDL, and the game is how you learn it. So the page
 * opens on what it is, shows a circuit and its code as one thing, then the
 * tutorial's ladder with games built from gates as proof, then what it does
 * for people who write code, and how far it goes. The deep dives (the Claude
 * demo, the RV32I debugger, drill-down, time travel, Verilog) are on
 * /developers.
 */
function LandingPage() {
  return (
    <div className="breadboard text-foreground">
      <Container className="pt-10 pb-6">
        <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.05] text-foreground">
          Digital circuits, in TypeScript.
        </h1>
        <p className="mt-4 text-base md:text-lg text-muted-foreground max-w-2xl">
          Learn how a computer works by building one, gate by gate. Draw it or code it, then run it
          in the browser, in Node or on an FPGA.
        </p>
        <div className="mt-6">
          <Actions location="home-hero" />
        </div>
        {/* The tutorial needs a wider screen; a phone gets a page that offers
            to send the link on, so say so before the tap, not after. */}
        <p className="mt-3 text-xs text-muted-foreground md:hidden">
          The tutorial is best on a laptop or tablet.
        </p>
      </Container>

      <Container>
        {/* The reveal: what you wire is real code. Shown, not claimed. */}
        <Section className="pt-4 md:pt-6 pb-4 md:pb-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              className="rounded-lg border border-border bg-card overflow-hidden"
              style={{ height: 300 }}
            >
              <CircuitCard circuit={HalfAdder} height={300} />
            </div>
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <div className="px-3 py-1.5 border-b border-border text-[10px] text-muted-foreground font-mono">
                half-adder.ts
              </div>
              <HighlightedCode
                code={HALF_ADDER_CODE}
                className="px-4 py-3 text-[11px] font-mono leading-relaxed overflow-x-auto m-0"
              />
            </div>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            The same half adder, drawn and in code. Flip a switch.
          </p>
        </Section>

        <Section>
          <SectionHeading title="What you build" />
          <ol className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {LADDER.map((step) => (
              <li key={step.name} className="rounded-lg border border-border bg-card px-4 py-3">
                <div className="text-sm font-semibold text-foreground">{step.name}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">{step.what}</div>
              </li>
            ))}
          </ol>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <SnakeCard />
            <PongCard />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Snake and Pong, built from nothing but gates. No CPU.
          </p>
        </Section>
      </Container>

      <BentoFeatures />

      <Container>
        {/* How far it goes. Stated as what's been built in Simten, not as the
            tutorial's last level. */}
        <Section>
          <SectionHeading
            title="How far it goes"
            description="A pipelined RISC-V CPU built in Simten runs programs compiled from C, and passes the official RV32I test suite."
            cta={
              <Link
                to="/blog/rv32i-cpu"
                onClick={ctaClick('blog', 'home-cpu')}
                className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                How the CPU works →
              </Link>
            }
          />
        </Section>

        <Section>
          <Actions location="home-end" />
        </Section>
      </Container>
    </div>
  );
}

const GRID = 8;
const PX = 24;
const GAP = 2;

// ============================================================================
// Pong Card
// ============================================================================

const PONG_PX = 12;
const PONG_GAP = 1;

function PongCard() {
  const { sim, pixels, isRunning, setIsRunning, sendLeftDirection, sendRightDirection, keyboard } =
    usePongSimulator();
  const total = PONG_GRID * PONG_PX + (PONG_GRID - 1) * PONG_GAP;

  // Tap a key code into both paddles' keyboard inputs. Codes match the ones
  // usePongSimulator sends for W and S.
  const sendKey = useCallback(
    (code: number) => {
      sendLeftDirection(code);
      sendRightDirection(code);
      // Release after a brief moment so it acts as a tap, not a hold.
      setTimeout(() => {
        sendLeftDirection(0);
        sendRightDirection(0);
      }, 80);
    },
    [sendLeftDirection, sendRightDirection],
  );

  return (
    <section
      {...keyboard.props}
      aria-label="Pong game. Focus it, then use W and S or the up and down arrows to move the paddles."
      className={`flex flex-col rounded-lg border border-border overflow-hidden bg-card ${GAME_FOCUS_RING}`}
    >
      <div className="h-[320px] sm:h-[360px] flex items-center justify-center bg-black p-4 sm:p-6">
        {sim.state.ready ? (
          <svg
            viewBox={`0 0 ${total} ${total}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full"
            style={{ imageRendering: 'pixelated' }}
          >
            {pixels.map((val, i) => (
              <rect
                key={i}
                x={(i % PONG_GRID) * (PONG_PX + PONG_GAP)}
                y={Math.floor(i / PONG_GRID) * (PONG_PX + PONG_GAP)}
                width={PONG_PX}
                height={PONG_PX}
                fill={val !== 0 ? '#22c55e' : '#111'}
                rx={2}
              />
            ))}
          </svg>
        ) : (
          <div className="text-muted-foreground text-[11px] font-mono">Compiling…</div>
        )}
      </div>

      <div className="border-t border-border px-4 py-3 flex items-end justify-between gap-4">
        <div>
          <div className="text-[13px] font-semibold text-foreground">Pong</div>
          <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
            ~80 nodes · zero software
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <button
              onClick={() => {
                keyboard.focus();
                setIsRunning(!isRunning);
              }}
              disabled={!sim.state.ready}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold shadow-sm transition-colors disabled:opacity-40 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-white'
                  : 'bg-green-600 hover:bg-green-500 text-white'
              }`}
            >
              {isRunning ? 'Pause' : 'Play'}
            </button>
            {(
              [
                ['↑', 17], // W
                ['↓', 31], // S
              ] as [string, number][]
            ).map(([arrow, code]) => (
              <button
                key={code}
                onPointerDown={() => sendKey(code)}
                className="w-5 h-5 flex items-center justify-center rounded bg-muted hover:bg-accent text-muted-foreground text-[9px] transition-colors"
              >
                {arrow}
              </button>
            ))}
          </div>
        </div>
        <a
          href={gameUrl()}
          onClick={ctaClick('game', 'home-pong')}
          className="shrink-0 px-3 py-1.5 rounded border border-border text-[11px] text-foreground/80 hover:border-foreground/30 hover:text-foreground transition-colors"
        >
          Build your own →
        </a>
      </div>
    </section>
  );
}

function SnakeCard() {
  const { sim, pixels, isRunning, setIsRunning, sendDirection, keyboard } = useSnakeSimulator();
  const total = GRID * PX + (GRID - 1) * GAP;

  // Set default direction to right once ready
  const directionSetRef = useRef(false);
  useEffect(() => {
    if (sim.state.ready && !directionSetRef.current) {
      directionSetRef.current = true;
      sendDirection(1); // right (2-bit encoding: 0=up, 1=right, 2=down, 3=left)
    }
  }, [sim.state.ready, sendDirection]);

  return (
    <section
      {...keyboard.props}
      aria-label="Snake game. Focus it, then use the arrow keys to steer."
      className={`flex flex-col rounded-lg border border-border overflow-hidden bg-card ${GAME_FOCUS_RING}`}
    >
      {/* Preview: square so the grid fills the card at any width */}
      <div className="h-[320px] sm:h-[360px] flex items-center justify-center bg-black p-4 sm:p-6">
        {sim.state.ready ? (
          <svg
            viewBox={`0 0 ${total} ${total}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full"
            style={{ imageRendering: 'pixelated' }}
          >
            {pixels.map((val, i) => (
              <rect
                key={i}
                x={(i % GRID) * (PX + GAP)}
                y={Math.floor(i / GRID) * (PX + GAP)}
                width={PX}
                height={PX}
                fill={val !== 0 ? '#22c55e' : '#111'}
                rx={2}
              />
            ))}
          </svg>
        ) : (
          <div className="text-muted-foreground text-[11px] font-mono">Compiling…</div>
        )}
      </div>

      {/* Info strip, matches the circuit cards */}
      <div className="border-t border-border px-4 py-3 flex items-end justify-between gap-4">
        <div>
          <div className="text-[13px] font-semibold text-foreground">Snake</div>
          <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
            ~100 nodes · zero software
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <button
              onClick={() => {
                keyboard.focus();
                setIsRunning(!isRunning);
              }}
              disabled={!sim.state.ready}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold shadow-sm transition-colors disabled:opacity-40 ${
                isRunning
                  ? 'bg-amber-500 hover:bg-amber-400 text-white'
                  : 'bg-green-600 hover:bg-green-500 text-white'
              }`}
            >
              {isRunning ? 'Pause' : 'Play'}
            </button>
            {(
              [
                ['↑', 0],
                ['←', 3],
                ['↓', 2],
                ['→', 1],
              ] as [string, number][]
            ).map(([arrow, code]) => (
              <button
                key={code}
                onPointerDown={() => sendDirection(code)}
                className="w-5 h-5 flex items-center justify-center rounded bg-muted hover:bg-accent text-muted-foreground text-[9px] transition-colors"
              >
                {arrow}
              </button>
            ))}
          </div>
        </div>
        <a
          href={gameUrl()}
          onClick={ctaClick('game', 'home-snake')}
          className="shrink-0 px-3 py-1.5 rounded border border-border text-[11px] text-foreground/80 hover:border-foreground/30 hover:text-foreground transition-colors"
        >
          Build your own →
        </a>
      </div>
    </section>
  );
}
