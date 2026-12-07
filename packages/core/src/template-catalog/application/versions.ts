import type { Manifest, TemplateEntry } from '@onart/contracts';

const versionOf = (entry: TemplateEntry): number[] => entry.manifest.version.split('.').map(Number);

/** Whether `a` is a newer version than `b`. */
export function isNewer(a: TemplateEntry, b: TemplateEntry): boolean {
  const [x, y] = [versionOf(a), versionOf(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) {
      return diff > 0;
    }
  }
  return false;
}

/** The newest version of each id. */
export function currentEntries(entries: readonly TemplateEntry[]): Map<string, TemplateEntry> {
  const current = new Map<string, TemplateEntry>();
  for (const entry of entries) {
    const seen = current.get(entry.manifest.id);
    if (seen === undefined || isNewer(entry, seen)) {
      current.set(entry.manifest.id, entry);
    }
  }
  return current;
}

/** The version each id serves: the one `held` names by its graph's hash, else the newest; none for an id `withdrawn` names. */
export function servedEntries(
  entries: readonly TemplateEntry[],
  held: Readonly<Record<string, string>> = {},
  withdrawn: readonly string[] = [],
): Map<string, TemplateEntry> {
  const served = currentEntries(entries);
  for (const entry of entries) {
    if (held[entry.manifest.id] === entry.graphSha256) {
      served.set(entry.manifest.id, entry);
    }
  }
  for (const id of withdrawn) {
    served.delete(id);
  }
  return served;
}

/**
 * The versions to hold after a refresh, by id: an entry with a file on this PC stays on the version it serves, so nothing changes under
 * the user's feet (same graph, same files, no download); an entry with nothing here moves to the newest.
 */
export async function heldVersions(
  entries: readonly TemplateEntry[],
  serving: ReadonlyMap<string, TemplateEntry>,
  isInstalled: (manifest: Manifest) => Promise<boolean>,
): Promise<Record<string, string>> {
  const newest = currentEntries(entries);
  const held: Record<string, string> = {};
  for (const [id, entry] of serving) {
    if (newest.get(id)?.graphSha256 !== entry.graphSha256 && (await isInstalled(entry.manifest))) {
      held[id] = entry.graphSha256;
    }
  }
  return held;
}
