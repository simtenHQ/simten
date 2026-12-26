import { bit, circuit } from '@simten/core';
import { And, DFlipFlop, Or, Xor } from '@simten/core/std';
import { ctaClick } from '@simten/shared/analytics';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CircuitCard } from '@/components/CircuitCard';
import { Container } from '@/components/Container';
import { HighlightedCode } from '@/components/HighlightedCode';
import { Section, SectionHeading } from '@/components/SectionHeading';
import { RV32IDebuggerPreview } from '@/features/cpu-debugger/RV32IDebuggerPreview';
import { ClaudeDemoSection } from '@/features/splash/ClaudeDemoSection';
import { pageHead } from '@/lib/seo';

/**
 * Simten for developers: the framework under the game. Everything the home
 * page used to pitch to people who write code (TypeScript circuits, npm
 * packages, embeds, an MCP server, the drill-down, time travel, Verilog out
 * to an FPGA) lives here, so the home page can do one job: get a newcomer
 * into level 1. "For developers" on the home page links here.
 */
export const Route = createFileRoute('/developers')({
  head: () =>
    pageHead({
      title: 'Simten for developers | Hardware in TypeScript',
      titleExact: true,
      description:
        'Write digital circuits in TypeScript, test them with npm, and run them on an FPGA. Embeds, an MCP server, drill-down, time travel and Verilog export.',
      path: '/developers',
    }),
  component: DevelopersPage,
});

function DevelopersPage() {
  return (
    <div className="breadboard text-foreground">
      <Container className="pt-10">
        <p className="text-sm font-medium text-muted-foreground">Simten for developers</p>
        <h1 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.05] md:leading-[1.1] text-foreground">
          Write hardware in TypeScript. Test it with npm. Run it on an FPGA.
        </h1>
        <p className="mt-4 text-sm md:text-base text-muted-foreground max-w-2xl">
          The game is built on it: every level is a circuit in this framework.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            to="/docs/$"
            params={{ _splat: '' }}
            onClick={ctaClick('docs', 'developers-hero')}
            className="inline-flex items-center rounded-full bg-foreground text-background hover:bg-foreground/90 transition-colors px-5 py-3 text-sm font-medium"
          >
            Read the docs →
          </Link>
          <a
            href="https://github.com/simtenHQ/simten"
            onClick={ctaClick('github', 'developers-hero')}
            className="inline-flex items-center rounded-full border border-border bg-card hover:bg-muted transition-colors px-5 py-3 text-sm font-medium text-foreground"
          >
            GitHub
          </a>
        </div>
      </Container>
      <ClaudeDemoSection autoPlay showActions={false} />
      <div className="relative md:animate-in md:fade-in md:duration-700 overflow-hidden">
        <Container className="relative">
          {/* Then the heavy proof, the RV32I CPU, for the range: the games
            show it is real, this shows how far it goes. */}
          <Section>
            <SectionHeading
              title="Scale to real-world complexity"
              description="The framework already runs heavy systems in the browser: for example, a 5-stage pipelined RISC-V CPU executing GCC-compiled C, C++, and Rust."
              cta={
                <Link
                  to="/cpu/rv32i"
                  className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Open the RV32I debugger →
                </Link>
              }
            />

            {/* RV32I CPU debugger demo */}
            <div>
              <div className="rounded-lg border border-border bg-card shadow-sm overflow-hidden h-auto sm:h-[520px]">
                <RV32IDebuggerPreview />
              </div>

              {/* Conformance receipt. Honest framing per the harness README:
                simulation vs Spike, not silicon certification. */}
              <a
                href="https://github.com/simtenHQ/simten/blob/main/hardware/ulx3s/projects/cpu/archtest/README.md"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-[13px] font-medium text-foreground/90 shadow-sm transition-colors hover:border-emerald-500/40 hover:text-foreground"
              >
                <svg
                  className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M2.5 6.4 5 8.9 9.5 3.4" />
                </svg>
                Passes the official riscv-arch-test RV32I suite (38/38), signature-matched against
                Spike (in sim)
                <span aria-hidden="true" className="text-muted-foreground/70">
                  ↗
                </span>
              </a>
            </div>
          </Section>
        </Container>

        <Container className="relative">
          {/* Drilldown: the claim the whole project rests on, shown rather than stated. */}
          <Section>
            <div className="rounded-lg border border-border overflow-hidden bg-card">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.5fr]">
                {/* Left: explanation */}
                <div className="flex flex-col justify-center px-6 py-8 sm:px-8 sm:border-r border-border">
                  <div className="inline-flex items-center gap-2 mb-4">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 shadow-sm shadow-blue-500/30">
                      <svg
                        className="h-3.5 w-3.5 text-white"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      >
                        <circle cx="6.5" cy="6.5" r="4.5" />
                        <line x1="10" y1="10" x2="14" y2="14" />
                      </svg>
                    </span>
                    <span className="text-[11px] font-medium text-blue-400 uppercase tracking-wider">
                      Drill-down
                    </span>
                  </div>
                  <h3 className="text-2xl sm:text-3xl font-semibold text-foreground tracking-tight leading-[1.15] mb-4">
                    Explore inside any component
                  </h3>
                  <p className="text-[15px] text-foreground/75 leading-snug mb-5">
                    Every composite is explorable. Double-click the pulsing{' '}
                    <span className="relative inline-flex align-middle h-5 w-5 items-center justify-center">
                      <span className="absolute inset-0 rounded-full bg-blue-400/30 animate-[ping_2s_cubic-bezier(0,0,0.2,1)_infinite]" />
                      <span className="relative flex h-4 w-4 items-center justify-center rounded-full bg-blue-500">
                        <svg
                          className="h-2.5 w-2.5 text-white"
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        >
                          <circle cx="6.5" cy="6.5" r="4.5" />
                          <line x1="10" y1="10" x2="14" y2="14" />
                        </svg>
                      </span>
                    </span>{' '}
                    badge to open its internals, with full simulation and nested drill-down.
                  </p>
                  <div className="space-y-2 text-[12px] text-muted-foreground">
                    <div className="flex items-start gap-2">
                      <span className="text-blue-400 mt-0.5">1.</span>
                      <span>
                        Double-click <strong className="text-foreground/80">fa</strong> (FullAdder)
                        to see its two HalfAdders
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-blue-400 mt-0.5">2.</span>
                      <span>
                        Double-click a <strong className="text-foreground/80">HalfAdder</strong> to
                        see its XOR + AND gates
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-blue-400 mt-0.5">3.</span>
                      <span>Toggle switches: signals propagate through every level</span>
                    </div>
                  </div>
                </div>

                {/* Right: live circuit */}
                <div style={{ height: 320 }}>
                  <CircuitCard circuit={DrilldownFullAdder} height={320} />
                </div>
              </div>
            </div>
          </Section>

          {/* Time travel is temporal, so prose cannot carry it. */}
          <Section>
            <div className="rounded-lg border border-border overflow-hidden bg-card">
              <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_1fr]">
                {/* Left: live circuit with full clock controls + time-travel */}
                <CircuitCard circuit={ShiftRegister4} height={340} initialInputs={{ din: 1 }} />

                {/* Right: explanation */}
                <div className="flex flex-col justify-center px-6 py-8 sm:px-8 sm:border-l border-border">
                  <div className="inline-flex items-center gap-2 mb-4">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 shadow-sm shadow-amber-500/30">
                      <svg
                        className="h-3.5 w-3.5 text-white"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      >
                        <circle cx="8" cy="8" r="6" />
                        <polyline points="8 4 8 8 11 10" />
                      </svg>
                    </span>
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                      Time-travel
                    </span>
                  </div>
                  <h3 className="text-2xl sm:text-3xl font-semibold text-foreground tracking-tight leading-[1.15] mb-4">
                    Rewind any clock cycle
                  </h3>
                  <p className="text-[15px] text-foreground/75 leading-snug mb-5">
                    Sequential circuits record every state. Step forward, spot something wrong, step
                    back to the exact cycle it happened. No printf debugging, just rewind.
                  </p>
                  <div className="space-y-2 text-[12px] text-muted-foreground/80">
                    <div className="flex items-start gap-2">
                      <span className="text-amber-600 dark:text-amber-400 mt-0.5">1.</span>
                      <span>
                        Toggle the <strong className="text-foreground">switch</strong> on, then{' '}
                        <strong className="text-foreground">Tick</strong> a few times
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-amber-600 dark:text-amber-400 mt-0.5">2.</span>
                      <span>Watch the bit ripple through the four flip-flop stages</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-amber-600 dark:text-amber-400 mt-0.5">3.</span>
                      <span>
                        Use <strong className="text-foreground">◀ ▶</strong> to scrub back and
                        forth; every cycle is preserved
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Section>

          {/* Verilog Export, honest framing */}
          <Section>
            <SectionHeading
              title="Export to Verilog"
              description="Synthesizable primitives export to structural Verilog. The RV32I CPU and Snake both run on a real ULX3S FPGA, with the CPU cross-validated against Icarus Verilog cycle-by-cycle."
              cta={
                <Link
                  to="/docs/$"
                  params={{ _splat: 'hardware' }}
                  className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Setup &amp; how it works →
                </Link>
              }
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* TypeScript side */}
              <div className="rounded-lg border border-border bg-card overflow-hidden">
                <div className="px-3 py-1.5 border-b border-border text-[10px] text-muted-foreground font-mono">
                  circuit.ts
                </div>
                <HighlightedCode
                  code={`const HalfAdder = circuit('HalfAdder', {
  inputs: { a: bit, b: bit },
  outputs: { sum: bit, carry: bit },
  nodes: { xor1: Xor, and1: And },
  connect: ({ inputs, outputs, nodes: { xor1, and1 } }) => [
    inputs.a.to(xor1.a, and1.a),
    inputs.b.to(xor1.b, and1.b),
    xor1.out.to(outputs.sum),
    and1.out.to(outputs.carry),
  ],
});`}
                  className="px-4 py-3 text-[11px] font-mono leading-relaxed overflow-x-auto m-0"
                />
              </div>
              {/* Verilog side */}
              <div className="rounded-lg border border-border bg-card overflow-hidden">
                <div className="px-3 py-1.5 border-b border-border flex items-center justify-between">
                  <span className="text-[10px] text-muted-foreground font-mono">HalfAdder.v</span>
                  <span className="text-[9px] text-emerald-600 dark:text-emerald-400 font-medium">
                    ✓ verified against Icarus Verilog
                  </span>
                </div>
                <pre className="px-4 py-3 text-[11px] font-mono text-muted-foreground leading-relaxed overflow-x-auto">
                  <span className="text-muted-foreground">{'`timescale 1ns / 1ps\n\n'}</span>
                  <span className="text-violet-400">{'module'}</span>
                  {' HalfAdder (\n'}
                  {'  '}
                  <span className="text-violet-400">{'input'}</span>
                  {' a,\n'}
                  {'  '}
                  <span className="text-violet-400">{'input'}</span>
                  {' b,\n'}
                  {'  '}
                  <span className="text-violet-400">{'output'}</span>
                  {' sum,\n'}
                  {'  '}
                  <span className="text-violet-400">{'output'}</span>
                  {' carry\n'}
                  {');\n\n'}
                  {'  '}
                  <span className="text-violet-400">{'wire'}</span>
                  {' w_xor1_out;\n'}
                  {'  '}
                  <span className="text-violet-400">{'wire'}</span>
                  {' w_and1_out;\n\n'}
                  {'  '}
                  <span className="text-blue-600 dark:text-blue-400">{'assign'}</span>
                  {' w_xor1_out = a ^ b;\n'}
                  {'  '}
                  <span className="text-blue-600 dark:text-blue-400">{'assign'}</span>
                  {' w_and1_out = a & b;\n\n'}
                  {'  '}
                  <span className="text-blue-600 dark:text-blue-400">{'assign'}</span>
                  {' sum = w_xor1_out;\n'}
                  {'  '}
                  <span className="text-blue-600 dark:text-blue-400">{'assign'}</span>
                  {' carry = w_and1_out;\n\n'}
                  <span className="text-violet-400">{'endmodule'}</span>
                </pre>
              </div>
            </div>
          </Section>
        </Container>
      </div>
    </div>
  );
}

const HalfAdder = circuit('HalfAdder', {
  inputs: { a: bit, b: bit },
  outputs: { sum: bit, carry: bit },
  nodes: { xor1: Xor, and1: And },
  connect: ({ inputs, outputs, nodes: { xor1, and1 } }) => [
    inputs.a.to(xor1.a, and1.a),
    inputs.b.to(xor1.b, and1.b),
    xor1.out.to(outputs.sum),
    and1.out.to(outputs.carry),
  ],
});

const DrilldownFullAdder = circuit('FullAdder', {
  inputs: { a: bit, b: bit, cin: bit },
  outputs: { sum: bit, cout: bit },
  nodes: { ha1: HalfAdder, ha2: HalfAdder, or1: Or },
  connect: ({ inputs, outputs, nodes: { ha1, ha2, or1 } }) => [
    inputs.a.to(ha1.a),
    inputs.b.to(ha1.b),
    ha1.sum.to(ha2.a),
    inputs.cin.to(ha2.b),
    ha2.sum.to(outputs.sum),
    ha1.carry.to(or1.a),
    ha2.carry.to(or1.b),
    or1.out.to(outputs.cout),
  ],
});

const ShiftRegister4 = circuit('ShiftRegister4', {
  inputs: { din: bit },
  outputs: { q0: bit, q1: bit, q2: bit, q3: bit },
  nodes: { ff0: DFlipFlop(), ff1: DFlipFlop(), ff2: DFlipFlop(), ff3: DFlipFlop() },
  connect: ({ inputs, outputs, nodes: { ff0, ff1, ff2, ff3 } }) => [
    inputs.din.to(ff0.d),
    ff0.q.to(ff1.d, outputs.q0),
    ff1.q.to(ff2.d, outputs.q1),
    ff2.q.to(ff3.d, outputs.q2),
    ff3.q.to(outputs.q3),
  ],
});
