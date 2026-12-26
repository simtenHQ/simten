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
import { CpuTile, SynthTile } from '@/features/landing/Showcase';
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

/** The reveal's height: the circuit's canvas, and the code beside it. */
const REVEAL_HEIGHT = 340;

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
 * opens on what it is, shows a circuit and its code as one thing, then games
 * built from nothing but gates as proof, then what it does
 * for people who write code, and how little it takes to start. The deep dives (the Claude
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
        {/* The reveal: what you wire is real code. One window, code on the
            left and the circuit on the right, as the app lays them out. */}
        <Section className="pt-4 md:pt-6 pb-4 md:pb-8">
          <div className="rounded-lg border border-border bg-card overflow-hidden shadow-sm">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-2 text-[11px] font-mono text-muted-foreground">
                half-adder.ts
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:divide-x divide-border">
              <HighlightedCode
                code={HALF_ADDER_CODE}
                className="px-4 py-4 text-[12px] font-mono leading-relaxed overflow-x-auto m-0 self-center"
              />
              <div style={{ height: REVEAL_HEIGHT }}>
                <CircuitCard circuit={HalfAdder} height={REVEAL_HEIGHT} />
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            The same half adder, in code and drawn. Flip a switch.
          </p>
        </Section>

        <Section>
          <SectionHeading
            title="Built with Simten"
            description="Games, synthesizers and CPUs, all made from logic gates."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SnakeCard />
            <PongCard />
            <SynthTile />
            <CpuTile />
          </div>
        </Section>
      </Container>

      <BentoFeatures />

      <Container>
        {/* The last questions before a click: is this different, and how much
            setup does it take? Other HDLs need a simulator, a testbench
            language and a toolchain; this needs a tab or one npm install. */}
        <Section>
          <SectionHeading title="Nothing to install" />
          <ul className="max-w-2xl space-y-3 text-base text-muted-foreground">
            <li>
              <strong className="font-semibold text-foreground">In your browser.</strong> The
              tutorial and the editor run in a tab.
            </li>
            <li>
              <strong className="font-semibold text-foreground">In your code.</strong>{' '}
              <code className="font-mono text-[14px] text-foreground">
                npm install @simten/core
              </code>
              , then simulate and test circuits in Node.
            </li>
            <li>
              <strong className="font-semibold text-foreground">With your AI assistant.</strong> Add
              the{' '}
              <Link
                to="/docs/$"
                params={{ _splat: 'mcp-integration' }}
                onClick={ctaClick('docs', 'home-mcp')}
                className="text-foreground underline underline-offset-2 hover:text-blue-500"
              >
                MCP server
              </Link>{' '}
              and Claude, Cursor or Codex can write, test and draw circuits for you.
            </li>
            <li>
              <strong className="font-semibold text-foreground">On real hardware.</strong> Export to
              Verilog and run it on an FPGA. The same parts built a{' '}
              <Link
                to="/blog/rv32i-cpu"
                onClick={ctaClick('blog', 'home-cpu')}
                className="text-foreground underline underline-offset-2 hover:text-blue-500"
              >
                RISC-V CPU that runs C
              </Link>
              .
            </li>
          </ul>
        </Section>

        {/* The page ends on the ask, not on a list. */}
        <Section>
          <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
            What will you build?
          </h2>
          <div className="mt-6">
            <Actions location="home-end" />
          </div>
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
          href="/blog/pong-in-hardware"
          onClick={ctaClick('blog', 'home-pong')}
          className="shrink-0 px-3 py-1.5 rounded border border-border text-[11px] text-foreground/80 hover:border-foreground/30 hover:text-foreground transition-colors"
        >
          How it's built →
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
          href="/blog/snake-in-hardware"
          onClick={ctaClick('blog', 'home-snake')}
          className="shrink-0 px-3 py-1.5 rounded border border-border text-[11px] text-foreground/80 hover:border-foreground/30 hover:text-foreground transition-colors"
        >
          How it's built →
        </a>
      </div>
    </section>
  );
}
