import { ctaClick } from '@simten/shared/analytics';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { Container } from '@/components/Container';
import { Section, SectionHeading } from '@/components/SectionHeading';
import { PONG_GRID, usePongSimulator } from '@/features/blog/pong-in-hardware/usePongSimulator';
import { useSnakeSimulator } from '@/features/blog/snake-in-hardware/useSnakeSimulator';
import { GAME_FOCUS_RING } from '@/lib/game-keys';
import { gameUrl } from '@/lib/game-url';
import { pageHead, softwareApplicationLd } from '@/lib/seo';

export const Route = createFileRoute('/')({
  head: () => ({
    ...pageHead({
      title: 'Simten | Build a computer in your browser',
      titleExact: true,
      description:
        'Wire logic gates into a working CPU, level by level, in your browser. Free, nothing to install. The same circuits export to Verilog and run on a real FPGA.',
      path: '/',
    }),
    scripts: [softwareApplicationLd()],
  }),
  component: LandingPage,
});

/**
 * The home page has one job: get a newcomer into level 1. The pitch, the
 * games made of gates as proof, and how far the same parts go. Everything
 * for people who write code is on /developers, behind "For developers".
 */
function LandingPage() {
  return (
    <div className="breadboard text-foreground">
      <Container className="pt-10 pb-8">
        <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.05] text-foreground">
          Build a computer in your browser.
        </h1>
        <p className="mt-4 text-base md:text-lg text-muted-foreground max-w-2xl">
          Wire logic gates into a working CPU, level by level. When wiring gets slow, write it as
          code.
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          Free, nothing to install. The same circuits run on a real FPGA.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a
            href={gameUrl()}
            onClick={ctaClick('game', 'home-hero')}
            className="inline-flex items-center rounded-full bg-foreground text-background hover:bg-foreground/90 transition-colors px-5 py-3 text-sm font-medium"
          >
            Start building →
          </a>
          <Link
            to="/developers"
            onClick={ctaClick('developers', 'home-hero')}
            className="inline-flex items-center rounded-full border border-border bg-card hover:bg-muted transition-colors px-5 py-3 text-sm font-medium text-foreground"
          >
            For developers →
          </Link>
        </div>
        {/* The game needs a wider screen; a phone gets a page that offers to
            send the link on, so say so before the tap, not after. */}
        <p className="mt-3 text-xs text-muted-foreground md:hidden">Best on a laptop or tablet.</p>
      </Container>

      <Container>
        <Section className="pt-4 md:pt-6">
          <SectionHeading title="Games made of logic gates. No CPU." />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SnakeCard />
            <PongCard />
          </div>
        </Section>

        {/* How far the same parts go. Stated as what's been built in Simten,
            not as the game's last level, which doesn't reach it yet. */}
        <Section>
          <SectionHeading
            title="How far gates go"
            description="A pipelined RISC-V CPU, built in Simten from the same kind of parts, runs programs compiled from C. It passes the official RV32I test suite."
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
