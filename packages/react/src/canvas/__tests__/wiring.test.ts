import { bus, circuit } from '@simten/core';
import { internalsOf } from '@simten/core/internal';
import { Nand, Splitter } from '@simten/core/std';
import { describe, expect, it } from 'vitest';
import { portWidths, wireOf } from '../wiring';

const drawn = (source: string, out: string, target: string, into: string) => ({
  source,
  sourceHandle: `out-${out}`,
  target,
  targetHandle: `in-${into}`,
});

describe('wireOf', () => {
  it('reads a connection between pins as a wire, by node and port', () => {
    expect(wireOf(drawn('n1', 'out', 'n3', 'a'))).toEqual({
      from: { node: 'n1', port: 'out' },
      to: { node: 'n3', port: 'a' },
    });
  });

  it('keeps ports with underscores and digits whole', () => {
    expect(wireOf(drawn('dff', 'q_bar', 'join', 'bit0'))?.from.port).toBe('q_bar');
    expect(wireOf(drawn('dff', 'q_bar', 'join', 'bit0'))?.to.port).toBe('bit0');
  });

  it('reads a node feeding itself, as the toggle level’s flip-flop does', () => {
    expect(wireOf(drawn('dff', 'q_bar', 'dff', 'd'))).toEqual({
      from: { node: 'dff', port: 'q_bar' },
      to: { node: 'dff', port: 'd' },
    });
  });

  it('is null for anything but an output into an input', () => {
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), sourceHandle: 'in-x' })).toBeNull();
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), targetHandle: 'out-x' })).toBeNull();
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), source: null })).toBeNull();
    expect(wireOf({ source: 'a', target: 'b' })).toBeNull();
  });
});

describe('portWidths', () => {
  const Bus = circuit('PortWidthsBus', {
    inputs: { a: bus(4) },
    outputs: { y: bus(1) },
    nodes: { bits: Splitter({ width: 4 }), g: Nand },
    connect: ({ inputs, outputs, nodes: { bits, g } }) => [
      inputs.a.to(bits.in),
      bits.bit0.to(g.a, g.b),
      g.out.to(outputs.y),
    ],
  });
  const widthOf = portWidths(internalsOf(Bus).ir);

  it('reads a node instance’s own widths, options included', () => {
    expect(widthOf({ node: 'bits', port: 'in' }, 'to')).toBe(4);
    expect(widthOf({ node: 'bits', port: 'bit0' }, 'from')).toBe(1);
    expect(widthOf({ node: 'g', port: 'a' }, 'to')).toBe(1);
  });

  it('reads the circuit’s own ports: inputs as a source, outputs as a target', () => {
    expect(widthOf({ node: '', port: 'a' }, 'from')).toBe(4);
    expect(widthOf({ node: '', port: 'y' }, 'to')).toBe(1);
  });

  it('knows nothing of a node or port the compile doesn’t have', () => {
    expect(widthOf({ node: 'nand9', port: 'a' }, 'to')).toBeUndefined();
    expect(widthOf({ node: 'g', port: 'nope' }, 'to')).toBeUndefined();
  });
});
