import { PALETTE_2C02 } from '@simten/core/std';
import { useEffect, useRef } from 'react';
import { usePeripheral } from '../canvas/values';
import { BaseNode } from './BaseNode';
import type { NodeData } from './NodeData';

interface PaletteDisplayNodeProps {
  data: NodeData;
  selected?: boolean;
}

/** The longest side the screen is drawn at, in CSS pixels, before zoom. */
const DRAWN_SIZE = 512;

/** How many CSS pixels a screen pixel takes: whole, so pixels stay square and sharp. */
export function pixelScale(width: number, height: number): number {
  return Math.min(16, Math.max(1, Math.floor(DRAWN_SIZE / Math.max(width, height))));
}

/**
 * Fill `rgba` (an ImageData's bytes) with `frame`, one colour index per pixel,
 * each pixel its colour from `palette`. An index past the palette's end is
 * black, and so is a pixel past the frame's end.
 */
export function paintFrame(
  rgba: Uint8ClampedArray,
  frame: Uint8Array,
  width: number,
  height: number,
  palette: readonly number[],
): void {
  for (let i = 0; i < width * height; i++) {
    const rgb = palette[frame[i]] ?? 0;
    const at = i * 4;
    rgba[at] = (rgb >> 16) & 0xff;
    rgba[at + 1] = (rgb >> 8) & 0xff;
    rgba[at + 2] = rgb & 0xff;
    rgba[at + 3] = 0xff;
  }
}

/** Before the session sends a frame: all black. */
const NO_FRAME = new Uint8Array(0);

/**
 * A frame of colour indexes. `ArrayBuffer.isView`, not `instanceof`: the frame
 * comes through the sandbox and may be another realm's Uint8Array.
 */
function isFrame(value: unknown): value is Uint8Array {
  return ArrayBuffer.isView(value) && (value as Uint8Array).BYTES_PER_ELEMENT === 1;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isPalette(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((c) => typeof c === 'number');
}

/**
 * A `PaletteDisplay`: its framebuffer drawn onto one <canvas> through its
 * palette. The session sends the frame, one colour index per pixel, with every
 * update; the canvas is repainted only when its pixels differ from the last.
 */
export function PaletteDisplayNode({ data, selected }: PaletteDisplayNodeProps) {
  const width = typeof data.arguments?.width === 'number' ? data.arguments.width : 256;
  const height = typeof data.arguments?.height === 'number' ? data.arguments.height : 240;
  const palette = isPalette(data.arguments?.palette) ? data.arguments.palette : PALETTE_2C02;
  const state = usePeripheral(data.path);
  const frame = isFrame(state) ? state : NO_FRAME;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<ImageData | null>(null);
  const shownRef = useRef<{ frame: Uint8Array; palette: readonly number[] } | null>(null);
  const scale = pixelScale(width, height);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    let image = imageRef.current;
    const resized = !image || image.width !== width || image.height !== height;
    const shown = shownRef.current;
    if (!resized && shown?.palette === palette && sameBytes(shown.frame, frame)) return;
    if (!image || resized) {
      image = context.createImageData(width, height);
      imageRef.current = image;
    }
    paintFrame(image.data, frame, width, height, palette);
    context.putImageData(image, 0, 0);
    shownRef.current = { frame, palette };
  }, [frame, width, height, palette]);

  return (
    <BaseNode
      selected={selected}
      inputPorts={data.inputNames.map((name, index) => ({ name, index, type: 'input' as const }))}
      outputPorts={data.outputNames.map((name, index) => ({
        name,
        index,
        type: 'output' as const,
      }))}
      showPortLabels={data.showPortLabels}
    >
      <div className="flex flex-col items-center gap-2">
        <div className="px-2 py-1 text-xs font-medium text-[var(--embed-text-primary)]">
          {data.label || 'PaletteDisplay'}
        </div>
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          aria-label={`${width}×${height} screen`}
          className="border-2 border-gray-700 rounded bg-black"
          style={{ width: width * scale, height: height * scale, imageRendering: 'pixelated' }}
        />
        <div className="text-xs text-[var(--embed-text-secondary)]">
          {width}&times;{height} pixels
        </div>
      </div>
    </BaseNode>
  );
}
