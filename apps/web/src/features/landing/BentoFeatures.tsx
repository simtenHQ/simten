/**
 * What Simten does for people who write code, as four cells: typed circuits,
 * npm packages inside a circuit, embeds, and an MCP server. On the home page,
 * after the tutorial, for the developers the reveal hooked.
 */

import { Link } from '@tanstack/react-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Container } from '@/components/Container';
import { Section } from '@/components/SectionHeading';
import { CodeWithHovers } from '@/features/splash/CodeWithHovers';

// ============================================================================
// BentoFeatures
// ----------------------------------------------------------------------------
// 3×2 grid of "what does this thing do" cells, slotted between the hero and
// the heavy demo gallery. Modeled on Vercel/Linear/Anthropic landing bento
// grids: each cell is title + one-line description + subtle arrow link +
// a visual area at the bottom. Visuals are placeholder boxes for now; the
// plan is to drop in real little mockups (stripped circuit cards, waveform
// timeline, terminal snippet, code snippet, etc.) cell-by-cell once the
// layout is approved.
// ============================================================================
export function BentoFeatures() {
  return (
    <Section>
      <Container>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-border rounded-lg overflow-hidden border border-border">
          <BentoCell
            title="Type-safe end to end"
            description="Circuits are TypeScript. Runs natively in Node, Bun, or browser: no testbench language, no codegen step."
            visual={<TypesafeBentoVisual />}
            href="/docs/component-model"
          />
          <BentoCell
            title="Bring any npm package"
            description="fast-check for property testing, D3 for visualization, the GCC RISC-V toolchain. Your circuit code is just code."
            visual={<NpmBentoVisual />}
            href="/docs/examples"
          />
          <BentoCell
            title="Drop-in embeds"
            description="One component renders a fully interactive circuit anywhere: blogs, docs, MDX. Same engine as the editor."
            visual={<EmbedsBentoVisual />}
            href="/docs/building-custom-uis"
          />
          <BentoCell
            title="Wire it to your assistant"
            description="An MCP server lets Claude, Codex, Gemini, or Cursor write, simulate, and debug circuits live in your browser: describe, generate, fix, ship."
            visual={<MCPBentoVisual />}
            href="/docs/mcp-integration"
          />
        </div>
      </Container>
    </Section>
  );
}

function BentoCell({
  title,
  description,
  visual,
  href,
}: {
  title: string;
  description: string;
  visual: ReactNode;
  href?: string;
}) {
  return (
    <div className="bg-card p-6 lg:p-8 flex flex-col">
      <h3 className="text-xl lg:text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
      <p className="mt-3 text-[14px] text-muted-foreground leading-snug">{description}</p>
      <div className="mt-5">
        {href ? (
          <Link
            to={href}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
            aria-label={`Learn more about ${title}`}
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </Link>
        ) : (
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border text-muted-foreground">
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </span>
        )}
      </div>
      <div className="mt-6 lg:mt-8 flex-1 min-h-[200px] rounded-lg border border-border/60 bg-muted/40 overflow-hidden relative">
        {visual}
      </div>
    </div>
  );
}

// "Type-safe end to end": small IDE-style card with the HalfAdder source.
// Card is wider than the cell and anchored bottom-left, so the right edge
// and top get cropped by the cell's overflow-hidden, giving the
// "you're peeking at a real editor" look from Cursor's bento. Identifiers
// inside the code body get the same hover popups as the hero block.
const TYPESAFE_SNIPPET = `import { circuit, bit, simulate } from '@simten/core';
import { Xor, And, Or } from '@simten/core/std';

const HalfAdder = circuit('HalfAdder', {
  inputs:  { a: bit, b: bit },
  outputs: { sum: bit, carry: bit },
  nodes:   { xor1: Xor, and1: And },
  connect: ({ inputs, outputs, nodes: { xor1, and1 } }) => [
    inputs.a.to(xor1.a, and1.a),
    inputs.b.to(xor1.b, and1.b),
    xor1.out.to(outputs.sum),
    and1.out.to(outputs.carry),
  ],
});

const FullAdder = circuit('FullAdder', {
  inputs:  { a: bit, b: bit, cin: bit },
  outputs: { sum: bit, cout: bit },
  nodes:   { ha1: HalfAdder, ha2: HalfAdder, or1: Or },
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

// Same engine in Node: no codegen, no testbench.
const sim = simulate(FullAdder);
sim.set({ a: 1, b: 1, cin: 1 });
console.log(sim.get('sum'), sim.get('cout')); // 1, 1`;

// "Bring any npm package": same IDE card chrome as the type-safe cell, but
// the file content swaps every ~3.5s through a handful of real npm-package
// snippets (figlet, fast-check, d3-force, GCC). All snippets render stacked
// with opacity transitions so the crossfade is smooth; only the active one
// is interactive (pointer-events-none on the rest). CodeWithHovers powers
// each snippet so the simten-API identifiers (ROM, simulate, etc.) light up
// the hover popups; non-API names (fc, figlet, forceSimulation) stay inert.
const NPM_SNIPPETS: { filename: string; code: string }[] = [
  {
    filename: 'logo-rom.ts',
    code: `// figlet: ASCII art baked into a hardware ROM
import figlet from 'figlet';
import smallFont from 'figlet/fonts/Small';
import { ROM, romFromBytes } from '@simten/core/std';

figlet.parseFont('Small', smallFont);
const banner = figlet.textSync('Simten', { font: 'Small' });
const bytes = [...banner].map(c => c.charCodeAt(0));

const Logo = ROM({ memory: romFromBytes(bytes) });`,
  },
  {
    filename: 'adder.test.ts',
    code: `// fast-check: property-test the half adder
import * as fc from 'fast-check';
import { simulate } from '@simten/core';

fc.assert(
  fc.property(fc.boolean(), fc.boolean(), (a, b) => {
    const sim = simulate(HalfAdder);
    sim.set({ a, b });
    return sim.get('sum') === (a !== b);
  })
);  // ✓ 100 random inputs passed`,
  },
  {
    filename: 'layout.ts',
    code: `// d3-force: auto-layout the circuit graph
import { forceSimulation, forceLink, forceManyBody } from 'd3-force';

const layout = forceSimulation(nodes)
  .force('link', forceLink(edges).distance(80))
  .force('charge', forceManyBody().strength(-220))
  .stop()
  .tick(300);

for (const n of layout.nodes()) editor.move(n.id, n.x, n.y);`,
  },
  {
    filename: 'boot.ts',
    code: `// GCC: compile Rust to RISC-V bytes, drop into ROM
import { execSync } from 'child_process';
import { ROM, romFromBytes } from '@simten/core/std';

execSync('cargo build --target riscv32i-unknown-none-elf');
const bin = readFileSync('target/.../boot.bin');

const Boot = ROM({ memory: romFromBytes([...bin]) });`,
  },
];

function NpmBentoVisual() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Respect reduced-motion: hold the first snippet, no cycling.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % NPM_SNIPPETS.length), 3500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="absolute inset-0 flex items-start p-4">
      <div className="relative w-[540px] flex-shrink-0 rounded-md border border-border bg-card shadow-md -mr-8">
        {/* Tab bar: filename swaps with the snippet. Single mount, content
            switches in place (no opacity tricks needed; the swap is fast
            enough that the bar just feels like a tab change). */}
        <div className="flex items-center h-7 px-3 border-b border-border bg-muted/60 gap-2">
          <div className="flex gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
            <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
            <span className="w-2 h-2 rounded-full bg-[#28c840]" />
          </div>
          <span className="text-[10px] font-mono text-muted-foreground transition-opacity duration-300">
            {NPM_SNIPPETS[index].filename}
          </span>
        </div>

        {/* Stacked snippets: all rendered, only the active one is visible
            and interactive. Min-height locks the card so the layout doesn't
            jump as snippets of different lengths cycle through. */}
        <div className="relative" style={{ minHeight: 200 }}>
          {NPM_SNIPPETS.map((snip, i) => (
            <div
              key={i}
              className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
                i === index ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              aria-hidden={i !== index}
            >
              <CodeWithHovers
                code={snip.code}
                enabled={i === index}
                className="text-[10.5px] font-mono leading-relaxed whitespace-pre py-2.5 px-3 m-0"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// "Drop-in embeds": static IDE card showing the import + the JSX usage.
// Mirrors the snippet in the embed CTA section further down the page so
// the reader sees the same shape in both places.
const EMBED_SNIPPET = `import { CircuitCanvas, useSimulation } from '@simten/react';
import { HalfAdder } from './half-adder';

// Live, interactive hardware in a few lines.
export default function Post() {
  const sim = useSimulation(HalfAdder);
  return (
    <article>
      <p>Here's a half adder you can poke at:</p>
      <CircuitCanvas simulation={sim} />
    </article>
  );
}`;

function EmbedsBentoVisual() {
  return (
    <div className="absolute inset-0 flex items-start p-4">
      <div className="w-[520px] flex-shrink-0 rounded-md border border-border bg-card shadow-md -mr-8">
        <div className="flex items-center h-7 px-3 border-b border-border bg-muted/60 gap-2">
          <div className="flex gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
            <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
            <span className="w-2 h-2 rounded-full bg-[#28c840]" />
          </div>
          <span className="text-[10px] font-mono text-muted-foreground">blog/post.tsx</span>
        </div>
        <CodeWithHovers
          code={EMBED_SNIPPET}
          className="text-[10.5px] font-mono leading-relaxed whitespace-pre py-2.5 px-3 m-0"
        />
      </div>
    </div>
  );
}

// "Composable to the gate": nested cards illustrating drilldown. The
// outermost is a FullAdder; you "open it" to see a HalfAdder inside; open
// THAT to see an Xor; open Xor to see the underlying Nand gate. Each
// layer carries the same pulsing inspect badge used on real composite
// nodes in the editor, so the visual reuses the page's vocabulary.

// "Wire it to Claude": dark terminal card snapshotting the MCP install +
// a tiny scripted Claude exchange (one prompt, two tool calls, a result).
// Intentionally dark so it stands out against the light cell background;
// mirrors the hero's TerminalWindow palette so the page reads as one
// design language. Same anchoring as the other code cells.
function MCPBentoVisual() {
  return (
    <div className="absolute inset-0 flex items-start p-4">
      <div className="w-[520px] flex-shrink-0 rounded-md border border-[#30363d] shadow-md -mr-8 overflow-hidden bg-[#0d1117]">
        <div className="flex items-center h-7 px-3 border-b border-[#30363d] bg-[#161b22] gap-2">
          <div className="flex gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
            <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
            <span className="w-2 h-2 rounded-full bg-[#28c840]" />
          </div>
          <span className="text-[10px] font-mono text-gray-500">terminal</span>
          <div className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[9px] text-emerald-400">
            <span className="h-1 w-1 rounded-full bg-emerald-400" />
            MCP connected
          </div>
        </div>
        <div className="px-3 py-3 font-mono text-[11px] leading-relaxed text-gray-300 space-y-0.5">
          <div className="text-gray-500">
            ${' '}
            <span className="text-gray-200">
              claude mcp add --scope user simten npx @simten/mcp
            </span>
          </div>
          <div className="text-emerald-400">✓ added simten</div>
          <div className="h-2" />
          <div className="flex items-start gap-2">
            <span className="text-gray-500 shrink-0">&gt;</span>
            <span className="text-gray-100">Build me a 2-bit counter with a reset.</span>
          </div>
          <div className="h-1" />
          <div className="flex items-start gap-2 text-gray-500">
            <span className="text-blue-400 shrink-0">&gt;</span>
            <span>write_circuit (simten)</span>
          </div>
          <div className="pl-5 text-gray-500">5 nodes, 9 connections, 0 errors</div>
          <div className="flex items-start gap-2 text-gray-500">
            <span className="text-blue-400 shrink-0">&gt;</span>
            <span>simulate_circuit (simten)</span>
          </div>
          <div className="pl-5 text-gray-500">simulation ready · counts 00 → 01 → 10 → 11</div>
          <div className="h-1" />
          <div className="text-gray-400">
            Your counter is live. Click <span className="text-gray-200">Tick</span> to advance.
          </div>
        </div>
      </div>
    </div>
  );
}

function TypesafeBentoVisual() {
  return (
    <div className="absolute inset-0 flex items-start p-4">
      {/* Inner "editor" card, fixed width wider than the cell and anchored
          top-left, with a negative right margin to extend further past the
          right edge. The snippet is long enough that the bottom of the
          card spills past the cell floor too, so both edges visibly clip
          (the Cursor "peek-through-the-frame" effect). */}
      <div className="w-[540px] flex-shrink-0 rounded-md border border-border bg-card shadow-md -mr-8">
        <div className="flex items-center h-7 px-3 border-b border-border bg-muted/60 gap-2">
          <div className="flex gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
            <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
            <span className="w-2 h-2 rounded-full bg-[#28c840]" />
          </div>
          <span className="text-[10px] font-mono text-muted-foreground">adders.ts</span>
        </div>
        <CodeWithHovers
          code={TYPESAFE_SNIPPET}
          className="text-[10.5px] font-mono leading-relaxed whitespace-pre py-2.5 px-3 m-0"
        />
      </div>
    </div>
  );
}
