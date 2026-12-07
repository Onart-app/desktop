import { AppError, pathPairFromWindows, splitTriggerWords } from '@onart/contracts';

import { repoUrl } from '../../hub/index.ts';
import { hasEncoderHalf } from '../domain/encoder.ts';
import { loraLabel } from '../domain/label.ts';
import { judgeLora } from '../domain/judge.ts';
import { findLoraName } from '../domain/names.ts';
import { headerRecommended } from '../domain/recommended.ts';
import { baseModelOf, headerNotes, triggerWordsFromMetadata } from '../domain/trigger-words.ts';
import { makeLoraIndex } from './lora-index.ts';

import type { Verdict } from '../domain/judge.ts';
import type { HeaderRecommended } from '../domain/recommended.ts';
import type { Indexed, Known, LoraIndex } from './lora-index.ts';
import type {
  LoraFiles,
  LoraHashCache,
  LoraOrigin,
  LoraOriginStore,
  LoraTriggerStore,
} from './ports.ts';
import type {
  LoraEntry,
  LoraTriggerSource,
  LoraUse,
  Manifest,
  ResolvedLora,
} from '@onart/contracts';

/** What `makeLoraCatalog` needs. */
export interface LoraCatalogDeps {
  files: LoraFiles;
  hashes: LoraHashCache;
  triggers: LoraTriggerStore;
  /**
   * Where downloaded files came from: an entry whose sha256 is stored gets its `origin`, its repo's
   * label and the trigger words the card, README or examples gave. Without it every file is hand-dropped.
   */
  origins?: LoraOriginStore;
  /** The `loras` folders in search order, like ComfyUI's (the first holding a name wins). */
  folders: () => readonly string[];
  /** Hears a file that could not be hashed (it is retried only after it changes). */
  onHashError?: (error: unknown, path: string) => void;
}

/** The LoRA catalog: what is installed, how it fits a model, and its hashes. */
export interface LoraCatalog {
  /**
   * Scans now and judges each file against `manifest` (compatible first, then unrecognised,
   * then incompatible; by name inside a group). Without a model nothing is judged: every file
   * is `unknown`. Hashes are filled in the background; `sha256` is null until then.
   */
  list: (manifest?: Manifest) => Promise<LoraEntry[]>;
  /**
   * Turns the request's LoRAs into resolved ones for `manifest`, waiting for any hash still
   * running. A name may be typed loosely (`/`, letter case, no extension).
   * @throws {AppError} `NOT_FOUND` (no such file), `INVALID_INPUT` (the same file twice, a
   * file that cannot be hashed), `UNSUPPORTED_BY_MODEL` (the model takes no LoRAs; a file judged for another model is used with a warning).
   */
  resolve: (
    manifest: Manifest,
    uses: readonly LoraUse[],
  ) => Promise<{ loras: ResolvedLora[]; warnings: string[] }>;
  /**
   * Stores the user's trigger words for a file (an empty list forgets them, so the file's own
   * metadata shows again).
   * @returns the words `list` now shows for it.
   * @throws {AppError} `NOT_FOUND` when no such file is installed.
   */
  setTriggerWords: (
    name: string,
    words: readonly string[],
  ) => Promise<{ name: string; triggerWords: string[] }>;
  /**
   * What the file's own header says about using it (`modelspec.description`, `modelspec.usage_hint`), joined and cut
   * to 600 characters; `undefined` when it says nothing or no such file is installed (the prompt helper's
   * notes for a LoRA put in by hand).
   */
  notes: (name: string) => Promise<string | undefined>;
  /**
   * What the file's own header recommends for drawing (`recommended_strength`, an inference `steps`); `undefined` when no such
   * file is installed or its header could not be read. A scan reads no card: the header is the one the catalog already holds.
   */
  recommended: (name: string) => Promise<HeaderRecommended | undefined>;
  /** Resolves when no hash is running; for tests and shutdown. */
  settled: () => Promise<void>;
  /** Ends the background hashing (an aborted file is hashed again at the next start) and resolves once it has unwound; for shutdown. */
  stop: () => Promise<void>;
  /**
   * Takes the verified sha256 of a file the studio just downloaded, so it is never hashed again (no I/O:
   * the next `list` that finds the file at `path` keeps the hash and saves it). The origin joins by that hash,
   * so the panel shows the file with its label and words at once.
   */
  rememberHash: (path: string, sha256: string) => void;
  /** Forgets the headers and hashes of files deleted for good (their paths lower case with `/`), in memory and in the saved cache. */
  forget: (gone: ReadonlySet<string>) => Promise<void>;
}

const RANK = { compatible: 0, unknown: 1, incompatible: 2 } as const;

const notFound = (name: string): AppError =>
  new AppError('NOT_FOUND', `No LoRA ${name} in the LoRA folders`, { details: { name } });

const verdictOf = (entry: Known, manifest: Manifest | undefined): Verdict =>
  manifest === undefined
    ? { compatibility: 'unknown', reason: 'No model chosen' }
    : judgeLora(entry.read, manifest);

/** The file named by `typed` among the scanned ones, in the catalog's own spelling. */
const find = (scanned: readonly Indexed[], typed: string): Indexed | undefined => {
  const name = findLoraName(
    scanned.map((one) => one.file.name),
    typed,
  );
  return scanned.find((one) => one.file.name === name);
};

/** The origin stored for a hashed file, if the studio downloaded it. */
const originOf = (
  origins: LoraOriginStore | undefined,
  { entry }: Indexed,
): LoraOrigin | undefined => (entry.sha256 === undefined ? undefined : origins?.get(entry.sha256));

/** What the downloaded file's origin gave: the card's, README's or examples' words, if any. */
const derivedWords = (
  origin: LoraOrigin | undefined,
): { words: string[]; source: LoraTriggerSource } | undefined =>
  origin !== undefined && origin.triggerWords.length > 0 && origin.triggerSource !== null
    ? { words: [...origin.triggerWords], source: origin.triggerSource }
    : undefined;

/**
 * The words a file shows and where they came from, the first source that has any: the user's stored ones, the
 * card's `instance_prompt`, the file's own metadata, then the README and widget examples (the last two are
 * heuristics, so the file's header outranks them).
 */
const triggersOf = (
  triggers: LoraTriggerStore,
  origin: LoraOrigin | undefined,
  { file, entry }: Indexed,
): { words: string[]; source: LoraTriggerSource | null } => {
  const stored = triggers.all().get(file.name);
  if (stored !== undefined) {
    return { words: [...stored], source: stored.length > 0 ? 'user' : null };
  }
  const derived = derivedWords(origin);
  const own = 'header' in entry.read ? triggerWordsFromMetadata(entry.read.header.metadata) : [];
  const ranked = [
    ...(derived?.source === 'card' ? [derived] : []),
    ...(own.length > 0 ? [{ words: own, source: 'file' as const }] : []),
    ...(derived === undefined ? [] : [derived]),
  ];
  return ranked[0] ?? { words: [], source: null };
};

const toEntry = (
  triggers: LoraTriggerStore,
  item: Indexed,
  context: { manifest: Manifest | undefined; origin: LoraOrigin | undefined; repoFiles: number },
): LoraEntry => {
  const { file, entry } = item;
  const { origin } = context;
  const verdict = verdictOf(entry, context.manifest);
  const shown = triggersOf(triggers, origin, item);
  const baseModel = 'header' in entry.read ? baseModelOf(entry.read.header.metadata) : undefined;
  return {
    name: file.name,
    sha256: entry.sha256 ?? null,
    sizeBytes: file.sizeBytes,
    modifiedAt: new Date(file.mtimeMs).toISOString(),
    path: pathPairFromWindows(file.path),
    compatibility: verdict.compatibility,
    ...(verdict.reason === undefined ? {} : { reason: verdict.reason }),
    triggerWords: shown.words,
    label: loraLabel({ name: file.name, originLabel: origin?.label, repoFiles: context.repoFiles }),
    triggerSource: shown.source,
    ...(baseModel === undefined ? {} : { baseModel }),
    ...(origin === undefined
      ? {}
      : {
          origin: {
            repo: origin.repo,
            revision: origin.revision,
            path: origin.path,
            url: repoUrl(origin.repo),
          },
        }),
  };
};

/** One typed LoRA as a resolved one, or the refusal; `warnings` gets what to tell the author. */
const resolveOne = async (
  index: LoraIndex,
  manifest: Manifest,
  { use, found }: { use: LoraUse; found: Indexed },
  warnings: string[],
): Promise<ResolvedLora> => {
  const name = found.file.name;
  const verdict = verdictOf(found.entry, manifest);
  if (verdict.compatibility === 'incompatible') {
    // A verdict from tensor names is a guess, not the engine's word: the file goes in, the author is told.
    warnings.push(
      `The LoRA ${name} does not look made for ${manifest.label} (${verdict.reason ?? 'another model'}); it is used anyway`,
    );
  } else if (verdict.compatibility === 'unknown') {
    warnings.push(`The LoRA ${name} was not recognised as made for ${manifest.label}`);
  }
  const sha256 = await index.sha256Of(found);
  if (sha256 === undefined) {
    throw new AppError('INVALID_INPUT', `Cannot read the LoRA ${name} to hash it`, {
      details: { name },
    });
  }
  const strength = use.strength ?? manifest.loras?.strength.default ?? 1;
  if (!('header' in found.entry.read) || !hasEncoderHalf(found.entry.read.header)) {
    return { name, sha256, strength };
  }
  if (manifest.loras?.encoder === true) {
    return { name, sha256, strength, encoder: true };
  }
  warnings.push(
    `The LoRA ${name} has a text-encoder part that ${manifest.label} cannot apply; only its model part is used`,
  );
  return { name, sha256, strength };
};

/** Every typed LoRA of a request, in order, with the warnings they raised. */
const resolveAll = async (
  index: LoraIndex,
  manifest: Manifest,
  uses: readonly LoraUse[],
): Promise<{ loras: ResolvedLora[]; warnings: string[] }> => {
  if (manifest.loras === undefined) {
    throw new AppError('UNSUPPORTED_BY_MODEL', `${manifest.label} takes no LoRAs`);
  }
  const scanned = await index.scan();
  const loras: ResolvedLora[] = [];
  const warnings: string[] = [];
  for (const use of uses) {
    const found = find(scanned, use.name);
    if (found === undefined) {
      throw notFound(use.name);
    }
    if (loras.some((lora) => lora.name === found.file.name)) {
      throw new AppError('INVALID_INPUT', `The LoRA ${found.file.name} is listed twice`, {
        details: { name: found.file.name },
      });
    }
    loras.push(await resolveOne(index, manifest, { use, found }, warnings));
  }
  return { loras, warnings };
};

/** The files of one scan with their origins, and how many files each repo has in it. */
const withOrigins = (
  origins: LoraOriginStore | undefined,
  scanned: readonly Indexed[],
): { item: Indexed; origin: LoraOrigin | undefined; repoFiles: number }[] => {
  const found = scanned.map((item) => ({ item, origin: originOf(origins, item) }));
  const perRepo = new Map<string, number>();
  for (const { origin } of found) {
    if (origin !== undefined) {
      perRepo.set(origin.repo, (perRepo.get(origin.repo) ?? 0) + 1);
    }
  }
  return found.map((one) => ({
    ...one,
    repoFiles: one.origin === undefined ? 0 : (perRepo.get(one.origin.repo) ?? 0),
  }));
};

/** Builds the catalog over its ports. */
export const makeLoraCatalog = (deps: LoraCatalogDeps): LoraCatalog => {
  const index = makeLoraIndex(deps);
  return {
    list: async (manifest) => {
      const scanned = await index.scan();
      for (const item of scanned) {
        index.hashInBackground(item);
      }
      return withOrigins(deps.origins, scanned)
        .map(({ item, origin, repoFiles }) =>
          toEntry(deps.triggers, item, { manifest, origin, repoFiles }),
        )
        .sort(
          (a, b) =>
            RANK[a.compatibility] - RANK[b.compatibility] ||
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
        );
    },
    resolve: (manifest, uses) => resolveAll(index, manifest, uses),
    setTriggerWords: async (name, words) => {
      const found = find(await index.scan(), name);
      if (found === undefined) {
        throw notFound(name);
      }
      const cleaned = splitTriggerWords(words.join(','));
      if (cleaned.length === 0) {
        deps.triggers.clear(found.file.name);
      } else {
        deps.triggers.set(found.file.name, cleaned);
      }
      return {
        name: found.file.name,
        triggerWords: triggersOf(deps.triggers, originOf(deps.origins, found), found).words,
      };
    },
    notes: async (name) => {
      const found = find(await index.scan(), name);
      return found !== undefined && 'header' in found.entry.read
        ? headerNotes(found.entry.read.header.metadata)
        : undefined;
    },
    recommended: async (name) => {
      const found = find(await index.scan(), name);
      return found !== undefined && 'header' in found.entry.read
        ? headerRecommended(found.entry.read.header.metadata)
        : undefined;
    },
    settled: () => index.settled(),
    stop: () => index.stop(),
    rememberHash: (path, sha256) => {
      index.rememberHash(path, sha256);
    },
    forget: (gone) => index.forget(gone),
  };
};
