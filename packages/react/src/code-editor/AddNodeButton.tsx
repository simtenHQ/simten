/**
 * "+ Add node": a button and menu of circuits that adds a node of the chosen one
 * to the circuit in a CodeEditor, and destructures it in `connect`, ready to
 * wire. The edit goes through Monaco, so ⌘Z takes it back out.
 */

import { Plus } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { Popover } from 'radix-ui';
import { type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { CodeEditorHandle } from './CodeEditor';
import { insertNode } from './insert-node';

/** How long the new line stays highlighted. */
const HIGHLIGHT_MS = 1600;

const HIGHLIGHT_CLASS = 'simten-node-added';

/**
 * Monaco draws decorations inside its own DOM, so the highlight needs a real
 * stylesheet rule rather than a utility class. Added once, on first use.
 */
function ensureHighlightStyle() {
  if (typeof document === 'undefined' || document.getElementById(HIGHLIGHT_CLASS)) return;
  const style = document.createElement('style');
  style.id = HIGHLIGHT_CLASS;
  style.textContent = `@keyframes ${HIGHLIGHT_CLASS} { from { background: rgba(250, 204, 21, 0.28); } to { background: transparent; } }
.${HIGHLIGHT_CLASS} { animation: ${HIGHLIGHT_CLASS} ${HIGHLIGHT_MS}ms ease-out forwards; }`;
  document.head.appendChild(style);
}

export interface NodeAdded {
  /** The circuit chosen, such as `Nand`. */
  circuit: string;
  /** The new node's name, such as `nand1`. */
  name: string;
}

export interface AddNodeButtonProps {
  /** The editor to add to. */
  editor: RefObject<CodeEditorHandle | null>;
  /** The circuits on offer, by name, in the order to list them. */
  circuits: readonly string[];
  /** The circuit to add nodes into. Defaults to the default export, or the only circuit. */
  into?: string;
  /** Called after a node is added. */
  onAdded?: (added: NodeAdded) => void;
}

/** Select and highlight the new entry, and bring it into view. */
function showAdded(ed: editor.IStandaloneCodeEditor, offset: number, entry: string) {
  const model = ed.getModel();
  if (!model) return;
  const at = model.getPositionAt(offset);
  ensureHighlightStyle();
  const highlight = ed.createDecorationsCollection([
    {
      range: {
        startLineNumber: at.lineNumber,
        startColumn: 1,
        endLineNumber: at.lineNumber,
        endColumn: 1,
      },
      options: { isWholeLine: true, className: HIGHLIGHT_CLASS },
    },
  ]);
  setTimeout(() => highlight.clear(), HIGHLIGHT_MS);
  // The cursor goes at the end of the entry, where a person would keep typing.
  const end = model.getPositionAt(offset + entry.length);
  ed.setPosition(end);
  ed.revealLineInCenterIfOutsideViewport(at.lineNumber);
  ed.focus();
}

export function AddNodeButton({ editor, circuits, into, onAdded }: AddNodeButtonProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? circuits.filter((c) => c.toLowerCase().includes(q)) : circuits;
  }, [circuits, query]);

  // A message about the last try goes stale once the code changes.
  useEffect(() => {
    if (!problem) return;
    const ed = editor.current?.getEditor();
    const sub = ed?.onDidChangeModelContent(() => setProblem(null));
    return () => sub?.dispose();
  }, [problem, editor]);

  const add = (circuit: string) => {
    setOpen(false);
    const ed = editor.current?.getEditor();
    const model = ed?.getModel();
    if (!ed || !model) return;
    const r = insertNode(model.getValue(), circuit, { into });
    if (!r.ok) {
      setProblem(r.message);
      return;
    }
    setProblem(null);
    const range = (start: number, end: number) => {
      const s = model.getPositionAt(start);
      const e = model.getPositionAt(end);
      return {
        startLineNumber: s.lineNumber,
        startColumn: s.column,
        endLineNumber: e.lineNumber,
        endColumn: e.column,
      };
    };
    // Undo stops on both sides make the whole insert one ⌘Z.
    ed.pushUndoStop();
    ed.executeEdits(
      'add-node',
      r.edits.map((e) => ({ range: range(e.start, e.end), text: e.text })),
    );
    ed.pushUndoStop();
    showAdded(ed, r.offset, r.entry);
    onAdded?.({ circuit, name: r.name });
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
            disabled={circuits.length === 0}
            // Styled like the canvas's zoom controls, which it sits above.
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] p-1.5 pr-2 text-xs font-medium text-[var(--embed-text-secondary)] transition-colors hover:opacity-80 disabled:opacity-50"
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
            className="z-50 w-48 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const first = shown[0];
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
            <div ref={list} role="menu" aria-label="Add node" className="max-h-72 overflow-y-auto">
              {shown.map((circuit) => (
                <button
                  key={circuit}
                  type="button"
                  role="menuitem"
                  onClick={() => add(circuit)}
                  className="block w-full rounded-sm px-2 py-1 text-left font-mono text-xs outline-none hover:bg-accent focus:bg-accent"
                >
                  {circuit}
                </button>
              ))}
              {shown.length === 0 && (
                <p className="px-2 py-1 text-xs text-muted-foreground">No match</p>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {problem && (
        <p
          role="status"
          className="truncate rounded border border-[var(--embed-border)] bg-[var(--embed-bg-tertiary)] px-2 py-1 text-xs text-amber-600 dark:text-amber-400"
          title={problem}
        >
          {problem}
        </p>
      )}
    </div>
  );
}
