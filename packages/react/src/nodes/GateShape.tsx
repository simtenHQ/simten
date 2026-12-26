import { Position } from '@xyflow/react';
import { useContext } from 'react';
import {
  inputHandleClass,
  outputHandleClass,
  PIN_LABEL_FONT_SIZE,
  PIN_OFFSET,
  type PortConfig,
} from './BaseNode';
import {
  GATE_LABEL_HEIGHT,
  GATE_WIDTH,
  gateGeometry,
  gateHeight,
  pinNameInset,
} from './gate-shapes';
import type { NodeData } from './NodeData';
import { OpenButton } from './OpenButton';
import { PictureContext, Pin } from './Pin';

interface GateShapeProps {
  componentRef: string;
  /** The node's name in the circuit, shown above the shape when it says more than the gate. */
  label?: string;
  /** The gate's width or input count, from its options, shown after its name. */
  size?: number;
  inputPorts: PortConfig[];
  outputPorts: PortConfig[];
  selected?: boolean;
  showPortLabels?: boolean;
  /** The node, when it opens (`opening`): it gets a button that opens it. */
  opens?: NodeData;
}

// The box nodes' border and shadow, so a gate sits on the canvas like they do.
const STROKE = 'var(--embed-border-node)';
const SHADOW = 'drop-shadow(0 2px 3px rgb(0 0 0 / 0.1))';
const SELECTED_STROKE = '#3b82f6';

/**
 * A logic gate drawn as its schematic shape, with the gate's name inside it so
 * someone who doesn't know the symbols can still read it.
 */
export function GateShape({
  componentRef,
  label,
  size,
  inputPorts,
  outputPorts,
  selected,
  showPortLabels,
  opens,
}: GateShapeProps) {
  const height = gateHeight(inputPorts.length);
  // A picture has no node name, so no row above the shape to hold one.
  const top = useContext(PictureContext) ? 0 : GATE_LABEL_HEIGHT;
  // One input needs no name, and a triangle has no room for one beside its own.
  const namesPins = showPortLabels === true && inputPorts.length > 1;
  const inset = namesPins ? pinNameInset(inputPorts.map((p) => p.name)) : 0;
  const shape = gateGeometry(componentRef, inputPorts.length, height, inset);
  const stroke = selected ? SELECTED_STROKE : STROKE;
  const name = componentRef.toUpperCase();
  const output = outputPorts[0];

  return (
    <div className="group/node relative" style={{ width: GATE_WIDTH, height: top + height }}>
      <div
        className="absolute inset-x-0 top-0 truncate text-center text-xs font-medium text-[var(--embed-text-secondary)]"
        style={{ height: top, lineHeight: `${top}px` }}
      >
        {/* A gate named after itself (`xor: Xor`) says so once, inside. */}
        {label !== undefined && label.toLowerCase() !== componentRef.toLowerCase() ? label : ''}
      </div>

      <svg
        className="absolute left-0 overflow-visible"
        style={{ top, filter: SHADOW }}
        width={GATE_WIDTH}
        height={height}
        viewBox={`0 0 ${GATE_WIDTH} ${height}`}
        aria-label={`${componentRef} gate`}
        role="img"
      >
        <path
          d={shape.body}
          fill="var(--embed-bg-secondary)"
          stroke={stroke}
          strokeWidth={selected ? 2.5 : 2}
          strokeLinejoin="round"
        />
        {shape.extra && (
          <path d={shape.extra} fill="none" stroke={stroke} strokeWidth={selected ? 2.5 : 2} />
        )}
        <text
          x={shape.textX}
          y={shape.textY}
          textAnchor="middle"
          dominantBaseline="central"
          className="select-none fill-[var(--embed-text-primary)] font-semibold"
          style={{ fontSize: PIN_LABEL_FONT_SIZE, letterSpacing: '0.04em' }}
        >
          {name}
          {size !== undefined && (
            <tspan className="fill-[var(--embed-text-muted)] font-normal">{` ${size}`}</tspan>
          )}
        </text>
        {namesPins &&
          shape.inputPins.map((pin, index) => (
            <text
              key={inputPorts[index]?.name}
              x={pin.bodyX + 5}
              y={pin.y}
              dominantBaseline="central"
              className="pointer-events-none select-none fill-[var(--embed-text-secondary)] font-mono"
              style={{ fontSize: PIN_LABEL_FONT_SIZE, display: 'var(--simten-pin-labels, block)' }}
            >
              {inputPorts[index]?.name}
            </text>
          ))}
      </svg>

      {/* Pins follow BaseNode's rule exactly: the same dot, centred PIN_OFFSET outside the shape's edge. */}
      {inputPorts.map((port) => (
        <Pin
          key={`in-${port.name}`}
          type="target"
          position={Position.Left}
          id={`in-${port.name}`}
          title={port.name}
          className={inputHandleClass(port)}
          style={{
            top: top + (shape.inputPins[port.index]?.y ?? height / 2),
            left: (shape.inputPins[port.index]?.x ?? 0) - PIN_OFFSET,
          }}
        />
      ))}
      {output && (
        <Pin
          type="source"
          position={Position.Right}
          id={`out-${output.name}`}
          title={output.name}
          className={outputHandleClass(output)}
          style={{
            top: top + shape.outputPin.y,
            right: GATE_WIDTH - shape.outputPin.x - PIN_OFFSET,
          }}
        />
      )}

      {opens && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0" style={{ top }}>
          <OpenButton node={opens} selected={selected} />
        </div>
      )}
    </div>
  );
}
