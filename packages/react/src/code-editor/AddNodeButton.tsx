/**
 * "+ Add node": a button and menu of circuits that adds a node of the chosen one
 * to the circuit in a CodeEditor, and destructures it in `connect`, ready to
 * wire. The edit goes through Monaco, so ⌘Z takes it back out.
 *
 * Each circuit is drawn as the node it becomes. In a canvas's `toolbar`, on a
 * canvas with `onDropPart`, the drawings can also be dragged out onto the
 * canvas to place them; the menu fades while one is, and closes after.
 */

import { type CircuitDefinitions, getStdLibrary } from '@simten/core/internal';
import { GripVertical, Plus } from 'lucide-react';
import { Popover } from 'radix-ui';
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DraggablePart, NodePicture, usePartDrag } from '../canvas/PartDrop';
import type { CodeEditorHandle } from './CodeEditor';
import { insertNode } from './insert-node';
import { EditProblem, type SourceState, useSourceEdits } from './useSourceEdits';

/** How big the menu draws each circuit, against the canvas's own size. */
const PICTURE_SCALE = 0.45;

export interface NodeAdded {
  /** The circuit chosen, such as `Nand`. */
  circuit: string;
  /** The new node's name, such as `nand1`. */
  name: string;
}

export interface AddNodeButtonProps {
  /** The editor to add to. */
  editor: RefObject<CodeEditorHandle | null>;
  /**
   * The circuits on offer, by name, in groups listed in order with a line
   * between them: say, the circuits a level hands over, then the gates.
   */
  sections: readonly (readonly string[])[];
  /**
   * The page's circuits, to show the ports of ones it defines, such as a
   * level's `HalfAdder`, beside their names. Standard parts need nothing.
   */
  definitions?: CircuitDefinitions | null;
  /** The circuit to add nodes into. Defaults to the default export, or the only circuit. */
  into?: string;
  /** Called after a node is added. */
  onAdded?: (added: NodeAdded) => void;
  /** What to change when there's no editor, as in `useSourceEdits`. */
  fallback?: SourceState;
}

/**
 * A circuit's ports as a menu shows them, `a b → out`, or '' when it isn't
 * known. A page's definitions only hold the circuits its code already uses,
 * so a standard part not placed yet is read from the library.
 */
function portsOf(definitions: CircuitDefinitions | null | undefined, circuit: string) {
  const ir =
    definitions?.resolveCircuit(circuit) ?? getStdLibrary().definitions.resolveCircuit(circuit);
  if (!ir) return '';
  const names = (ports: readonly { name: string }[]) => ports.map((p) => p.name).join(' ');
  return `${names(ir.inputs)} → ${names(ir.outputs)}`;
}

/**
 * Adds a node of a circuit to the circuit in `editor`, as "+ Add node" does,
 * and destructures it in `connect`: one undo step, with the cursor left at the
 * end of the new entry. Returns what was added, or null when it couldn't be,
 * with the reason in `problem` (show it with `EditProblem`).
 */
export function useAddNode(
  editor: RefObject<CodeEditorHandle | null>,
  {
    into,
    onAdded,
    fallback,
  }: { into?: string; onAdded?: (added: NodeAdded) => void; fallback?: SourceState } = {},
) {
  const { problem, run } = useSourceEdits(editor, fallback);
  // `into` here wins over the hook's, for a page that adds where a part was dropped.
  const add = useCallback(
    (circuit: string, at: { into?: string } = {}): NodeAdded | null => {
      const target = at.into ?? into;
      const r = run((source) => insertNode(source, circuit, { into: target }), {
        // The cursor goes at the end of the entry, where a person would keep typing.
        cursorAfter: (added) => added.entry.length,
      });
      if (!r?.ok) return null;
      const added = { circuit, name: r.name };
      onAdded?.(added);
      return added;
    },
    [run, into, onAdded],
  );
  return { problem, add };
}

/**
 * The item Enter adds: the one named exactly what was typed, then one whose
 * name starts with it, then the first shown. "And" adds an And, not the Nand
 * listed before it.
 */
export function bestMatch(
  shown: readonly (readonly string[])[],
  query: string,
): string | undefined {
  const q = query.trim().toLowerCase();
  const all = shown.flat();
  return (
    all.find((c) => c.toLowerCase() === q) ??
    all.find((c) => c.toLowerCase().startsWith(q)) ??
    all[0]
  );
}

export function AddNodeButton({
  editor,
  sections,
  definitions,
  into,
  onAdded,
  fallback,
}: AddNodeButtonProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { problem, add: addNode } = useAddNode(editor, { into, onAdded, fallback });
  const list = useRef<HTMLDivElement>(null);
  // A part dragged out of the menu: it fades while the part is carried, and
  // closes once it's let go, wherever that was.
  const drag = usePartDrag();
  const dragging = drag?.dragging ?? null;
  const carried = useRef(false);
  useEffect(() => {
    if (dragging) carried.current = true;
    else if (carried.current) {
      carried.current = false;
      setOpen(false);
    }
  }, [dragging]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sections
      .map((s) => (q ? s.filter((c) => c.toLowerCase().includes(q)) : s))
      .filter((s) => s.length > 0);
  }, [sections, query]);
  const first = bestMatch(shown, query);

  const add = (circuit: string) => {
    setOpen(false);
    addNode(circuit);
  };

  // Up and down move through the list, from the search box too.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    if (items.length === 0) return;
    e.preventDefault();
    const now = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next =
      now === -1 ? (step === 1 ? 0 : items.length - 1) : (now + step + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setQuery('');
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={sections.every((s) => s.length === 0)}
            // Styled like the canvas's zoom controls, which it sits above.
            className="flex shrink-0 select-none items-center gap-1 whitespace-nowrap rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] p-1.5 pr-2 text-xs font-medium text-[var(--embed-text-secondary)] transition-colors hover:opacity-80 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Add node
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            onKeyDown={onKeyDown}
            className={`z-50 w-72 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md transition-opacity ${dragging ? 'pointer-events-none opacity-0' : ''}`}
          >
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !first) return;
                // Consumed here: adding moves focus to the editor, and an
                // Enter left to run on would land there as a new line.
                e.preventDefault();
                add(first);
              }}
              placeholder="Search…"
              aria-label="Search"
              className="mb-1 w-full rounded-sm border border-border bg-background px-2 py-1 text-xs outline-none focus:border-ring"
            />
            {drag && (
              <p className="px-2 pb-1 text-[11px] text-muted-foreground">
                Click to add, or drag onto the canvas.
              </p>
            )}
            <div ref={list} role="menu" aria-label="Add node" className="max-h-72 overflow-y-auto">
              {shown.map((section, i) => (
                <div key={section.join()} role="group">
                  {i > 0 && <hr className="my-1 border-border" />}
                  {section.map((circuit) => {
                    const ports = portsOf(definitions, circuit);
                    return (
                      <DraggablePart key={circuit} circuit={circuit}>
                        {(handle) => (
                          <button
                            {...handle.props}
                            ref={handle.ref}
                            type="button"
                            role="menuitem"
                            onClick={() => add(circuit)}
                            // `touch-action: none`, or a touch drag scrolls the menu.
                            className={`flex w-full touch-none items-center gap-2 rounded-sm px-2 py-1 text-left font-mono text-xs outline-none hover:bg-accent focus:bg-accent ${drag ? 'cursor-grab active:cursor-grabbing' : ''}`}
                          >
                            <span className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden">
                              <span style={{ zoom: PICTURE_SCALE }}>
                                <NodePicture circuit={circuit} definitions={definitions} />
                              </span>
                            </span>
                            <span data-part="name">{circuit}</span>
                            {drag ? (
                              // The sign it can be dragged, where there's no cursor to say so.
                              <GripVertical
                                aria-hidden="true"
                                className="ml-auto h-4 w-4 shrink-0 text-muted-foreground"
                                strokeWidth={1.5}
                              />
                            ) : (
                              ports && (
                                // What to wire it by: shown, not read out with the name.
                                <span
                                  aria-hidden="true"
                                  data-part="ports"
                                  title={ports}
                                  className="ml-auto truncate text-[11px] text-muted-foreground"
                                >
                                  {ports}
                                </span>
                              )
                            )}
                          </button>
                        )}
                      </DraggablePart>
                    );
                  })}
                </div>
              ))}
              {shown.length === 0 && (
                <p className="px-2 py-1 text-xs text-muted-foreground">No match</p>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <EditProblem problem={problem} />
    </div>
  );
}
