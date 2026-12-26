/**
 * Showcase tiles beside Snake and Pong on the home page: the synthesizer and
 * the RISC-V CPU, the same shape as the game cards, so "Built with Simten"
 * reads as a range rather than two games.
 *
 * Both stay light until wanted. The synth's voice compiles only once the tile
 * scrolls near the screen, so Play can start the sound inside the click (a
 * browser only plays audio from a user gesture). The CPU is the scripted
 * replay from the old landing page, no simulator at all, cropped by the tile
 * with a fade, the way the developer cards crop their code windows.
 */

import { useSimulation } from '@simten/react';
import { ctaClick } from '@simten/shared/analytics';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { buildVoice, DEFAULT_ENV_STEP, WAVES } from '@/features/blog/synth-in-hardware/circuits';
import { Scope } from '@/features/blog/synth-in-hardware/Scope';
import { useLiveVoice } from '@/features/blog/synth-in-hardware/useLiveVoice';
import { RV32IDebuggerPreview } from '@/features/cpu-debugger/RV32IDebuggerPreview';

const WAVE_LABELS: Record<(typeof WAVES)[number], string> = {
  sine: 'Sine',
  triangle: 'Tri',
  square: 'Square',
  saw: 'Saw',
};

/** No time travel on a tile: the voice is sampled in chunks for the speakers. */
const SYNTH_OPTIONS = { history: 0 };

/** A tile: the picture on top, its name and controls underneath, like the game cards. */
function Tile({
  visual,
  name,
  detail,
  controls,
  post,
  location,
}: {
  visual: ReactNode;
  name: string;
  detail: string;
  controls?: ReactNode;
  post: string;
  location: string;
}) {
  return (
    <section className="flex flex-col rounded-lg border border-border overflow-hidden bg-card">
      <div className="relative h-[320px] sm:h-[360px] overflow-hidden bg-black">{visual}</div>
      <div className="border-t border-border px-4 py-3 flex items-end justify-between gap-4">
        <div>
          <div className="text-[13px] font-semibold text-foreground">{name}</div>
          <div className="text-[11px] text-muted-foreground font-mono mt-0.5">{detail}</div>
          {controls && <div className="flex flex-wrap items-center gap-1.5 mt-2">{controls}</div>}
        </div>
        <a
          href={post}
          onClick={ctaClick('blog', location)}
          className="shrink-0 px-3 py-1.5 rounded border border-border text-[11px] text-foreground/80 hover:border-foreground/30 hover:text-foreground transition-colors"
        >
          How it's built →
        </a>
      </div>
    </section>
  );
}

/** True once `ref` has come within a screen of the viewport, and from then on. */
function useNearScreen(ref: React.RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: '100% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near]);
  return near;
}

/** The voice itself, mounted once the tile is near: compiles, then plays on Play. */
function LiveSynth({ wave, setWave }: { wave: number; setWave: (w: number) => void }) {
  const voice = useMemo(() => buildVoice(), []);
  const { state, actions } = useSimulation(voice, SYNTH_OPTIONS);
  const { playing, toggle, stop, scope } = useLiveVoice(actions.sample, {
    wave,
    decay: DEFAULT_ENV_STEP,
  });
  // Leaving the page stops the sound with it. Through a ref, so a new `stop`
  // from a re-render doesn't run the cleanup and cut the sound off mid-play.
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => () => stopRef.current(), []);
  return (
    <Tile
      name="Synthesizer"
      detail="an oscillator, a wavetable ROM and an envelope · sound out"
      post="/blog/synth-in-hardware"
      location="home-synth"
      visual={
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
          <Scope samples={scope} className="w-full h-40 block" />
          {!playing && (
            <div className="mt-3 text-[11px] font-mono text-muted-foreground">
              {state.ready ? 'Press Play to hear it' : 'Compiling…'}
            </div>
          )}
        </div>
      }
      controls={
        <>
          <button
            type="button"
            onClick={toggle}
            disabled={!state.ready}
            className={`px-4 py-1.5 rounded-md text-xs font-semibold shadow-sm transition-colors disabled:opacity-40 ${
              playing
                ? 'bg-amber-500 hover:bg-amber-400 text-white'
                : 'bg-green-600 hover:bg-green-500 text-white'
            }`}
          >
            {playing ? 'Stop' : 'Play'}
          </button>
          {WAVES.map((w, i) => (
            <button
              key={w}
              type="button"
              onClick={() => setWave(i)}
              className={`px-2 h-6 rounded text-[10px] transition-colors ${
                wave === i
                  ? 'bg-accent text-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-accent'
              }`}
            >
              {WAVE_LABELS[w]}
            </button>
          ))}
        </>
      }
    />
  );
}

export function SynthTile() {
  const holder = useRef<HTMLDivElement>(null);
  const near = useNearScreen(holder);
  const [wave, setWave] = useState(3);
  return (
    <div ref={holder}>
      {near ? (
        <LiveSynth wave={wave} setWave={setWave} />
      ) : (
        <Tile
          name="Synthesizer"
          detail="an oscillator, a wavetable ROM and an envelope · sound out"
          post="/blog/synth-in-hardware"
          location="home-synth"
          visual={null}
        />
      )}
    </div>
  );
}

/** Fades the cropped replay out along its right and bottom edges. */
const CROP_FADE =
  'linear-gradient(to right, black 70%, transparent), linear-gradient(to bottom, black 70%, transparent)';

export function CpuTile() {
  return (
    <Tile
      name="RISC-V CPU"
      detail="5-stage pipeline · runs compiled C and Rust"
      post="/blog/rv32i-cpu"
      location="home-cpu"
      visual={
        <div
          className="absolute left-0 top-0 w-[1100px] p-4 bg-card"
          style={{
            zoom: 0.62,
            maskImage: CROP_FADE,
            WebkitMaskImage: CROP_FADE,
            maskComposite: 'intersect',
            WebkitMaskComposite: 'source-in',
          }}
        >
          <RV32IDebuggerPreview />
        </div>
      }
    />
  );
}
