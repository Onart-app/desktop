import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  AppError,
  DiffusionCauseSchema,
  FileSignatureSchema,
  LoraMatchSchema,
  ModelIdSchema,
  parseStored,
  TemplateEntrySchema,
} from '@onart/contracts';
import { isNewer, matchKeyOf } from '@onart/core';
import { z } from 'zod';

import { sweepParts } from '../files/atomic-file.ts';
import { renameRetrying } from '../files/rename-retrying.ts';

import type { EntryStore, StoredCatalog, StoredMatches, UnbuiltRow } from '@onart/core';
import type { TemplateEntry } from '@onart/contracts';

/**
 * The newest versions of one entry the store keeps; older ones go unless something names them. The bound is generous and never by
 * age on purpose: a frame row carries no reference to the version it was made with, so nothing can prove a version unused. An
 * installed entry's version is kept regardless (`keep`).
 */
export const KEPT_VERSIONS = 20;

const LIST_FILE = 'catalog.json';

/** An unbuilt template as the list holds it; a row that does not read is dropped, so one bad row never breaks the catalog's page. */
const UnbuiltRowSchema = z.object({
  id: ModelIdSchema,
  template: z.string().min(1),
  title: z.string().min(1),
  reason: z.string().min(1),
  /** The reason as a code; a row stored before codes has none and is judged again at the next refresh. */
  cause: DiffusionCauseSchema.optional().catch(undefined),
  date: z.string().optional(),
  signature: FileSignatureSchema.optional(),
});

/** The versions the list holds: id → graph hash. */
const HeldSchema = z.record(ModelIdSchema, z.string().regex(/^[0-9a-f]{64}$/));

/** The ids the catalog does not serve, whose files stay here. */
const WithdrawnSchema = z.array(ModelIdSchema);

/** The LoRA blocks read from installed files: `<id>/<hash>` → variant id → block. */
const MatchesSchema = z.record(
  z.string().regex(/^[\w.-]+\/[0-9a-f]{64}$/),
  z.record(z.string().min(1), LoraMatchSchema),
);

/** `catalog.json` as read: nothing in it is trusted before it is parsed. */
interface ListedFile {
  readonly indexVersion?: unknown;
  readonly unbuilt?: unknown;
  readonly held?: unknown;
  readonly withdrawn?: unknown;
  readonly nodeList?: unknown;
  readonly matches?: unknown;
  readonly builtAt?: unknown;
}

/** What `makeEntryStore` is built from. */
export interface EntryStoreOptions {
  /** The folder the entries live in (ours: `<data>/catalog/templates`). */
  readonly dir: string;
}

const entryFile = (dir: string, entry: TemplateEntry): string =>
  join(dir, entry.manifest.id, `${entry.graphSha256}.json`);

/** Reads a JSON file; `undefined` when it is missing or not JSON. */
async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // a half-written or damaged file is as good as absent: the next refresh builds it again
  }
}

/** Every entry file under `dir`: a file that is not a valid entry of its folder and hash name is skipped. */
async function readEntries(dir: string): Promise<TemplateEntry[]> {
  const folders = await readdir(dir).catch(() => [] as string[]);
  const found: TemplateEntry[] = [];
  for (const id of folders.filter((name) => ModelIdSchema.safeParse(name).success)) {
    for (const name of await readdir(join(dir, id)).catch(() => [] as string[])) {
      const parsed = parseStored(TemplateEntrySchema, await readJson(join(dir, id, name)));
      if (
        parsed.success &&
        parsed.data.manifest.id === id &&
        name === `${parsed.data.graphSha256}.json`
      ) {
        found.push(parsed.data);
      }
    }
  }
  return found;
}

/** The files of the versions beyond the bound: per id the newest {@link KEPT_VERSIONS} stay, and any `keep` names. */
function beyondBound(
  entries: readonly TemplateEntry[],
  keep: (entry: TemplateEntry) => boolean,
): TemplateEntry[] {
  const byId = Map.groupBy(entries, (entry) => entry.manifest.id);
  return [...byId.values()].flatMap((versions) =>
    versions
      .toSorted((a, b) => (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : 0))
      .slice(KEPT_VERSIONS)
      .filter((entry) => !keep(entry)),
  );
}

/** The rows of the unbuilt list that parse. */
function unbuiltOf(rows: unknown): UnbuiltRow[] {
  return (Array.isArray(rows) ? (rows as unknown[]) : []).flatMap((row): UnbuiltRow[] => {
    const parsed = UnbuiltRowSchema.safeParse(row);
    return parsed.success ? [parsed.data as UnbuiltRow] : [];
  });
}

/** What `catalog.json` says besides the entries: each part is kept only when it parses, so one damaged part never loses the others. */
function partsOf(listed: ListedFile | undefined): Omit<StoredCatalog, 'entries' | 'at'> {
  const held = HeldSchema.safeParse(listed?.held);
  const withdrawn = WithdrawnSchema.safeParse(listed?.withdrawn);
  const matches = MatchesSchema.safeParse(listed?.matches);
  return {
    unbuilt: unbuiltOf(listed?.unbuilt),
    ...(typeof listed?.indexVersion === 'string' ? { indexVersion: listed.indexVersion } : {}),
    ...(held.success ? { held: held.data } : {}),
    ...(withdrawn.success ? { withdrawn: withdrawn.data } : {}),
    ...(typeof listed?.nodeList === 'string' ? { nodeList: listed.nodeList } : {}),
    ...(matches.success ? { matches: matches.data } : {}),
  };
}

/** The blocks the catalog holds for the versions it holds: one of a version beyond the bound goes with its file. */
function matchesOf(catalog: StoredCatalog): StoredMatches | undefined {
  const live = new Set(catalog.entries.map(matchKeyOf));
  const kept = Object.entries(catalog.matches ?? {}).filter(([key]) => live.has(key));
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

const unlinkQuietly = (file: string): Promise<void> => unlink(file).catch(() => undefined); // our own staged or old file; one that stays is swept by the next commit

const restoreQuietly = (file: string, content: string): Promise<void> =>
  writeFile(file, content).catch(() => undefined); // the file holds the same graph with a newer LoRA block: still a valid entry

/** Writes `content` to a staging name next to `file`. */
async function stage(file: string, content: string): Promise<string> {
  const temp = `${file}.${randomBytes(4).toString('hex')}.part`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(temp, content);
  return temp;
}

/**
 * The built entries under `dir`, one file per id and graph hash (`<id>/<hash>.json`) and `catalog.json` (the index's version and the unbuilt templates) beside them. A commit stages
 * every new or changed file under a `.part` name first and renames them only when all are written, the list of unbuilt templates last; a failure
 * removes what that commit made and puts back what it replaced, so the store is as it was. Versions of an id beyond {@link KEPT_VERSIONS} are removed, except the
 * ones `keep` names.
 */
export function makeEntryStore(options: EntryStoreOptions): EntryStore {
  const { dir } = options;
  return {
    async read(): Promise<StoredCatalog> {
      const list = join(dir, LIST_FILE);
      const listed = (await readJson(list)) as ListedFile | undefined;
      const written = await stat(list).then(
        (info) => info.mtimeMs,
        () => undefined, // no list yet: nothing was ever committed
      );
      const built = typeof listed?.builtAt === 'number' ? listed.builtAt : written; // a list from before the field: its mtime
      return {
        entries: await readEntries(dir),
        ...partsOf(listed),
        ...(built === undefined ? {} : { at: built }),
      };
    },
    async commit(catalog, keep): Promise<void> {
      await sweepParts(dir); // what a commit staged before its process died: only a commit stages here, and one runs at a time
      const onDisk = new Map(
        (await readEntries(dir)).map((entry) => [entryFile(dir, entry), JSON.stringify(entry)]),
      );
      const fresh = catalog.entries.filter(
        (entry) => onDisk.get(entryFile(dir, entry)) !== JSON.stringify(entry),
      );
      const staged: { temp: string; file: string }[] = [];
      const made: string[] = [];
      try {
        for (const entry of fresh) {
          const file = entryFile(dir, entry);
          staged.push({ temp: await stage(file, JSON.stringify(entry)), file });
        }
        const list = join(dir, LIST_FILE);
        staged.push({
          temp: await stage(
            list,
            JSON.stringify({
              indexVersion: catalog.indexVersion,
              unbuilt: catalog.unbuilt,
              held: catalog.held,
              withdrawn: catalog.withdrawn,
              nodeList: catalog.nodeList,
              matches: matchesOf(catalog),
              builtAt: catalog.at,
            }),
          ),
          file: list,
        });
        for (const { temp, file } of staged) {
          await renameRetrying(temp, file);
          made.push(file);
        }
      } catch (error) {
        await Promise.all([
          ...staged.map(({ temp }) => unlinkQuietly(temp)),
          ...made.map((file) => {
            const before = onDisk.get(file);
            // an entry the commit replaced goes back; losing it would lose a version a model on this PC may serve
            return before === undefined ? unlinkQuietly(file) : restoreQuietly(file, before);
          }),
        ]);
        throw new AppError('INTERNAL', `Cannot store the catalog entries in ${dir}`, {
          details: { path: dir },
          cause: error,
        });
      }
      await Promise.all(
        beyondBound(catalog.entries, keep).map((entry) => unlinkQuietly(entryFile(dir, entry))),
      );
    },
  };
}
