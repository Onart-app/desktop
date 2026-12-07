import { z } from 'zod';

import { runPowerShellWithin } from '../engine/powershell.ts';

import type { NetworkIdentity, NetworkProbe } from '@onart/core';
import type { RunPowerShell } from '../engine/powershell.ts';

/**
 * The profile the default route goes out by and the hardware address of its gateway. The route with the lowest combined
 * metric is the one Windows uses; the gateway's address comes from the neighbour table, where a gateway in use always stands.
 * Nothing is printed when there is no route, no profile or no known gateway address (a VPN's on-link route has none).
 */
const IDENTIFY = String.raw`$route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
if ($route) {
  $profile = Get-NetConnectionProfile -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue | Select-Object -First 1
  $neighbor = Get-NetNeighbor -IPAddress $route.NextHop -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue |
    Where-Object { $_.LinkLayerAddress } | Select-Object -First 1
  if ($profile -and $neighbor) {
    ConvertTo-Json -Compress -InputObject ([pscustomobject]@{ name = [string]$profile.Name; gateway = [string]$neighbor.LinkLayerAddress })
  }
}`;

const IdentitySchema = z.object({ name: z.string().min(1), gateway: z.string() });

/** A hardware address in one spelling (lowercase, hyphens), or undefined for an empty or all-zero one. */
const gatewayOf = (text: string): string | undefined => {
  const plain = text.trim().toLowerCase().replaceAll(':', '-');
  return /^[0-9a-f]{2}(-[0-9a-f]{2}){5}$/.test(plain) && plain !== '00-00-00-00-00-00'
    ? plain
    : undefined;
};

/**
 * Reads PowerShell's answer: the identity it printed, or nothing when it printed none or its gateway address is no
 * hardware address.
 */
export const parseNetworkIdentity = (output: string): NetworkIdentity | undefined => {
  if (output.trim() === '') {
    return undefined;
  }
  const { name, gateway } = IdentitySchema.parse(JSON.parse(output));
  const hardware = gatewayOf(gateway);
  return hardware === undefined ? undefined : { name, gateway: hardware };
};

/** How long the read may take: a late answer is no answer, and the watch asks again at its next look. */
const NETWORK_READ_MS = 15_000;

/** The real {@link NetworkProbe}: Windows' connection profile and the default route's gateway, one PowerShell call (about a second). */
export const makeWindowsNetworkProbe = (
  run: RunPowerShell = runPowerShellWithin(NETWORK_READ_MS),
): NetworkProbe => ({
  identify: async () => parseNetworkIdentity(await run(IDENTIFY)),
});
