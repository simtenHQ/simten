import { describe, expect, it } from 'vitest';
import { canWire, wireOf } from '../wiring';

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

  it('is null for anything but an output into an input', () => {
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), sourceHandle: 'in-x' })).toBeNull();
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), targetHandle: 'out-x' })).toBeNull();
    expect(wireOf({ ...drawn('a', 'out', 'b', 'in'), source: null })).toBeNull();
    expect(wireOf({ source: 'a', target: 'b' })).toBeNull();
  });
});

describe('canWire', () => {
  const edges = [drawn('a', 'out', 'n1', 'a')];

  it('allows a free input', () => {
    expect(canWire(drawn('b', 'out', 'n1', 'b'), edges)).toBe(true);
  });

  it('refuses an input that already has a wire, from anywhere', () => {
    expect(canWire(drawn('b', 'out', 'n1', 'a'), edges)).toBe(false);
    expect(canWire(drawn('a', 'out', 'n1', 'a'), edges)).toBe(false);
  });

  it('allows a node to feed itself, as the toggle level’s flip-flop does', () => {
    expect(canWire(drawn('dff', 'q_bar', 'dff', 'd'), [])).toBe(true);
  });

  it('refuses a connection that isn’t an output into an input', () => {
    expect(canWire({ ...drawn('a', 'out', 'b', 'in'), sourceHandle: 'in-in' }, [])).toBe(false);
  });
});
