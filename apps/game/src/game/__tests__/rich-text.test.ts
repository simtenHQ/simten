import { describe, expect, it } from 'vitest';
import { COMPONENT_STEPS } from '../guides';
import { blocksOf, spansOf } from '../rich-text';

describe('rich text', () => {
  it('bolds what sits between pairs of **', () => {
    expect(spansOf('Click **TestBench** to go back')).toEqual([
      { text: 'Click ', bold: false },
      { text: 'TestBench', bold: true },
      { text: ' to go back', bold: false },
    ]);
  });

  it('keeps line breaks in plain text, blank lines included', () => {
    expect(blocksOf('One.\n\nTwo.')).toEqual([
      { kind: 'text', spans: [{ text: 'One.\n\nTwo.', bold: false }] },
    ]);
  });

  it('reads numbered lines as one list, without the breaks around it', () => {
    const blocks = blocksOf('1. Turn **a** on\n2. Watch\n\nThen go back.');
    expect(blocks).toEqual([
      {
        kind: 'list',
        items: [
          [
            { text: 'Turn ', bold: false },
            { text: 'a', bold: true },
            { text: ' on', bold: false },
          ],
          [{ text: 'Watch', bold: false }],
        ],
      },
      { kind: 'text', spans: [{ text: 'Then go back.', bold: false }] },
    ]);
  });

  it('shows the LightsReminder steps as a list of three', () => {
    const [list] = blocksOf(COMPONENT_STEPS[1].text);
    expect(list.kind === 'list' && list.items.length).toBe(3);
  });
});
