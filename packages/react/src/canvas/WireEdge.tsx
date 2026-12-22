import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
} from '@xyflow/react';
import type { WireData } from './circuit-to-flow';
import type { XY } from './elk-layout';
import { formatValue, traceFade, useWireTrace } from './trace';
import { useCanvasActions, usePortValue } from './values';
import { wireOf } from './wiring';

const WIRE_COLORS = {
  TRUE: '#22c55e',
  FALSE: '#94a3b8',
  UNDEFINED: '#cbd5e1',
};

/**
 * Pins closer than this vertically get a level wire. Layout centres nodes
 * of different heights, so two pins that read as level often sit a few pixels
 * apart, and a step wire draws that as a small jog halfway along.
 */
export const STRAIGHT_WIRE_TOLERANCE = 6;

/** How far a selected wire's × sits from the wire, up and to the right. */
const X_OFFSET = 18;

/** How round a routed wire's corners are, as on React Flow's stepped wires. */
const CORNER_RADIUS = 5;

/** Whether `p` is within half a pixel of (x, y). */
const at = (p: XY | undefined, x: number, y: number) =>
  p !== undefined && Math.abs(p.x - x) < 0.5 && Math.abs(p.y - y) < 0.5;

/**
 * A path through `points` with rounded corners, and the middle of its middle
 * leg for a label.
 */
export function routedPath(points: readonly XY[]): [string, number, number] {
  const [first, ...rest] = points as [XY, ...XY[]];
  let d = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]] as [XY, XY, XY];
    const r = Math.min(
      CORNER_RADIUS,
      Math.hypot(b.x - a.x, b.y - a.y) / 2,
      Math.hypot(c.x - b.x, c.y - b.y) / 2,
    );
    const toward = (p: XY) => {
      const len = Math.hypot(p.x - b.x, p.y - b.y) || 1;
      return `${b.x + ((p.x - b.x) / len) * r} ${b.y + ((p.y - b.y) / len) * r}`;
    };
    d += ` L ${toward(a)} Q ${b.x} ${b.y} ${toward(c)}`;
  }
  const last = rest.at(-1) ?? first;
  const mid = Math.floor((points.length - 1) / 2);
  const [p, q] = [points[mid] ?? first, points[mid + 1] ?? last];
  return [`${d} L ${last.x} ${last.y}`, (p.x + q.x) / 2, (p.y + q.y) / 2];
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
  const { unwire } = useCanvasActions();
  // A wire that can be deleted shows it's selected by standing out.
  const chosen = props.selected && unwire !== undefined;
  const width = Number(props.style?.strokeWidth ?? 2);
  const style = {
    ...props.style,
    stroke,
    ...(chosen && { strokeWidth: width + 2 }),
    ...traceFade(trace !== 'dim'),
  };
  const { sourceX, sourceY, targetX, targetY } = props;
  const route = props.data?.route;
  // The layout's route, while neither end has moved since. A node dragged
  // away takes its wires back to a plain stepped path.
  const routed =
    route && at(route[0], sourceX, sourceY) && at(route.at(-1), targetX, targetY) ? route : null;
  // Level with the pin it arrives at, where the eye follows it to. It leaves
  // the source pin under the tolerance off centre, which is inside that pin's
  // dot, and the dot is drawn over the wire, so it reads as attached at both
  // ends. Halfway between missed both pins by a visible couple of pixels.
  const [path, labelX, labelY] = routed
    ? routedPath(routed)
    : drawsStraight(sourceX, sourceY, targetX, targetY)
      ? [`M ${sourceX} ${targetY} H ${targetX}`, (sourceX + targetX) / 2, targetY]
      : getSmoothStepPath({
          sourceX,
          sourceY,
          sourcePosition: props.sourcePosition,
          targetX,
          targetY,
          targetPosition: props.targetPosition,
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
      {chosen && (
        <EdgeLabelRenderer>
          <button
            type="button"
            aria-label="Delete wire"
            title="Delete wire"
            onClick={() => {
              const wire = wireOf({
                source: props.source,
                target: props.target,
                sourceHandle: props.sourceHandleId,
                targetHandle: props.targetHandleId,
              });
              if (wire) unwire?.(wire.from, wire.to);
            }}
            // `nodrag nopan` keep React Flow from taking the tap as a pan. It
            // sits off to the side, so a second click where the wire was
            // clicked, as in a double-click, lands on the wire, not on this.
            className="nodrag nopan absolute flex h-6 w-6 items-center justify-center rounded-full border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] text-sm leading-none text-[var(--embed-text-primary)] shadow-md hover:border-red-500 hover:text-red-500"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX + X_OFFSET}px, ${labelY - X_OFFSET}px)`,
              pointerEvents: 'all',
            }}
          >
            ×
          </button>
        </EdgeLabelRenderer>
      )}
      {trace === 'pointed' && !chosen && (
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
