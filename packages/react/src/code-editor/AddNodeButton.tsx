/**
 * "+ Add node": a button and menu of parts that adds a node of the chosen part
 * to the circuit in a CodeEditor, and destructures it in `connect`, ready to
 * wire. The edit goes through Monaco, so ⌘Z takes it back out.
 */

import { Plus } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { Popover } from 'radix-ui';
import { type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import type { CodeEditorHandle } from './CodeEditor';
import { insertNode } from './insert-node';
import { isPartFactory } from './parts';

/** A list longer than this gets a search box. */
const SEARCH_FROM = 8;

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
  /** The part chosen, such as `Nand`. */
  part: string;
  /** The new node's name, such as `nand1`. */
  name: string;
}

export interface AddNodeButtonProps {
  /** The editor to add to. */
  editor: RefObject<CodeEditorHandle | null>;
  /** The parts on offer, by name, in the order to list them. */
  parts: readonly string[];
  /** The circuit to add to. Defaults to the default export, or the only circuit. */
  circuitName?: string;
  /** Called after a node is added. */
  onAdded?: (added: NodeAdded) => void;
  className?: string;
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

export function AddNodeButton({
  editor,
  parts,
  circuitName,
  onAdded,
  className,
}: AddNodeButtonProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? parts.filter((p) => p.toLowerCase().includes(q)) : parts;
  }, [parts, query]);

  // A message about the last try goes stale once the code changes.
  useEffect(() => {
    if (!problem) return;
    const ed = editor.current?.getEditor();
    const sub = ed?.onDidChangeModelContent(() => setProblem(null));
    return () => sub?.dispose();
  }, [problem, editor]);

  const add = (part: string) => {
    setOpen(false);
    const ed = editor.current?.getEditor();
    const model = ed?.getModel();
    if (!ed || !model) return;
    const call = isPartFactory(part);
    const r = insertNode(model.getValue(), part, { circuitName, call });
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
    showAdded(ed, r.offset, `${r.name}: ${part}${call ? '()' : ''}`);
    onAdded?.({ part, name: r.name });
  };

  // Up and down move between parts, from the search box too.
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

  const searchable = parts.length > SEARCH_FROM;

  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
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
            disabled={parts.length === 0}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add node
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            onKeyDown={onKeyDown}
            onOpenAutoFocus={(e) => {
              if (searchable) return;
              // No search box, so focus goes to the first part.
              e.preventDefault();
              list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
            }}
            className="z-50 w-48 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {searchable && (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  const first = shown[0];
                  if (e.key === 'Enter' && first) add(first);
                }}
                placeholder="Search parts"
                aria-label="Search parts"
                className="mb-1 w-full rounded-sm border border-border bg-background px-2 py-1 text-xs outline-none focus:border-ring"
              />
            )}
            <div ref={list} role="menu" aria-label="Parts" className="max-h-72 overflow-y-auto">
              {shown.map((part) => (
                <button
                  key={part}
                  type="button"
                  role="menuitem"
                  onClick={() => add(part)}
                  className="block w-full rounded-sm px-2 py-1 text-left font-mono text-xs outline-none hover:bg-accent focus:bg-accent"
                >
                  {part}
                </button>
              ))}
              {shown.length === 0 && (
                <p className="px-2 py-1 text-xs text-muted-foreground">No part matches</p>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {problem && (
        <p
          role="status"
          className="truncate text-xs text-amber-600 dark:text-amber-400"
          title={problem}
        >
          {problem}
        </p>
      )}
    </div>
  );
}
