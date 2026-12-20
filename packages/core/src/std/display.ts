/**
 * Standard Library — Display Components
 */

import { bit, bus, mem } from '../circuit/bit-bus.js';
import type { MemoryAccess } from '../circuit/builder-types.js';
import { circuit } from '../circuit/circuit.js';
import { paletteFrame } from './palette.js';
import { bufferText, TEXT_BUFFER, type TextTick } from './text-buffer.js';

// All components in this file model simulation-only peripherals. They're tagged
// `meta.synthesizable: false` so the synth checker skips their eval bodies and
// the sandbox exposes the simulation state of any node on their bus to the
// main frame — the sim analog of memory-mapped framebuffers / debug peripherals.

/**
 * 4-bit seven-segment display. Renders the input value (0–15) as a hex
 * digit on the canvas. Simulation-only peripheral — not synthesizable to
 * Verilog.
 *
 * **Input:** `in` — `bus(4)`
 *
 * **Example:**
 * ```ts
 * circuit('NibbleDisplay', {
 *   inputs:  { value: bus(4) },
 *   nodes:   { seg: SevenSegment },
 *   connect: ({ inputs, nodes: { seg } }) => [
 *     inputs.value.to(seg.in),
 *   ],
 * })
 * ```
 */
export const SevenSegment = circuit('SevenSegment', {
  inputs: { in: bus(4) },
  meta: {
    category: 'display',
    icon: '7',
    description: '4-bit seven-segment display',
    synthesizable: false,
  },
});

/**
 * Hexadecimal display. Renders its input as hex digits on the canvas.
 * Simulation-only peripheral — not synthesizable to Verilog.
 *
 * **Input:** `in` — `bus(width)`, default `bus(8)`. Pass `width` for wider
 * values; a 16-bit value in a default display loses its high byte.
 *
 * **Example:**
 * ```ts
 * circuit('ByteDisplay', {
 *   inputs:  { value: bus(8) },
 *   nodes:   { hex: HexDisplay() },
 *   connect: ({ inputs, nodes: { hex } }) => [
 *     inputs.value.to(hex.in),
 *   ],
 * })
 * ```
 */
export const HexDisplay = circuit('HexDisplay', ({ width = 8 }: { width?: number } = {}) => ({
  inputs: { in: bus(width) },
  meta: {
    category: 'display',
    icon: '0xFF',
    description: 'Hexadecimal display',
    synthesizable: false,
  },
}));

/**
 * Pixel display. Memory-mapped framebuffer — wire its `addrB` port to the
 * address bus of a RAM/ROM, and `dataIn` to the data bus, and the canvas
 * displays the framebuffer contents. Simulation-only peripheral — not
 * synthesizable to Verilog.
 *
 * **Input:** `dataIn` — `bus(8)` (pixel data from framebuffer)
 * **Output:** `addrB` — `bus(16)` (address driven by scan logic)
 *
 * **Example:** RAM-backed screen
 * ```ts
 * circuit('Display', {
 *   nodes: { ram: RAM, screen: Screen },
 *   connect: ({ nodes: { ram, screen } }) => [
 *     screen.addrB.to(ram.addr),
 *     ram.data_out.to(screen.dataIn),
 *   ],
 * })
 * ```
 */
export const Screen = circuit('Screen', (_opts?: { width?: number; height?: number }) => ({
  inputs: { dataIn: bus(8) },
  outputs: { addrB: bus(16) },
  state: { memory: new Map<number, number>() },
  meta: { category: 'display', icon: '🖥️', description: 'Pixel display', synthesizable: false },
  eval: () => ({ addrB: 0 }),
}));

/**
 * Hardware-accurate raster display with scan counters. Like `Screen`, but
 * also exposes the current scan position (`scanX`, `scanY`) and blanking
 * signals (`hblank`, `vblank`) so your circuit can implement per-pixel
 * logic, sprites, or CRT-style effects. Simulation-only peripheral — not
 * synthesizable to Verilog.
 *
 * **Input:** `dataIn` — `bus(8)`
 * **Outputs:** `addrB` — `bus(16)`; `scanX`, `scanY` — `bus(8)`;
 * `hblank`, `vblank` — `bit`
 */
export const RasterDisplay = circuit(
  'RasterDisplay',
  (_opts?: { width?: number; height?: number }) => ({
    inputs: { dataIn: bus(8) },
    outputs: { addrB: bus(16), scanX: bus(8), scanY: bus(8), hblank: bit, vblank: bit },
    state: { memory: new Map<number, number>() },
    meta: {
      category: 'display',
      icon: '📺',
      description: 'Hardware-accurate raster display with scan counters',
      synthesizable: false,
    },
    eval: () => ({ addrB: 0, scanX: 0, scanY: 0, hblank: 0, vblank: 0 }),
  }),
);

/** What PaletteDisplay's `onTick` reads: its pins, its pixels and its size options. */
interface PaletteTick {
  x: number;
  y: number;
  color: number;
  we: number;
  pixels: MemoryAccess;
  width?: number;
  height?: number;
}

/** Bits needed to address `count` positions (at least 1). */
const bitsFor = (count: number): number => Math.max(1, Math.ceil(Math.log2(count)));

/**
 * Colour pixel display. Each clock edge with `we` high writes colour `color`
 * (a 6-bit palette index) to pixel (`x`, `y`); writes outside the screen are
 * ignored. The canvas draws the framebuffer through `palette`. Built for a
 * video chip that outputs one pixel per dot: drive `x`/`y` from its dot and
 * line counters and `we` from its visible-area signal. Simulation-only peripheral — not synthesizable to Verilog.
 *
 * **Inputs:** `x` — `bus(⌈log2 width⌉)`; `y` — `bus(⌈log2 height⌉)`;
 * `color` — `bus(6)`; `we` — `bit`
 *
 * **Options:** `width` (default 256), `height` (default 240), `palette` —
 * up to 64 colours as `0xRRGGBB` (default `PALETTE_2C02`); an index past the
 * end draws black.
 *
 * **Example:** one pixel per clock
 * ```ts
 * circuit('Video', {
 *   inputs:  { x: bus(8), y: bus(8), color: bus(6), visible: bit },
 *   nodes:   { tv: PaletteDisplay() },
 *   connect: ({ inputs, nodes: { tv } }) => [
 *     inputs.x.to(tv.x),
 *     inputs.y.to(tv.y),
 *     inputs.color.to(tv.color),
 *     inputs.visible.to(tv.we),
 *   ],
 * })
 * ```
 */
export const PaletteDisplay = circuit(
  'PaletteDisplay',
  ({
    width = 256,
    height = 240,
  }: {
    width?: number;
    height?: number;
    palette?: readonly number[];
  } = {}) => ({
    inputs: { x: bus(bitsFor(width)), y: bus(bitsFor(height)), color: bus(6), we: bit },
    // The framebuffer: one colour index per pixel, row by row.
    state: { pixels: mem(width * height, 6) },
    onTick: ({ x, y, color, we, pixels, width = 256, height = 240 }: PaletteTick) => {
      if (we && x < width && y < height) pixels[y * width + x] = color & 0x3f;
      return { pixels };
    },
    // The canvas gets the frame, one colour index per pixel, not the memory.
    view: paletteFrame,
    meta: {
      category: 'display',
      icon: '🎨',
      description: 'Colour pixel display',
      synthesizable: false,
    },
  }),
);

/**
 * Text console output. Append-only ASCII terminal — write a byte with
 * `we` high to push a character. Byte 0 (NUL) is ignored; byte 12 (FF)
 * clears the screen. Buffer holds the most recent 4 KB. Simulation-only
 * peripheral — not synthesizable to Verilog.
 *
 * **Inputs:** `data` — `bus(8)`; `we` — `bit`
 *
 * **Example:** UART-style print
 * ```ts
 * circuit('PrintByte', {
 *   inputs:  { ch: bus(8), strobe: bit },
 *   nodes:   { c: Console },
 *   connect: ({ inputs, nodes: { c } }) => [
 *     inputs.ch.to(c.data),
 *     inputs.strobe.to(c.we),
 *   ],
 * })
 * ```
 */
export const Console = circuit('Console', {
  inputs: { data: bus(8), we: bit },
  // The last 4 KB written, as a ring: `head` is where the next byte goes and
  // `length` how many are held. The canvas reads it back with `bufferText`.
  state: { text: mem(TEXT_BUFFER, 8), head: 0, length: 0 },
  onTick: ({ data, we, text, head, length }: TextTick) => {
    if (!we) return { text, head, length };
    const byte = data & 0xff;
    // ASCII control bytes that don't append a printable character:
    //   0  (NUL): no-op, lets ROMs use 0 as a safe filler
    //   12 (FF):  form feed, clears the terminal (one-shot redraw pattern)
    if (byte === 0) return { text, head, length };
    if (byte === 12) return { text, head: 0, length: 0 };
    text[head] = byte;
    return { text, head: (head + 1) & 4095, length: Math.min(length + 1, 4096) };
  },
  view: bufferText,
  meta: {
    category: 'display',
    icon: '📟',
    description: 'Text console output',
    synthesizable: false,
  },
});
