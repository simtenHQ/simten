// @vitest-environment jsdom

/**
 * The parts strip draws circuits as the nodes they become (`pictureOf`,
 * `NodePicture`), off any canvas: no React Flow store, no live handles.
 */

import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { pictureOf } from '../circuit-to-flow';
import { NodePicture } from '../PartsPalette';

afterEach(cleanup);

describe('pictureOf', () => {
  it('picks the node a gate becomes on the canvas, with its pins', () => {
    expect(pictureOf('Nand')).toMatchObject({
      type: 'logicGateNode',
      data: { componentRef: 'Nand', inputNames: ['a', 'b'], outputNames: ['out'] },
    });
  });

  it('picks the node for a part that is a box, not a gate', () => {
    expect(pictureOf('Switch')?.type).toBe('inputNode');
  });

  it('draws a part as itself, never as one to open', () => {
    expect(pictureOf('Nand')?.data.isComposite).toBe(false);
  });

  it('has nothing to draw for a circuit nobody defines', () => {
    expect(pictureOf('NoSuchCircuit')).toBeNull();
  });
});

describe('NodePicture', () => {
  it('draws a gate with its pins outside any canvas', () => {
    const { container } = render(<NodePicture circuit="Nand" />);
    expect(container.querySelector('svg')).not.toBeNull();
    // Plain dots in React Flow's classes, so they look like live pins.
    expect(container.querySelectorAll('.react-flow__handle')).toHaveLength(3);
  });

  it('draws a box-shaped part outside any canvas', () => {
    const { container } = render(<NodePicture circuit="Switch" />);
    expect(container.querySelectorAll('.react-flow__handle').length).toBeGreaterThan(0);
  });

  it('falls back to the name for a circuit it cannot draw', () => {
    const { getByText } = render(<NodePicture circuit="NoSuchCircuit" />);
    expect(getByText('NoSuchCircuit')).toBeTruthy();
  });
});
