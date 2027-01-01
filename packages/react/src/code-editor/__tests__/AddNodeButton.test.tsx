// @vitest-environment jsdom

/**
 * The "+ Add node" menu against a stand-in for Monaco that applies edits the
 * way Monaco does, by line and column, so a wrong range shows up as wrong text.
 */

import type { CircuitDefinitions } from '@simten/core/internal';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddNodeButton, bestMatch } from '../AddNodeButton';
import type { CodeEditorHandle } from '../CodeEditor';

interface Range {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

function fakeEditor(initial: string) {
  let text = initial;
  const listeners = new Set<() => void>();
  const undoStops: number[] = [];
  const positionAt = (offset: number) => {
    const before = text.slice(0, offset).split('\n');
    return { lineNumber: before.length, column: (before[before.length - 1]?.length ?? 0) + 1 };
  };
  const offsetAt = (line: number, column: number) => {
    const lines = text.split('\n');
    let at = 0;
    for (let i = 0; i < line - 1; i++) at += (lines[i]?.length ?? 0) + 1;
    return at + column - 1;
  };
  const model = { getValue: () => text, getPositionAt: positionAt };
  const editor = {
    getModel: () => model,
    pushUndoStop: () => undoStops.push(text.length),
    executeEdits: vi.fn((_source: string, edits: { range: Range; text: string }[]) => {
      // Monaco applies a batch against the text as it was before the batch.
      const resolved = edits.map((e) => ({
        start: offsetAt(e.range.startLineNumber, e.range.startColumn),
        end: offsetAt(e.range.endLineNumber, e.range.endColumn),
        text: e.text,
      }));
      for (const e of resolved.sort((a, b) => b.start - a.start)) {
        text = text.slice(0, e.start) + e.text + text.slice(e.end);
      }
      for (const l of listeners) l();
      return true;
    }),
    createDecorationsCollection: vi.fn(() => ({ clear: () => {} })),
    setPosition: vi.fn(),
    revealLineInCenterIfOutsideViewport: vi.fn(),
    focus: vi.fn(),
    onDidChangeModelContent: (l: () => void) => {
      listeners.add(l);
      return { dispose: () => listeners.delete(l) };
    },
  };
  const ref = createRef<CodeEditorHandle>() as { current: CodeEditorHandle | null };
  ref.current = {
    getEditor: () => editor as never,
    getMonaco: () => null,
    getValue: () => text,
    setValue: (v: string) => {
      text = v;
    },
  };
  return { ref, editor, text: () => text, undoStops };
}

const STUB = `export default circuit('Or1', {
  nodes: {
    a: Switch,
    b: Switch,
    result: Led,
  },
  connect: ({ nodes: { a, b, result } }) => [
    //
  ],
});
`;

/** The circuits a menu row or group lists, by name, without their ports. */
const namesIn = (el: ParentNode = document) =>
  [...el.querySelectorAll('[role="menuitem"]')].map(
    (b) => b.querySelector('[data-part="name"]')?.textContent,
  );

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /add node/i }));

afterEach(cleanup);

describe('AddNodeButton', () => {
  it('lists the circuits it is given, and nothing else', () => {
    const { ref } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['Nand', 'Not', 'And']]} />);
    openMenu();
    const items = namesIn();
    expect(items).toEqual(['Nand', 'Not', 'And']);
  });

  it('adds the node through Monaco as one undo step, and reports it', () => {
    const { ref, editor, text, undoStops } = fakeEditor(STUB);
    const onAdded = vi.fn();
    render(<AddNodeButton editor={ref} sections={[['Nand', 'Not']]} onAdded={onAdded} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Not' }));

    expect(text()).toContain('    result: Led,\n    not1: Not,\n  },');
    expect(text()).toContain('{ nodes: { a, b, result, not1 } }');
    expect(editor.executeEdits).toHaveBeenCalledTimes(1);
    expect(undoStops).toHaveLength(2);
    expect(onAdded).toHaveBeenCalledWith({ circuit: 'Not', name: 'not1' });
    // The cursor lands at the end of the new entry, line 6.
    expect(editor.setPosition).toHaveBeenCalledWith({ lineNumber: 6, column: 14 });
    expect(editor.createDecorationsCollection).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('numbers a second add, against the code as it is now', () => {
    const { ref, text } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['Nand']]} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Nand' }));
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Nand' }));
    expect(text()).toContain('    nand1: Nand,\n    nand2: Nand,\n  },');
    expect(text()).toContain('{ a, b, result, nand1, nand2 }');
  });

  it('writes a circuit that takes options as a call', () => {
    const { ref, text } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['DFlipFlop']]} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'DFlipFlop' }));
    expect(text()).toContain('dFlipFlop1: DFlipFlop(),');
  });

  it('says why when it cannot add, leaves the code alone, and clears once the code changes', () => {
    const broken = STUB.replace('result: Led,', 'result: Led,,');
    const { ref, editor, text } = fakeEditor(broken);
    const onAdded = vi.fn();
    render(<AddNodeButton editor={ref} sections={[['Nand']]} onAdded={onAdded} />);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Nand' }));

    expect(screen.getByRole('status').textContent).toMatch(/fix the error/i);
    expect(text()).toBe(broken);
    expect(editor.executeEdits).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();

    // The player fixes it by typing; the stale message goes.
    act(() => {
      editor.executeEdits('typing', []);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('searches, and Enter adds the first match', () => {
    const { ref, text } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['Nand', 'Not', 'Xor', 'Xnor']]} />);
    openMenu();
    const search = screen.getByRole('searchbox');
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'xn' } });
    expect(namesIn()).toEqual(['Xnor']);
    // `fireEvent` returns false when the handler called preventDefault, which
    // keeps the Enter from carrying on into the editor as a new line.
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
    expect(text()).toContain('xnor1: Xnor,');

    openMenu();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.getByText('No match')).toBeTruthy();
  });

  it('moves through the list with the arrow keys', () => {
    const { ref } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['Nand', 'Not', 'And']]} />);
    openMenu();
    const [nand, not, and] = screen.getAllByRole('menuitem');
    const menu = screen.getByRole('menu');
    nand?.focus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(not);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(and);
  });

  it('groups the circuits, with a line between groups that have any left', () => {
    const { ref } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[['HalfAdder'], ['Nand', 'Not']]} />);
    openMenu();
    const groups = screen.getAllByRole('group');
    expect(groups.map((g) => namesIn(g))).toEqual([['HalfAdder'], ['Nand', 'Not']]);
    expect(document.querySelectorAll('[role="menu"] hr')).toHaveLength(1);
    // Searching empties the first group: no line above the one left.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no' } });
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(document.querySelectorAll('[role="menu"] hr')).toHaveLength(0);
  });

  it('shows ports beside each name: standard parts from the library, the page’s own from its definitions', () => {
    const { ref } = fakeEditor(STUB);
    // A page's definitions hold only what its code uses: here, none of the gates.
    const half = {
      inputs: [{ name: 'a' }, { name: 'b' }],
      outputs: [{ name: 'sum' }, { name: 'carry' }],
    };
    const page = { resolveCircuit: (name: string) => (name === 'HalfAdder' ? half : undefined) };
    render(
      <AddNodeButton
        editor={ref}
        sections={[['HalfAdder'], ['Nand', 'Not']]}
        definitions={page as unknown as CircuitDefinitions}
      />,
    );
    openMenu();
    const portsOf = (name: string) =>
      screen.getByRole('menuitem', { name }).querySelector('[data-part="ports"]')?.textContent;
    expect(portsOf('HalfAdder')).toBe('a b → sum carry');
    expect(portsOf('Nand')).toBe('a b → out');
    expect(portsOf('Not')).toBe('in → out');
  });

  it('adds to the fallback source when there is no editor', () => {
    const setSource = vi.fn();
    render(
      <AddNodeButton
        editor={createRef<CodeEditorHandle>()}
        sections={[['Nand']]}
        fallback={{ source: STUB, setSource }}
      />,
    );
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Nand/ }));
    expect(setSource).toHaveBeenCalledTimes(1);
    expect(setSource.mock.calls[0][0]).toContain('nand1: Nand');
  });

  it('is disabled with no circuits to offer', () => {
    const { ref } = fakeEditor(STUB);
    render(<AddNodeButton editor={ref} sections={[[]]} />);
    expect(screen.getByRole('button', { name: /add node/i }).hasAttribute('disabled')).toBe(true);
  });
});

describe('bestMatch', () => {
  const shown = [['Nand', 'And', 'Or', 'Xor'], ['HalfAdder']];

  it('picks the exact name over one listed before it that contains it', () => {
    expect(bestMatch(shown, 'And')).toBe('And');
    expect(bestMatch(shown, ' and ')).toBe('And');
  });

  it('picks a name starting with the query next', () => {
    expect(bestMatch([['Xor', 'HalfAdder']], 'ha')).toBe('HalfAdder');
  });

  it('picks the first shown otherwise, and nothing when none are', () => {
    expect(bestMatch(shown, 'a')).toBe('And');
    expect(bestMatch(shown, '')).toBe('Nand');
    expect(bestMatch([], 'x')).toBeUndefined();
  });
});
