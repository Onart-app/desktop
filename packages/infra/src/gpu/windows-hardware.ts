import { z } from 'zod';

import { runPowerShell } from '../engine/powershell.ts';

import type { RunPowerShell } from '../engine/powershell.ts';
import type { HardwareGpu, HardwareVendor } from '@onart/contracts';

// The video adapters of a Windows PC: one read-only PowerShell call that joins the CIM adapter list (name, PCI id,
// driver) with the display class registry (the 64-bit dedicated memory CIM cannot print above 4 GiB). No admin, no GPU work.

/** The registry key of the display adapters' class; its numbered entries are the adapters. */
const DISPLAY_CLASS_KEY =
  'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\';

/** How many numbered entries of the class key are tried: a PC has a handful, and a removed adapter leaves a gap. */
const CLASS_ENTRIES = 32;

/**
 * The read: both lists as one JSON object. The class key is read entry by entry (`0000`, `0001`, …) because listing it is
 * refused to a standard user on some PCs; an entry that is missing or refused is skipped. A registry value stored as bytes
 * (some drivers do) is turned into a number, and a registry that gives nothing leaves CIM alone to answer.
 */
const WINDOWS_ADAPTERS_SCRIPT = String.raw`$adapters = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  [pscustomobject]@{ name = $_.Name; pnp = $_.PNPDeviceID; driver = $_.DriverVersion; ram = $_.AdapterRAM }
})
$classes = @()
foreach ($i in 0..${String(CLASS_ENTRIES - 1)}) {
  $entry = Get-ItemProperty -LiteralPath ('${DISPLAY_CLASS_KEY}' + ('{0:D4}' -f $i)) -ErrorAction SilentlyContinue
  if ($entry) {
    $memory = $entry.'HardwareInformation.qwMemorySize'
    if ($memory -is [byte[]]) { $memory = [BitConverter]::ToUInt64($memory, 0) }
    $classes += [pscustomobject]@{ id = $entry.MatchingDeviceId; memory = $memory }
  }
}
[pscustomobject]@{ adapters = $adapters; classes = $classes } | ConvertTo-Json -Compress -Depth 4`;

const PrintedSchema = z.object({
  adapters: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).nullable(),
  classes: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).nullable(),
});

const AdapterSchema = z.object({
  name: z.string().nullable(),
  pnp: z.string().nullable(),
  driver: z.string().nullable(),
  ram: z.number().nullable(),
});

const ClassEntrySchema = z.object({
  id: z.string().nullable(),
  memory: z.number().nullable(),
});

/** PCI vendor ids by maker; any other id is `other`. */
const VENDOR_OF_ID: Readonly<Record<string, HardwareVendor>> = {
  '10de': 'nvidia',
  '1002': 'amd',
  '8086': 'intel',
};

/** Microsoft's own: the basic render and the remote display adapters, which draw nothing a model can use. */
const MICROSOFT_VENDOR = '1414';

const MIB = 1024 * 1024;

/**
 * CIM prints `AdapterRAM` as a 32-bit number, so a card with 4 GiB or more reads as this cap (or just under it): a value at or
 * above it is not a size.
 */
const ADAPTER_RAM_CAP_BYTES = 0xff_f0_00_00;

/** An AMD or Intel adapter with less than this dedicated is integrated: its memory is a share of RAM. */
const INTEGRATED_BELOW_MB = 2048;

/** The two-id key a registry entry and an adapter are joined on: `ven_10de&dev_2204`. */
const idKey = (id: string | null): string | undefined =>
  /ven_[0-9a-f]{4}&dev_[0-9a-f]{4}/i.exec(id ?? '')?.[0].toLowerCase();

const vendorId = (pnp: string | null): string | undefined =>
  /ven_([0-9a-f]{4})/i.exec(pnp ?? '')?.[1]?.toLowerCase();

/** A list PowerShell printed: an array, or the bare object it prints for a list of one. */
const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];

/**
 * NVIDIA's version in Windows' form (`32.0.16.1742`) as NVIDIA prints it (`617.42`): the last digit of the third part and the
 * fourth part, with the dot before the last two digits. Other makers' versions, and a form that does not fit, stay as they are.
 */
const nvidiaVersion = (windowsVersion: string | null): string | null => {
  const match = windowsVersion === null ? null : /^\d+\.\d+\.(\d+)\.(\d+)$/.exec(windowsVersion);
  if (match === null) {
    return windowsVersion;
  }
  const digits = `${match[1]?.slice(-1) ?? ''}${match[2] ?? ''}`;
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

/** The dedicated memory in MiB: the registry's 64-bit figure, else CIM's when it is under its cap, else null. */
const dedicatedMb = (registryBytes: number | null, cimBytes: number | null): number | null => {
  const cim = cimBytes !== null && cimBytes < ADAPTER_RAM_CAP_BYTES ? cimBytes : null;
  const bytes = registryBytes !== null && registryBytes > 0 ? registryBytes : cim;
  return bytes === null ? null : Math.round(bytes / MIB);
};

/** The makers whose adapters can be integrated (NVIDIA draws with its own memory, and an unknown maker's adapter is not judged). */
const SHARING_VENDORS: ReadonlySet<HardwareVendor> = new Set(['amd', 'intel']);

/** One CIM adapter as the studio holds it, with the registry's memory figure when the entry was met. */
const gpuOf = (
  adapter: z.infer<typeof AdapterSchema>,
  vendor: HardwareVendor,
  registryBytes: number | null,
): HardwareGpu => {
  const vramMb = dedicatedMb(registryBytes, adapter.ram);
  return {
    vendor,
    name: (adapter.name ?? '').trim(),
    vramMb,
    integrated: SHARING_VENDORS.has(vendor) && vramMb !== null && vramMb < INTEGRATED_BELOW_MB,
    driver: vendor === 'nvidia' ? nvidiaVersion(adapter.driver) : adapter.driver,
    computeCap: null,
  };
};

/**
 * Turns the script's output into the adapters. VRAM is the registry's 64-bit figure, else CIM's when it is under its cap, else
 * null. Basic and remote adapters are left out. A card that two entries could belong to takes them in order, so two of one
 * model each get their own figure. Throws on output that is not the script's JSON.
 */
export const parseWindowsAdapters = (output: string): HardwareGpu[] => {
  const printed = PrintedSchema.parse(JSON.parse(output));
  const classes = listOf(printed.classes).map((entry) => ClassEntrySchema.parse(entry));
  const taken = new Set<number>();
  return listOf(printed.adapters).flatMap((entry): HardwareGpu[] => {
    const adapter = AdapterSchema.parse(entry);
    const id = vendorId(adapter.pnp);
    if (id === MICROSOFT_VENDOR) {
      return [];
    }
    const key = idKey(adapter.pnp);
    const index = classes.findIndex(
      (row, at) => !taken.has(at) && key !== undefined && idKey(row.id) === key,
    );
    if (index >= 0) {
      taken.add(index);
    }
    return [gpuOf(adapter, VENDOR_OF_ID[id ?? ''] ?? 'other', classes[index]?.memory ?? null)];
  });
};

/**
 * Reads the adapters through one PowerShell call (1-3 s: never on a hot path). Rejects when PowerShell fails or prints
 * something else; the caller treats that as «not read».
 */
export const readWindowsAdapters = async (
  run: RunPowerShell = runPowerShell,
): Promise<HardwareGpu[]> => parseWindowsAdapters(await run(WINDOWS_ADAPTERS_SCRIPT));
