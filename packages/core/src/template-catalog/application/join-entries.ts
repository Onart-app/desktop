import { joinInto } from '../domain/join-modes.ts';
import { pictureModeOf } from '../domain/picture-modes.ts';

import type { TemplateEntry } from '@onart/contracts';

/** The key of one version of an entry: its id and the hash of its graph. */
export const entryKey = (entry: TemplateEntry): string =>
  `${entry.manifest.id}/${entry.graphSha256}`;

/** What joining an edit template to an entry reads and changes of a build. */
export interface JoinRun {
  readonly current: ReadonlyMap<string, TemplateEntry>;
  /** The entries this build made, by id. */
  readonly made: Map<string, TemplateEntry>;
  /** Stored entries changed in place, by `entryKey`: the new one takes their place. */
  readonly refreshed: Map<string, TemplateEntry>;
  readonly deps: { readonly note?: (line: string) => void };
}

/**
 * Joins an edit template's entry to an entry of the same model as one more mode, when there is one (`joinInto`): into the version
 * this build made, else into the stored one (kept in `refreshed`, so its graph, hash, version and files stay). `true` when the template
 * is taken in, even when it adds nothing because the model has that mode already.
 */
export function joinedIn(run: JoinRun, entry: TemplateEntry): boolean {
  const { made, refreshed, current, deps } = run;
  const mode = pictureModeOf(entry.graph, entry.bindings);
  if (mode === undefined) {
    return false;
  }
  const stored = [...current.values()].map((one) => made.get(one.manifest.id) ?? one);
  const fresh = [...made.values()].filter((one) => !current.has(one.manifest.id));
  for (const target of [...stored, ...fresh]) {
    const latest = refreshed.get(entryKey(target)) ?? target;
    const joined = joinInto(latest, entry, mode);
    if (joined === undefined) {
      continue;
    }
    if (joined !== latest) {
      if (made.get(target.manifest.id) === target) {
        made.set(target.manifest.id, joined);
      } else {
        refreshed.set(entryKey(target), joined);
      }
    }
    deps.note?.(
      `${entry.manifest.catalog?.template?.name ?? entry.manifest.id} joins ${target.manifest.id} as the mode ${mode.name}`,
    );
    return true;
  }
  return false;
}
