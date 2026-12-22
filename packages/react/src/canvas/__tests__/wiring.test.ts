import { describe, expect, it } from 'vitest';
import { wireOf } from '../wiring';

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
