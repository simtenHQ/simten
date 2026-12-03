import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
} from '@xyflow/react';
import type { WireData } from './circuit-to-flow';
import { formatValue, traceFade, useWireTrace } from './trace';
import { usePortValue } from './values';

const WIRE_COLORS = {
  TRUE: '#22c55e',
  FALSE: '#94a3b8',
  UNDEFINED: '#cbd5e1',
};

/**
 * Pins closer than this vertically get a level wire. Layout centres parts
 * of different heights, so two pins that read as level often sit a few pixels
 * apart, and a step wire draws that as a small jog halfway along.
 */
export const STRAIGHT_WIRE_TOLERANCE = 6;

/** How far apart, in pixels, neighbouring wires into one part make their turn. */
export const LANE_SPACING = 8;

/**
 * Where a stepped wire turns: halfway across, moved by its lane (see
 * `WireData.lane`), so every wire into one part turns at its own point.
 */
export function turnX(sourceX: number, targetX: number, lane: number): number {
  return (sourceX + targetX) / 2 + lane * LANE_SPACING;
}

/** Whether a wire between these ends draws level rather than stepped. */
export function drawsStraight(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
): boolean {
  return targetX > sourceX && Math.abs(targetY - sourceY) < STRAIGHT_WIRE_TOLERANCE;
}

/**
 * A wire, coloured by the value on it: green for anything but 0, grey for 0,
 * pale with none. Under the pointer it shows the value; a trace dims it.
 */
export function WireEdge(props: EdgeProps<Edge<WireData>>) {
  const [source, target] = props.data?.keys ?? [];
  const fromSource = usePortValue(source);
  const fromTarget = usePortValue(target);
  const value = fromSource ?? fromTarget;
  const trace = useWireTrace({
    id: props.id,
    source: props.source,
    target: props.target,
    sourceHandle: props.sourceHandleId,
  });
  const stroke =
    value === undefined
      ? WIRE_COLORS.UNDEFINED
      : value !== 0
        ? WIRE_COLORS.TRUE
        : WIRE_COLORS.FALSE;
  const style = { ...props.style, stroke, ...traceFade(trace !== 'dim') };
  const { sourceX, sourceY, targetX, targetY } = props;
  // Level with the pin it arrives at, where the eye follows it to. It leaves
  // the source pin under the tolerance off centre, which is inside that pin's
  // dot, and the dot is drawn over the wire, so it reads as attached at both
  // ends. Halfway between missed both pins by a visible couple of pixels.
  const [path, labelX, labelY] = drawsStraight(sourceX, sourceY, targetX, targetY)
    ? [`M ${sourceX} ${targetY} H ${targetX}`, (sourceX + targetX) / 2, targetY]
    : getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition: props.sourcePosition,
        targetX,
        targetY,
        targetPosition: props.targetPosition,
        centerX: turnX(sourceX, targetX, props.data?.lane ?? 0),
      });
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        style={style}
        markerEnd={props.markerEnd}
        interactionWidth={props.interactionWidth}
      />
      {trace === 'pointed' && (
        <EdgeLabelRenderer>
          <div
            className="absolute pointer-events-none rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--embed-text-secondary)]"
            style={{ transform: `translate(-50%, -100%) translate(${labelX}px, ${labelY - 4}px)` }}
          >
            {formatValue(value, props.data?.width)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
