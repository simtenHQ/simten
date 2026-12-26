/**
 * The parts strip: the circuits a page offers, drawn as the nodes they become,
 * down the left of the canvas. Drag one onto the canvas and it's added where
 * it's let go; tap one and it's added where the layout puts it.
 *
 * Mouse, pen and touch all go through dnd-kit's pointer sensor, which only
 * starts a drag after a few pixels of movement, so a tap stays a tap. The
 * canvas isn't a dnd-kit drop target: a drop counts when it lands on the
 * canvas and off the strip, which sits over the canvas.
 */
import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { CircuitDefinitions } from '@simten/core/internal';
import { useReactFlow, useStore } from '@xyflow/react';
import { type RefObject, useMemo, useRef, useState } from 'react';
import { PictureContext } from '../nodes/Pin';
import { pictureOf } from './circuit-to-flow';
import { partComponent } from './node-types';

/** Where on the canvas a part was dropped, in canvas coordinates. */
export interface CanvasPoint {
  x: number;
  y: number;
}

export interface PartsProps {
  /** The circuits on offer, by name, in order. */
  circuits: readonly string[];
  /** The page's circuits, to draw ones it defines. Standard parts need nothing. */
  definitions?: CircuitDefinitions | null;
  /** A part chosen: dropped `at` a point on the canvas, or tapped, with no point. */
  onAdd: (circuit: string, at?: CanvasPoint) => void;
}

/** How big the strip draws its parts, against the canvas's own size. */
const STRIP_SCALE = 0.6;

/** Pixels a pointer moves before a press becomes a drag. */
const DRAG_DISTANCE = 5;

/** `circuit` drawn as the node it becomes, with nothing live in it. */
export function NodePicture({
  circuit,
  definitions,
}: {
  circuit: string;
  definitions?: CircuitDefinitions | null;
}) {
  const picture = useMemo(() => pictureOf(circuit, definitions), [circuit, definitions]);
  const Part = picture && partComponent(picture.type);
  if (!picture || !Part) return <span className="text-xs">{circuit}</span>;
  return (
    <PictureContext.Provider value={true}>
      <div className="pointer-events-none relative w-max" aria-hidden>
        <Part data={picture.data} />
      </div>
    </PictureContext.Provider>
  );
}

function Item({
  circuit,
  definitions,
  onTap,
}: {
  circuit: string;
  definitions?: CircuitDefinitions | null;
  onTap: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: circuit });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={onTap}
      title={`${circuit}: drag onto the canvas, or tap to add`}
      aria-label={`Add ${circuit}`}
      // `touch-action: none`, or a touch drag scrolls the page instead.
      className={`flex touch-none select-none items-center justify-center rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] p-1.5 transition-opacity hover:opacity-80 ${isDragging ? 'opacity-40' : ''}`}
      style={{ cursor: 'grab' }}
    >
      <div style={{ zoom: STRIP_SCALE }}>
        <NodePicture circuit={circuit} definitions={definitions} />
      </div>
    </button>
  );
}

/** Whether `point` is inside `el`'s box on screen. */
function within(el: Element | null, point: { x: number; y: number }) {
  const r = el?.getBoundingClientRect();
  return !!r && point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;
}

export function PartsPalette({
  circuits,
  definitions,
  onAdd,
  canvas,
}: PartsProps & {
  /** The canvas's box, which a drop has to land in. */
  canvas: RefObject<HTMLElement | null>;
}) {
  const { screenToFlowPosition } = useReactFlow();
  // The part being dragged is drawn at the canvas's zoom, the size it lands at.
  const zoom = useStore((s) => s.transform[2]);
  const strip = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // A drag let go over its own button ends in a click too, which isn't a tap.
  const dragged = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
  );

  const onDragStart = (e: DragStartEvent) => {
    dragged.current = true;
    setDragging(String(e.active.id));
  };
  const settle = () => {
    setDragging(null);
    setTimeout(() => {
      dragged.current = false;
    });
  };
  const tap = (circuit: string) => {
    if (!dragged.current) onAdd(circuit);
  };
  const onDragEnd = (e: DragEndEvent) => {
    settle();
    const start = e.activatorEvent;
    const corner = e.active.rect.current.translated;
    if (!(start instanceof PointerEvent) || !corner) return;
    const pointer = { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y };
    if (!within(canvas.current, pointer) || within(strip.current, pointer)) return;
    // The node's corner goes where the dragged picture's corner was.
    onAdd(String(e.active.id), screenToFlowPosition({ x: corner.left, y: corner.top }));
  };

  return (
    <DndContext
      sensors={sensors}
      // Nothing here scrolls to make room: auto-scroll only nudged the strip sideways.
      autoScroll={false}
      // Not dnd-kit's "press space to pick up": a key press adds the part, laid out.
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Press Enter to add this part, or drag it onto the canvas to place it.',
        },
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={settle}
    >
      <div
        ref={strip}
        role="toolbar"
        aria-label="Parts"
        aria-orientation="vertical"
        className="flex max-h-[60vh] flex-col items-stretch gap-1.5 overflow-y-auto overflow-x-hidden px-1"
      >
        {circuits.map((c) => (
          <Item key={c} circuit={c} definitions={definitions} onTap={() => tap(c)} />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
            <NodePicture circuit={dragging} definitions={definitions} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
