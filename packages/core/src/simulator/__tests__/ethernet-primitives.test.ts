/**
 * IEEE 802.3 Ethernet Primitive Unit Tests
 *
 * Tests each Ethernet primitive in isolation using the circuit() API.
 */

import { describe, expect, it } from 'vitest';
import type { Circuit } from '../../circuit/index.js';
import { bit, bus, circuit } from '../../circuit/index.js';
import { internalsOf } from '../../circuit/internals.js';
import { Eth_AddrClassifier, Eth_ProtocolDecoder } from '../../std/index.js';
import { simulate } from '../simulate.js';

/** Helper: simulate combinational circuit, return output values */
function sim<C extends Circuit>(
  built: C,
  inputs: Record<string, number | boolean> = {},
): Record<string, number | boolean> {
  const s = simulate(built);
  s.set(inputs as any);
  const out: Record<string, number | boolean> = {};
  for (const port of internalsOf(built).ir.outputs) {
    const v = s.get(port.name as any);
    out[port.name] = port.portType.kind === 'bit' ? Boolean(v) : (v as number);
  }
  return out;
}

// ============================================================================
// Eth_ProtocolDecoder
// ============================================================================

describe('Eth_ProtocolDecoder', () => {
  const c = circuit('TestProtocolDecoder', {
    inputs: { ethertype: bus(16) },
    outputs: {
      is_ipv4: bit,
      is_ipv6: bit,
      is_arp: bit,
      is_vlan: bit,
      is_mpls: bit,
    },
    nodes: { d: Eth_ProtocolDecoder },
    connect: ({ inputs, outputs, nodes: { d } }) => [
      inputs.ethertype.to(d.ethertype),
      d.is_ipv4.to(outputs.is_ipv4),
      d.is_ipv6.to(outputs.is_ipv6),
      d.is_arp.to(outputs.is_arp),
      d.is_vlan.to(outputs.is_vlan),
      d.is_mpls.to(outputs.is_mpls),
    ],
  });

  it('decodes IPv4 (0x0800)', () => {
    const out = sim(c, { ethertype: 0x0800 });
    expect(out.is_ipv4).toBe(true);
    expect(out.is_ipv6).toBe(false);
    expect(out.is_arp).toBe(false);
  });

  it('decodes IPv6 (0x86DD)', () => {
    const out = sim(c, { ethertype: 0x86dd });
    expect(out.is_ipv6).toBe(true);
    expect(out.is_ipv4).toBe(false);
  });

  it('decodes ARP (0x0806)', () => {
    const out = sim(c, { ethertype: 0x0806 });
    expect(out.is_arp).toBe(true);
    expect(out.is_ipv4).toBe(false);
  });

  it('decodes VLAN (0x8100)', () => {
    const out = sim(c, { ethertype: 0x8100 });
    expect(out.is_vlan).toBe(true);
  });

  it('decodes MPLS (0x8847)', () => {
    const out = sim(c, { ethertype: 0x8847 });
    expect(out.is_mpls).toBe(true);
  });

  it('unknown ethertype sets no flags', () => {
    const out = sim(c, { ethertype: 0x1234 });
    expect(out.is_ipv4).toBe(false);
    expect(out.is_ipv6).toBe(false);
    expect(out.is_arp).toBe(false);
    expect(out.is_vlan).toBe(false);
    expect(out.is_mpls).toBe(false);
  });
});

// ============================================================================
// Eth_AddrClassifier
// ============================================================================

describe('Eth_AddrClassifier', () => {
  const c = circuit('TestAddrClassifier', {
    inputs: { dst_mac_hi: bus(16), dst_mac_lo: bus(32) },
    outputs: { is_broadcast: bit, is_multicast: bit, is_unicast: bit },
    nodes: { ac: Eth_AddrClassifier },
    connect: ({ inputs, outputs, nodes: { ac } }) => [
      inputs.dst_mac_hi.to(ac.dst_mac_hi),
      inputs.dst_mac_lo.to(ac.dst_mac_lo),
      ac.is_broadcast.to(outputs.is_broadcast),
      ac.is_multicast.to(outputs.is_multicast),
      ac.is_unicast.to(outputs.is_unicast),
    ],
  });

  it('detects broadcast FF:FF:FF:FF:FF:FF', () => {
    const out = sim(c, { dst_mac_hi: 0xffff, dst_mac_lo: 0xffffffff });
    expect(out.is_broadcast).toBe(true);
    expect(out.is_multicast).toBe(false);
    expect(out.is_unicast).toBe(false);
  });

  it('detects multicast 01:00:5E:xx:xx:xx (I/G bit set)', () => {
    const out = sim(c, { dst_mac_hi: 0x0001, dst_mac_lo: 0x01005e00 });
    expect(out.is_multicast).toBe(true);
    expect(out.is_broadcast).toBe(false);
    expect(out.is_unicast).toBe(false);
  });

  it('detects unicast 00:1A:2B:3C:4D:5E', () => {
    const out = sim(c, { dst_mac_hi: 0x4d5e, dst_mac_lo: 0x001a2b3c });
    expect(out.is_unicast).toBe(true);
    expect(out.is_broadcast).toBe(false);
    expect(out.is_multicast).toBe(false);
  });

  it('detects IPv6 multicast 33:33:xx:xx:xx:xx', () => {
    const out = sim(c, { dst_mac_hi: 0x0001, dst_mac_lo: 0x33330000 });
    expect(out.is_multicast).toBe(true);
  });
});
