import { Position } from '@xyflow/react';
import React from 'react';
import { cn } from '../lib/utils';
import type { NodeData } from './NodeData';
import { OpenButton } from './OpenButton';
import { Pin } from './Pin';

export interface PortConfig {
  name: string;
  index: number;
  type: 'input' | 'output';
  connected?: boolean;
  /** Numeric port value: 0/1 for bits, full value for buses. Undefined = not driven. */
  value?: number;
}

/** Vertical room per pin, so a block with many pins grows instead of squeezing them together. */
export const PIN_PITCH = 18;
/**
 * How far a pin's dot sits outside its node, so the dot reads as a connector
 * on the edge rather than part of the outline. Shared with gates.
 */
export const PIN_OFFSET = 6;
/** Pin labels' size, shared with gates so every pin name on the canvas reads alike. */
export const PIN_LABEL_FONT_SIZE = 11;
/** Roughly one character of an 11px monospace pin label. */
export const LABEL_CHAR_WIDTH = 7;

/** Height a node needs for the busier of its two pin columns. */
export function pinColumnHeight(pinCount: number): number {
  return (pinCount + 1) * PIN_PITCH;
}

/** Room a column of pin labels needs between the node's edge and its content. */
export function pinLabelGutter(names: string[]): number {
  const longest = names.reduce((max, name) => Math.max(max, name.length), 0);
  return Math.max(32, 18 + longest * LABEL_CHAR_WIDTH);
}

const PIN_LABEL_CLASS =
  'absolute text-[11px] font-mono text-[var(--embed-text-secondary)] pointer-events-none select-none';

/**
 * Pin labels hide when their canvas is zoomed out past the point of reading
 * them. `CircuitCanvas` sets this variable on its wrapper. A variable, not an
 * ancestor selector, because the drill-down canvas renders inside the main one
 * and must follow its own zoom, not the zoom of the canvas around it.
 */
const PIN_LABEL_DISPLAY = 'var(--simten-pin-labels, block)';

// A pin is React Flow's own dot (6px, 1px ring) and these classes only colour
// it. Its size is left alone so it reads the same on boxes and gate shapes,
// and React Flow centres it on PIN_OFFSET whatever its size.
const ON = 'bg-green-500 border-green-600';

/**
 * A pin on a canvas that wires (`data-wiring` on its wrapper, from
 * `FlowCanvas`): an invisible target 10px all round, since the dot alone is
 * too small to grab, and a ring on hover. During a drag, the pin the wire
 * will snap to rings brighter (React Flow's own `connectingto valid`).
 */
const WIRING_PIN = [
  '[[data-wiring]_&]:cursor-crosshair',
  "[[data-wiring]_&]:after:absolute [[data-wiring]_&]:after:-inset-2.5 [[data-wiring]_&]:after:rounded-full [[data-wiring]_&]:after:content-['']",
  '[[data-wiring]_&]:hover:shadow-[0_0_0_3px_rgba(59,130,246,0.45)]',
  '[[data-wiring]_&.connectingto.valid]:bg-blue-500 [[data-wiring]_&.connectingto.valid]:shadow-[0_0_0_5px_rgba(59,130,246,0.75)]',
].join(' ');

/** An input pin's handle, blue once something drives it. */
export function inputHandleClass(port: PortConfig): string {
  return cn(WIRING_PIN, port.connected && 'bg-blue-500 border-blue-600');
}

/** An output pin's handle: green while it carries anything but 0, grey at 0. */
export function outputHandleClass(port: PortConfig): string {
  // Values are numeric (0/1 for bits, full value for buses).
  if (port.value === undefined) return cn(WIRING_PIN, port.connected && ON);
  return cn(WIRING_PIN, port.value === 0 ? 'bg-gray-300 border-gray-400' : ON);
}

interface BaseNodeProps {
  children: React.ReactNode;
  inputPorts?: PortConfig[];
  outputPorts?: PortConfig[];
  selected?: boolean;
  className?: string;
  showPortLabels?: boolean;
  /** The node, when it opens (`opening`): it gets a button that opens it. */
  opens?: NodeData;
}

export function BaseNode({
  children,
  inputPorts = [],
  outputPorts = [],
  selected,
  className,
  showPortLabels,
  opens,
}: BaseNodeProps) {
  return (
    <div
      className={cn(
        'group/node relative flex flex-col justify-center rounded-lg border-2 bg-[var(--embed-bg-secondary)] shadow-md transition-all',
        // A selected node's outline drops while its level zooms (`canvas/reveal.ts`).
        selected
          ? 'border-blue-500 shadow-lg [[data-zooming]_&]:border-[var(--embed-border-node)]'
          : 'border-[var(--embed-border-node)]',
        className,
      )}
      style={{ minHeight: pinColumnHeight(Math.max(inputPorts.length, outputPorts.length)) }}
    >
      {opens && <OpenButton node={opens} selected={selected} />}
      {/* Input Ports (Left Side) */}
      {inputPorts.map((port) => {
        const topPct = `${((port.index + 1) * 100) / (inputPorts.length + 1)}%`;
        return (
          <React.Fragment key={`in-${port.name}`}>
            <Pin
              type="target"
              position={Position.Left}
              id={`in-${port.name}`}
              className={inputHandleClass(port)}
              style={{ top: topPct, left: -PIN_OFFSET }}
            />
            {showPortLabels && (
              <div
                className={PIN_LABEL_CLASS}
                style={{
                  top: topPct,
                  left: '10px',
                  transform: 'translateY(-50%)',
                  display: PIN_LABEL_DISPLAY,
                }}
              >
                {port.name}
              </div>
            )}
          </React.Fragment>
        );
      })}

      {/* Node Content */}
      {/* Port labels sit inside the node, so the content needs to give them
          room or they collide with it — on a two-input gate the box is ~88px
          wide, and a symbol plus `a`/`b`/`out` does not fit in that. Each side
          is as wide as its longest label, so `timing_ctrl` gets more than `a`. */}
      <div
        className="relative px-3 py-2"
        style={
          showPortLabels
            ? {
                paddingLeft: pinLabelGutter(inputPorts.map((p) => p.name)),
                paddingRight: pinLabelGutter(outputPorts.map((p) => p.name)),
              }
            : undefined
        }
      >
        {children}
      </div>

      {/* Output Ports (Right Side) */}
      {outputPorts.map((port) => {
        const topPct = `${((port.index + 1) * 100) / (outputPorts.length + 1)}%`;
        return (
          <React.Fragment key={`out-${port.name}`}>
            <Pin
              type="source"
              position={Position.Right}
              id={`out-${port.name}`}
              className={outputHandleClass(port)}
              style={{ top: topPct, right: -PIN_OFFSET }}
            />
            {showPortLabels && (
              <div
                className={PIN_LABEL_CLASS}
                style={{
                  top: topPct,
                  right: '10px',
                  transform: 'translateY(-50%)',
                  textAlign: 'right',
                  display: PIN_LABEL_DISPLAY,
                }}
              >
                {port.name}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
