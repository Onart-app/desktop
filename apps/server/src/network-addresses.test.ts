import { describe, expect, it } from 'vitest';

import { ownIpv4Addresses, phoneUrls } from './network-addresses.ts';

import type { InterfaceMap } from './network-addresses.ts';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal }) as const;
const v6 = (address: string) => ({ address, family: 'IPv6', internal: false }) as const;

describe('ownIpv4Addresses', () => {
  it('keeps the external IPv4 addresses and drops loopback, IPv6 and link-local ones', () => {
    const interfaces: InterfaceMap = {
      Loopback: [v4('127.0.0.1', true), v6('::1')],
      'Wi-Fi': [v6('fe80::1'), v4('192.168.1.20')],
      Ethernet: [v4('169.254.10.2')],
    };
    expect(ownIpv4Addresses(() => interfaces)).toEqual(['192.168.1.20']);
  });

  it('puts 192.168 first, then 10, then 172.16–31, then the rest, each range in numeric order', () => {
    const interfaces: InterfaceMap = {
      Tunnel: [v4('172.28.64.1'), v4('172.16.0.9')],
      Wi_Fi: [v4('192.168.10.7'), v4('192.168.2.7')],
      VPN: [v4('10.8.0.2'), v4('100.64.0.5')],
      Odd: [v4('172.32.0.1')],
    };
    expect(ownIpv4Addresses(() => interfaces)).toEqual([
      '192.168.2.7',
      '192.168.10.7',
      '10.8.0.2',
      '172.16.0.9',
      '172.28.64.1',
      '100.64.0.5',
      '172.32.0.1',
    ]);
  });

  it('leaves out the addresses of virtual switches and VMs, so the usual PC has one address', () => {
    const interfaces: InterfaceMap = {
      'Wi-Fi': [v4('192.168.1.20')],
      'vEthernet (WSL (Hyper-V firewall))': [v4('172.28.64.1')],
      'vEthernet (Default Switch)': [v4('172.17.176.1')],
      'VMware Network Adapter VMnet8': [v4('192.168.74.1')],
      'VirtualBox Host-Only Network': [v4('192.168.56.1')],
      Ethernet: [v4('10.0.0.4')],
    };
    expect(ownIpv4Addresses(() => interfaces)).toEqual(['192.168.1.20', '10.0.0.4']);
  });

  it('lists an address once, reads the numeric family of Node 18.0–18.3 too, and tolerates an empty adapter', () => {
    const interfaces: InterfaceMap = {
      A: [{ address: '192.168.1.5', family: 4 as unknown as 'IPv4', internal: false }],
      B: [v4('192.168.1.5')],
      C: undefined,
      D: [],
    };
    expect(ownIpv4Addresses(() => interfaces)).toEqual(['192.168.1.5']);
  });

  it('is empty on a PC with no network', () => {
    expect(ownIpv4Addresses(() => ({}))).toEqual([]);
  });
});

describe('phoneUrls', () => {
  it('names each address with the port the studio listens on', () => {
    expect(phoneUrls(['192.168.1.20', '10.0.0.4'], 9240)).toEqual([
      'http://192.168.1.20:9240',
      'http://10.0.0.4:9240',
    ]);
  });

  it('has nothing to open for a PC with no network', () => {
    expect(phoneUrls([], 9240)).toEqual([]);
  });
});
