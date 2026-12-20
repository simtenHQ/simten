/**
 * Standard Library — Networking / Ethernet Components
 */

import { bit, bus, mem } from '../circuit/bit-bus.js';
import type { MemoryAccess } from '../circuit/builder-types.js';
import { circuit } from '../circuit/circuit.js';
import { bufferText, TEXT_BUFFER, type TextTick } from './text-buffer.js';

/**
 * EtherType → protocol flags. Decodes the 16-bit EtherType field of an
 * Ethernet frame into one-hot flags for the common upper-layer protocols:
 * IPv4 (`0x0800`), IPv6 (`0x86DD`), ARP (`0x0806`), VLAN (`0x8100`),
 * MPLS (`0x8847`).
 *
 * **Input:** `ethertype` — `bus(16)`
 * **Outputs:** `is_ipv4`, `is_ipv6`, `is_arp`, `is_vlan`, `is_mpls` — `bit`
 */
export const Eth_ProtocolDecoder = circuit('Eth_ProtocolDecoder', {
  inputs: { ethertype: bus(16) },
  outputs: { is_ipv4: bit, is_ipv6: bit, is_arp: bit, is_vlan: bit, is_mpls: bit },
  eval: ({ ethertype }) => {
    const et = (ethertype as number) & 0xffff;
    return {
      is_ipv4: et === 0x0800 ? 1 : 0,
      is_ipv6: et === 0x86dd ? 1 : 0,
      is_arp: et === 0x0806 ? 1 : 0,
      is_vlan: et === 0x8100 ? 1 : 0,
      is_mpls: et === 0x8847 ? 1 : 0,
    };
  },
  meta: { category: 'networking', icon: 'EP', description: 'EtherType → protocol flags' },
});

/**
 * MAC address classifier. Examines the 48-bit destination MAC (split
 * across `dst_mac_hi` + `dst_mac_lo`) and emits one-hot flags:
 * - `is_broadcast` — all-ones MAC (`FF:FF:FF:FF:FF:FF`)
 * - `is_multicast` — group bit set (LSB of first octet = 1)
 * - `is_unicast` — neither of the above
 *
 * **Inputs:** `dst_mac_hi` — `bus(16)`; `dst_mac_lo` — `bus(32)`
 * **Outputs:** `is_broadcast`, `is_multicast`, `is_unicast` — `bit`
 */
export const Eth_AddrClassifier = circuit('Eth_AddrClassifier', {
  inputs: { dst_mac_hi: bus(16), dst_mac_lo: bus(32) },
  outputs: { is_broadcast: bit, is_multicast: bit, is_unicast: bit },
  eval: ({ dst_mac_hi, dst_mac_lo }) => {
    const hi = (dst_mac_hi as number) & 0xffff;
    const lo = ((dst_mac_lo as number) & 0xffffffff) >>> 0;
    const isBroadcast = hi === 0xffff && lo === 0xffffffff >>> 0 ? 1 : 0;
    const isMulticast = !isBroadcast && ((lo >>> 24) & 1) === 1 ? 1 : 0;
    const isUnicast = !isBroadcast && !isMulticast ? 1 : 0;
    return { is_broadcast: isBroadcast, is_multicast: isMulticast, is_unicast: isUnicast };
  },
  meta: { category: 'networking', icon: 'EA', description: 'MAC address classifier' },
});

/**
 * Memory bus multiplexer. Routes a 32-bit address into one of five
 * peripheral regions (data RAM, MMIO ranges, etc.) based on per-port
 * `base`/`end` arguments. Asserts the matching port's `pN_read`/`pN_write`
 * strobes and returns the selected port's data on `read_data`.
 *
 * **Inputs:** `addr`, `write_data` — `bus(32)`; `mem_read`, `mem_write` — `bit`;
 * `funct3` — `bus(3)`; `read_data_0`..`read_data_4` — `bus(32)`
 * **Outputs:** `local_addr`, `write_data_out`, `read_data` — `bus(32)`;
 * `funct3_out` — `bus(3)`; `p0_read`/`p0_write`..`p4_read`/`p4_write` — `bit`
 */
export const MemBusMux = circuit('MemBusMux', {
  inputs: {
    addr: bus(32),
    write_data: bus(32),
    mem_read: bit,
    mem_write: bit,
    funct3: bus(3),
    read_data_0: bus(32),
    read_data_1: bus(32),
    read_data_2: bus(32),
    read_data_3: bus(32),
    read_data_4: bus(32),
  },
  outputs: {
    local_addr: bus(32),
    write_data_out: bus(32),
    funct3_out: bus(3),
    read_data: bus(32),
    p0_read: bit,
    p0_write: bit,
    p1_read: bit,
    p1_write: bit,
    p2_read: bit,
    p2_write: bit,
    p3_read: bit,
    p3_write: bit,
    p4_read: bit,
    p4_write: bit,
  },
  eval: ({
    addr,
    write_data,
    mem_read,
    mem_write,
    funct3,
    read_data_0,
    read_data_1,
    read_data_2,
    read_data_3,
    read_data_4,
    base0,
    base1,
    base2,
    base3,
    base4,
    end0,
    end1,
    end2,
    end3,
    end4,
  }) => {
    const a = ((addr as number) ?? 0) >>> 0;
    const wd = ((write_data as number) ?? 0) >>> 0;
    const f3 = ((funct3 as number) ?? 0) & 0x7;
    const ranges = [
      {
        base: ((base0 as number) ?? 0x00010000) >>> 0,
        end: ((end0 as number) ?? 0x0001ffff) >>> 0,
      },
      {
        base: ((base1 as number) ?? 0x80000000) >>> 0,
        end: ((end1 as number) ?? 0x80000fff) >>> 0,
      },
      {
        base: ((base2 as number) ?? 0x80001000) >>> 0,
        end: ((end2 as number) ?? 0x80001fff) >>> 0,
      },
      {
        base: ((base3 as number) ?? 0x80002000) >>> 0,
        end: ((end3 as number) ?? 0x80002fff) >>> 0,
      },
      {
        base: ((base4 as number) ?? 0x00000000) >>> 0,
        end: ((end4 as number) ?? 0x0000ffff) >>> 0,
      },
    ];
    let match = -1;
    for (let i = 0; i < 5; i++) {
      if (a >= ranges[i].base && a <= ranges[i].end) {
        match = i;
        break;
      }
    }
    const localAddr = match >= 0 ? (a - ranges[match].base) >>> 0 : 0;
    const rdArr = [read_data_0, read_data_1, read_data_2, read_data_3, read_data_4].map(
      (v) => ((v as number) ?? 0) >>> 0,
    );
    const readData = match >= 0 ? rdArr[match] : 0;
    const mr = !!mem_read,
      mw = !!mem_write;
    return {
      local_addr: localAddr,
      write_data_out: wd,
      funct3_out: f3,
      read_data: readData,
      p0_read: match === 0 && mr ? 1 : 0,
      p0_write: match === 0 && mw ? 1 : 0,
      p1_read: match === 1 && mr ? 1 : 0,
      p1_write: match === 1 && mw ? 1 : 0,
      p2_read: match === 2 && mr ? 1 : 0,
      p2_write: match === 2 && mw ? 1 : 0,
      p3_read: match === 3 && mr ? 1 : 0,
      p3_write: match === 3 && mw ? 1 : 0,
      p4_read: match === 4 && mr ? 1 : 0,
      p4_write: match === 4 && mw ? 1 : 0,
    };
  },
  meta: { category: 'rv32i', icon: 'BUS', description: 'Memory bus multiplexer' },
});

/** What UART_TX's `onTick` reads: its bus pins and its text buffer. */
interface UartTxTick extends Omit<TextTick, 'data' | 'we'> {
  addr: number;
  write_data: number;
  mem_write: number;
}

/**
 * UART transmitter. Memory-mapped TX-only UART — a write to address 0
 * appends the low byte of `write_data` to the output text buffer (kept
 * to the most recent 4 KB). Simulation-only peripheral — not synthesizable
 * to Verilog.
 *
 * **Inputs:** `addr`, `write_data` — `bus(32)`; `mem_read`, `mem_write` — `bit`
 * **Output:** `read_data` — `bus(32)`
 */
export const UART_TX = circuit('UART_TX', {
  inputs: { addr: bus(32), write_data: bus(32), mem_read: bit, mem_write: bit },
  outputs: { read_data: bus(32) },
  // The same ring of the last 4 KB as `Console` (see `bufferText`).
  state: { text: mem(TEXT_BUFFER, 8), head: 0, length: 0 },
  eval: ({ mem_read }) => ({ read_data: mem_read ? 1 : 0 }),
  onTick: ({ addr, write_data, mem_write, text, head, length }: UartTxTick) => {
    if (!mem_write || addr !== 0) return { text, head, length };
    text[head] = write_data & 0xff;
    return { text, head: (head + 1) & 4095, length: Math.min(length + 1, 4096) };
  },
  view: bufferText,
  meta: { category: 'io', icon: 'TX', description: 'UART transmitter', synthesizable: false },
});

/** What UART_RX's `onTick` reads: its pin, its state and its `cyclesPerBit` option. */
interface UartTick {
  rx: number;
  countdown: number;
  index: number;
  shift: number;
  byte: number;
  cyclesPerBit?: number;
}

/**
 * UART receiver — turns a serial pin into bytes.
 *
 * The instrument for watching an imported design talk. A CPU that bit-bangs a
 * UART (SERV's `servant`, picosoc, most soft cores) exposes one output pin and
 * nothing else; wiring that pin here and `valid`/`data` into a `Console` prints
 * what the program is printing, with no glue written per design.
 *
 * `cyclesPerBit` is the design's clock rate divided by its baud rate, and you
 * almost always have to set it — the default of 16 is a placeholder, not a
 * guess at your design. SERV's `servant` bit-bangs at ~279 cycles per bit at
 * its default clock, so `UART_RX({ cyclesPerBit: 279 })` reads it.
 *
 * The frame is the usual 8-N-1: idle high, one low start bit, eight data bits
 * least-significant first, one high stop bit. Each bit is sampled once, in the
 * middle, which is where a sampling error is furthest from either edge. `valid`
 * pulses for a single tick as the stop bit is sampled.
 *
 * **Input:** `rx` — `bit`
 * **Outputs:** `data` — `bus(8)`; `valid` — `bit`
 *
 * **Example:** print what an imported SoC transmits
 * ```ts
 * circuit('Listen', {
 *   inputs:  { serial: bit },
 *   nodes:   { uart: UART_RX({ cyclesPerBit: 279 }), out: Console },
 *   connect: ({ inputs, nodes: { uart, out } }) => [
 *     inputs.serial.to(uart.rx),
 *     uart.data.to(out.data),
 *     uart.valid.to(out.we),
 *   ],
 * })
 * ```
 */
export const UART_RX = circuit(
  'UART_RX',
  // The factory takes `cyclesPerBit` only to type it: `onTick` reads it from its
  // argument, where each instance gets its own (#118).
  (_opts: { cyclesPerBit?: number } = {}) => {
    return {
      inputs: { rx: bit },
      outputs: { data: bus(8), valid: bit },
      // `index` is where in the frame the next sample lands: 0 before the line
      // has ever been seen idle, 1 idle, 2..9 the data bits, 10 the stop bit.
      // Counting from zero rather than using -1 for idle is not cosmetic — an
      // instantiated node's state starts at 0 whatever initial value it was
      // declared with, so a negative sentinel reads back as a real frame
      // position on the first tick.
      //
      // `shift` accumulates the frame; `byte` holds the last complete character
      // so `data` stays readable after `valid` drops.
      state: { countdown: 0, index: 0, shift: 0, byte: 0, pulse: 0 },
      eval: ({ byte, pulse }) => ({ data: (byte as number) & 0xff, valid: pulse as number }),
      onTick: ({ rx, countdown, index, shift, byte, cyclesPerBit = 16 }: UartTick) => {
        const period = Math.max(1, Math.floor(cyclesPerBit));
        // One and a half bit times from the falling edge lands in the middle of
        // data bit 0: half a bit to the centre of the start bit, one more to the next.
        const toFirstSample = period + Math.floor(period / 2);
        const level = rx ? 1 : 0;
        const idx = index as number;
        const held = byte as number;

        // State 0 exists because simulation is 2-state: an undriven pin reads 0,
        // which is indistinguishable from a start bit. Refusing to receive until
        // the line has rested high once means a design whose serial pin only
        // comes up after boot is read from its first real character rather than
        // locked to the power-on low and recovered several bytes later.
        if (idx === 0) {
          return { countdown: 0, index: level, shift: 0, byte: held, pulse: 0 };
        }

        if (idx === 1) {
          // Idle. The line rests high, so a low sample is the start bit.
          if (level === 1) return { countdown: 0, index: 1, shift: 0, byte: held, pulse: 0 };
          return { countdown: toFirstSample, index: 2, shift: 0, byte: held, pulse: 0 };
        }

        const remaining = countdown as number;
        if (remaining > 0) {
          return {
            countdown: remaining - 1,
            index: idx,
            shift: shift as number,
            byte: held,
            pulse: 0,
          };
        }

        if (idx <= 9) {
          // Least-significant bit first, so the first sample shifts down to bit
          // 0 by the time the eighth arrives.
          const next = (((shift as number) >>> 1) | (level << 7)) & 0xff;
          return { countdown: period - 1, index: idx + 1, shift: next, byte: held, pulse: 0 };
        }

        // Stop bit. The character is complete whether or not the framing held —
        // reporting the byte beats dropping it over a stop bit this never saw.
        return { countdown: 0, index: 1, shift: 0, byte: (shift as number) & 0xff, pulse: 1 };
      },
      meta: {
        category: 'io',
        icon: 'RX',
        description: 'UART receiver — turns a serial pin into bytes',
        synthesizable: false,
      },
    };
  },
);

/** What NIC_FIFO's eval and onTick read: its pins, its queues and their registers. */
interface NicTick {
  tx_addr: number;
  tx_write_data: number;
  tx_mem_read: number;
  tx_mem_write: number;
  rx_addr: number;
  rx_mem_read: number;
  rx_mem_write: number;
  net_rx_data: number;
  net_rx_valid: number;
  tx: MemoryAccess;
  rx: MemoryAccess;
  txCount: number;
  drainPtr: number;
  draining: number;
  rxWp: number;
  rxRp: number;
  rxCount: number;
}

/**
 * Network interface FIFO. Memory-mapped Ethernet-style NIC with separate
 * TX and RX queues. Write bytes to the TX queue and trigger a drain to
 * emit a frame onto the network port; receive frames into the RX queue
 * from the network side. Simulation-only peripheral — not synthesizable
 * to Verilog.
 *
 * **Inputs:** TX/RX `addr`/`write_data` + control strobes, plus network-side
 * `net_rx_data`/`net_rx_valid`/`net_rx_frame`.
 * **Outputs:** TX/RX read-data + network-side `net_tx_*` stream.
 */
export const NIC_FIFO = circuit('NIC_FIFO', {
  inputs: {
    tx_addr: bus(32),
    tx_write_data: bus(32),
    tx_mem_read: bit,
    tx_mem_write: bit,
    rx_addr: bus(32),
    rx_mem_read: bit,
    rx_mem_write: bit,
    net_rx_data: bus(32),
    net_rx_valid: bit,
    net_rx_frame: bit,
  },
  outputs: {
    tx_read_data: bus(32),
    rx_read_data: bus(32),
    net_tx_data: bus(32),
    net_tx_valid: bit,
    net_tx_frame: bit,
  },
  // Two queues of words, each a memory with its pointers as registers. `txCount`
  // words wait to send; a write to 0xc starts draining them onto the network, one
  // a tick. Received words land at `rxWp`; the CPU reads at `rxRp`.
  state: {
    tx: mem(4096, 32),
    rx: mem(4096, 32),
    txCount: 0,
    drainPtr: 0,
    draining: 0,
    rxWp: 0,
    rxRp: 0,
    rxCount: 0,
  },
  eval: ({
    tx_mem_read,
    rx_mem_read,
    tx_addr,
    rx_addr,
    tx,
    rx,
    txCount,
    drainPtr,
    draining,
    rxRp,
    rxCount,
  }: NicTick) => {
    let txReadData = 0;
    if (tx_mem_read && tx_addr === 0x8) txReadData = txCount;
    let rxReadData = 0;
    if (rx_mem_read && rx_addr === 0x0) rxReadData = rx[rxRp & 4095];
    else if (rx_mem_read && rx_addr === 0x8) rxReadData = rxCount;
    const sending = draining !== 0 && drainPtr < txCount;
    return {
      tx_read_data: txReadData,
      rx_read_data: rxReadData,
      net_tx_data: sending ? tx[drainPtr & 4095] : 0,
      net_tx_valid: sending ? 1 : 0,
      net_tx_frame: sending && drainPtr + 1 >= txCount ? 1 : 0,
    };
  },
  onTick: ({
    tx_addr,
    tx_write_data,
    tx_mem_write,
    rx_addr,
    rx_mem_write,
    net_rx_data,
    net_rx_valid,
    tx,
    rx,
    txCount,
    drainPtr,
    draining,
    rxWp,
    rxRp,
    rxCount,
  }: NicTick) => {
    let count = txCount;
    let ptr = drainPtr;
    let drain = draining;
    if (tx_mem_write && tx_addr === 0x0) {
      tx[count & 4095] = tx_write_data;
      count = count + 1;
    } else if (tx_mem_write && tx_addr === 0xc) {
      ptr = 0;
      drain = 1;
    }
    // Draining as the tick began: send one word, and empty the queue after the last.
    if (draining && ptr < count) {
      ptr = ptr + 1;
      if (ptr >= count) {
        drain = 0;
        count = 0;
      }
    }
    let wp = rxWp;
    let rp = rxRp;
    let n = rxCount;
    if (net_rx_valid) {
      rx[wp & 4095] = net_rx_data;
      wp = wp + 1;
      n = n + 1;
    }
    if (rx_mem_write && rx_addr === 0x4 && n > 0) {
      rp = rp + 1;
      n = n - 1;
    }
    return {
      tx,
      rx,
      txCount: count,
      drainPtr: ptr,
      draining: drain,
      rxWp: wp,
      rxRp: rp,
      rxCount: n,
    };
  },
  meta: {
    category: 'networking',
    icon: 'NIC',
    description: 'Network interface FIFO',
    synthesizable: false,
  },
});
