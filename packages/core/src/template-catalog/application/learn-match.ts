import { deriveLoraMatch, weightsRoleOf } from '../domain/derive-match.ts';

import type { InstalledHeader, StoredMatches } from './ports.ts';
import type { LoraMatch, TemplateEntry } from '@onart/contracts';

/** The key an entry's blocks are kept under: its id and graph hash, so a new graph never reads the old one's. */
export const matchKeyOf = (entry: TemplateEntry): string =>
  `${entry.manifest.id}/${entry.graphSha256}`;

/**
 * Reads the LoRA match block of every variant whose file is whole on this PC and has none kept yet, from that file's own header
 * (`deriveLoraMatch`). Only entries that still carry the generic block are read: a hand-read block has no need of it. A variant whose
 * file is absent is asked again at the next call; one whose header cannot be read (not safetensors, a packed format) is asked once
 * per `tried` (the caller keeps it for the life of the process), so a file that never reads is not opened at every event.
 * @param tried The `<key>/<role>/<variant>` names already asked and answered with nothing to learn; filled here.
 * @returns the blocks kept plus what was read now; `undefined` when nothing new was learnt.
 */
export async function learnMatches(input: {
  entries: readonly TemplateEntry[];
  known: StoredMatches;
  read: InstalledHeader;
  tried: Set<string>;
}): Promise<StoredMatches | undefined> {
  const { entries, known, read, tried } = input;
  let next: Record<string, Record<string, LoraMatch>> | undefined;
  for (const entry of entries) {
    const key = matchKeyOf(entry);
    for (const [role, variant] of wanted(entry)) {
      const asked = `${key}/${role}/${variant}`;
      if (known[key]?.[variant] !== undefined || tried.has(asked)) {
        continue;
      }
      const match = await read(entry.manifest, role, variant).then(
        (found) => (found === undefined ? undefined : (deriveLoraMatch(found) ?? null)),
        () => null, // a file here with no readable header: nothing to learn from it, not asked again
      );
      if (match === null) {
        tried.add(asked);
      } else if (match !== undefined) {
        next ??= Object.fromEntries(
          Object.entries(known).map(([name, blocks]) => [name, { ...blocks }]),
        );
        next[key] = { ...next[key], [variant]: match };
      }
    }
  }
  return next;
}

/** The role and variant ids of the files of an entry that still carry the generic block: the ones a block can be read from. */
function wanted(entry: TemplateEntry): [string, string][] {
  const role = weightsRoleOf(entry.manifest);
  if (role === undefined || entry.manifest.loras?.match.generic !== true) {
    return [];
  }
  return (entry.manifest.sources?.[role]?.variants ?? []).map((variant): [string, string] => [
    role,
    variant.id,
  ]);
}
