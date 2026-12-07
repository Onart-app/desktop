import { downloadableFile, installPlace } from '../../hub/index.ts';
import {
  isProjectorFile,
  isQuantName,
  isSplitFile,
  splitPartOf,
  splitSetOf,
  unsplitStem,
} from '../../llm-runtime/index.ts';

import type { HubSiblingRaw } from '../../hub/index.ts';

// Classifying the `.gguf` files of a repo, and where a downloaded one goes. Pure.

/** A `.gguf` file the studio can show: a quant of the model or its vision projector. */
export interface GgufEntry {
  readonly path: string;
  /** The quant label (`Q6_K`, `UD-Q4_K_XL`, `F16`), or the file's stem when the name has none. */
  readonly label: string;
  readonly role: 'model' | 'projector';
  readonly bytes: number;
  readonly sha256: string;
  /**
   * A quant split in parts (`-00001-of-00003`) is one entry: `path` and `sha256` are the first part's (the file llama-server is
   * given), `bytes` the sum, and `parts` every part in order.
   */
  readonly parts?: readonly GgufPart[];
  /** A split quant with a part the repo does not offer whole: listed, never downloaded. */
  readonly split?: true;
}

/** One part of a split quant. */
export interface GgufPart {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** A repo's `.gguf` files told apart. */
export interface GgufFiles {
  /** The quants, in the repo's order. */
  readonly models: readonly GgufEntry[];
  /** The vision projectors, in the repo's order. */
  readonly projectors: readonly GgufEntry[];
}

const EXTENSION = '.gguf';

/** Files that carry no model to run: draft heads (`mtp-*`, `eagle3-*`), their folder `MTP/`, importance matrices. */
function isIgnored(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';
  return (
    /^(?:mtp|eagle3)-/i.test(name) ||
    segments.slice(0, -1).some((dir) => dir.toLowerCase() === 'mtp') ||
    /imatrix/i.test(path)
  );
}

/**
 * The quant label of a file: the stem's last `-` segment when it looks like a quant, keeping a `UD-` prefix (Unsloth's
 * dynamic quants); otherwise the whole stem. A projector's `mmproj` segment is skipped (`…-BF16-mmproj` → `BF16`).
 */
export function quantLabelOf(path: string, projector: boolean): string {
  const stem = unsplitStem(path);
  const segments = stem.split('-').filter((part) => !(projector && isProjectorFile(part)));
  const last = segments.at(-1);
  if (last === undefined || !isQuantName(last)) {
    return stem;
  }
  const quant = last.toUpperCase();
  return segments.at(-2)?.toUpperCase() === 'UD' ? `UD-${quant}` : quant;
}

/** The one entry a split quant makes of its parts: whole when every part is offered, else marked `split`. */
function joinParts(parts: readonly GgufEntry[]): GgufEntry {
  const first = parts[0];
  if (first === undefined) {
    throw new Error('a split quant has no part');
  }
  const set = splitSetOf(
    first.path,
    parts.map((part) => part.path),
  );
  const sum = parts.reduce((total, part) => total + part.bytes, 0);
  return set?.whole === true
    ? {
        ...first,
        bytes: sum,
        parts: parts.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
      }
    : { ...first, bytes: sum, split: true };
}

/**
 * Makes one entry of each split quant: its parts, ordered, as one model (the first part's path, the parts' bytes summed). The group
 * stands where its first listed part stood.
 */
function joinSplits(models: readonly GgufEntry[]): GgufEntry[] {
  const groups = new Map<string, GgufEntry[]>();
  const joined: (GgufEntry | string)[] = [];
  for (const entry of models) {
    const part = splitPartOf(entry.path);
    if (part === undefined) {
      joined.push(entry);
      continue;
    }
    const key = `${part.base}|${String(part.count)}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [entry]);
      joined.push(key);
    } else {
      group.push(entry);
    }
  }
  return joined.map((one) =>
    typeof one === 'string'
      ? joinParts(
          (groups.get(one) ?? []).toSorted(
            (a, b) => (splitPartOf(a.path)?.index ?? 0) - (splitPartOf(b.path)?.index ?? 0),
          ),
        )
      : one,
  );
}

/**
 * Sorts a repo's files into quants and projectors: only `.gguf`, not hidden (no segment starts with a dot), with a
 * size above zero and an LFS sha256 (the hub kit's rule); draft heads and importance matrices are dropped; the parts of a split
 * quant are one quant ({@link GgufEntry.parts}), marked `split` when a part is missing.
 */
export function classifyGguf(siblings: readonly HubSiblingRaw[]): GgufFiles {
  const models: GgufEntry[] = [];
  const projectors: GgufEntry[] = [];
  for (const sibling of siblings) {
    const offered = isIgnored(sibling.path) ? undefined : downloadableFile(sibling, EXTENSION);
    if (offered === undefined) {
      continue;
    }
    const projector = isProjectorFile(offered.path);
    const entry: GgufEntry = {
      ...offered,
      label: quantLabelOf(offered.path, projector),
      role: projector ? 'projector' : 'model',
      ...(isSplitFile(offered.path) && projector ? { split: true as const } : {}),
    };
    (projector ? projectors : models).push(entry);
  }
  return { models: joinSplits(models), projectors };
}

/** Where a downloaded file goes and what the studio calls it. */
export interface InstallPlan {
  /** Relative to a model root, `/` separators: `llm/hf/<owner>/<repo>[/<dirs>]`. */
  readonly folder: string;
  /** The file name as saved. */
  readonly name: string;
  /** The installed id: the path under `llm/` (what `llm.local.active` stores), `hf/<owner>/<repo>[/<dirs>]/<name>`. */
  readonly id: string;
  /** The folder part of {@link InstallPlan.id}, without the file name. */
  readonly dir: string;
}

/**
 * Where a file of a repo is saved: `llm/hf/<owner>/<repo>/<dirs of the path>` under a model root, and the installed id
 * that follows.
 * @throws {AppError} `CONFLICT` with `details.reason: 'path'` when the path is not a safe `.gguf` path (the hub kit's rule).
 */
export function installPlan(repo: string, path: string): InstallPlan {
  const { dir, name } = installPlace(repo, path, EXTENSION);
  return { folder: `llm/${dir}`, name, id: `${dir}/${name}`, dir };
}
