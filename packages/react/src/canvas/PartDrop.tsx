/**
 * Dragging parts onto the canvas: a menu's circuits, drawn as the nodes they
 * become (`DraggablePart`), dragged onto a canvas that takes them
 * (`onDropPart` on `CircuitCanvas`), and added where they're let go.
 *
 * Mouse, pen and touch all go through dnd-kit's pointer sensor, which only
 * starts a drag after a few pixels of movement, so a click stays a click. The
 * canvas isn't a dnd-kit drop target: a drop counts when it lands inside the
 * canvas's box. A menu over the canvas gets out of the way while a part is
 * dragged from it (`usePartDrag`).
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
import { snapCenterToCursor } from '@dnd-kit/modifiers';
import type { CircuitDefinitions } from '@simten/core/internal';
import { useReactFlow, useStore } from '@xyflow/react';
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { GATE_LABEL_HEIGHT, isShapedGate } from '../nodes/gate-shapes';
import { PictureContext } from '../nodes/Pin';
import { pictureOf } from './circuit-to-flow';
import { partComponent } from './node-types';

/** Where on the canvas a part was dropped, in canvas coordinates. */
export interface CanvasPoint {
  x: number;
  y: number;
}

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

/** The part being dragged onto a canvas, or null. */
export interface PartDragState {
  dragging: string | null;
}

const PartDragContext = createContext<PartDragState | null>(null);

/**
 * The drag in progress onto the canvas, for a menu to step aside while a part
 * is dragged from it; null off a canvas that takes dropped parts.
 */
export function usePartDrag(): PartDragState | null {
  return useContext(PartDragContext);
}

/** What `DraggablePart` hands the element to make draggable. */
export interface PartHandle {
  ref?: (el: HTMLElement | null) => void;
  /** Spread onto the element: dnd-kit's listeners and attributes. */
  props: Record<string, unknown>;
}

/**
 * The element `children` draws for `circuit`, made draggable onto a canvas
 * that takes parts. Off one, it's drawn as it is.
 */
export function DraggablePart({
  circuit,
  children,
}: {
  circuit: string;
  children: (handle: PartHandle) => ReactNode;
}) {
  if (!usePartDrag()) return children({ props: {} });
  return <Draggable circuit={circuit}>{children}</Draggable>;
}

function Draggable({
  circuit,
  children,
}: {
  circuit: string;
  children: (handle: PartHandle) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: circuit });
  return children({ ref: setNodeRef, props: { ...attributes, ...listeners } });
}

/** Whether `point` is inside `el`'s box on screen. */
function within(el: Element | null, point: { x: number; y: number }) {
  const r = el?.getBoundingClientRect();
  return !!r && point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;
}

/**
 * Lets parts be dragged onto the canvas in `canvas` from any `DraggablePart`
 * under it (one in a menu's portal included), and calls `onDrop` with where.
 */
export function PartDrop({
  canvas,
  definitions,
  onDrop,
  children,
}: {
  canvas: RefObject<HTMLElement | null>;
  definitions?: CircuitDefinitions | null;
  onDrop: (circuit: string, at: CanvasPoint) => unknown;
  children: ReactNode;
}) {
  const { screenToFlowPosition } = useReactFlow();
  // The part being dragged is drawn at the canvas's zoom, the size it lands at.
  const zoom = useStore((s) => s.transform[2]);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
  );
  const state = useMemo(() => ({ dragging }), [dragging]);
  /** The picture being carried, whose place on screen is where the node lands. */
  const carried = useRef<HTMLDivElement>(null);

  const onDragStart = (e: DragStartEvent) => setDragging(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    // Read before the picture goes, with the drag.
    const corner = carried.current?.getBoundingClientRect();
    setDragging(null);
    const start = e.activatorEvent;
    if (!(start instanceof PointerEvent) || !corner) return;
    const pointer = { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y };
    if (!within(canvas.current, pointer)) return;
    // The node's corner goes where the carried picture's corner was. A gate on
    // the canvas has a row for its name above the shape, which a picture leaves
    // out, so it starts that much higher for the shape to land where it was seen.
    const circuit = String(e.active.id);
    const at = screenToFlowPosition({ x: corner.left, y: corner.top });
    onDrop(circuit, isShapedGate(circuit) ? { x: at.x, y: at.y - GATE_LABEL_HEIGHT } : at);
  };

  return (
    <DndContext
      sensors={sensors}
      // Nothing scrolls to make room: auto-scroll only nudged the menu.
      autoScroll={false}
      // Not dnd-kit's "press space to pick up": Enter on a menu item adds it, laid out.
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Press Enter to add this part, or drag it onto the canvas to place it.',
        },
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <PartDragContext.Provider value={state}>{children}</PartDragContext.Provider>
      {/* Centred under the pointer, wherever on its menu item it was picked up. */}
      <DragOverlay dropAnimation={null} modifiers={[snapCenterToCursor]}>
        {dragging && (
          // `zoom`, not a scale transform, so the overlay's box is the size
          // drawn and the picture centres on the pointer.
          <div ref={carried} className="w-max" style={{ zoom }}>
            <NodePicture circuit={dragging} definitions={definitions} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
