import { join } from 'node:path';

import { HELPER_KINDS, holdsOwnWeights } from '@onart/contracts';
import { fileKey, HELPER_KIND_TABLE } from '@onart/core';
import { exists, makeHubForgetter } from '@onart/infra';

import { inventoryPart, rootsOf, slashed } from './deletion-inventory.ts';
import { helpersSettingsOf } from './settings-helpers.ts';

import type { InventoryContext } from './deletion-inventory.ts';
import type { HelperHubRoutes } from './helper-hub.ts';
import type { WiredLocalModels } from './local-models.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { SettingsStore } from './settings.ts';
import type { ModelAdapter } from '@onart/contracts';
import type { AdapterRegistry, HeldFile, LoraOriginStore, LoraTriggerStore } from '@onart/core';
import type { Logger } from 'pino';

// What grew from a file the studio downloaded goes with it, once its hold is purged: hash caches, origin and
// trigger rows, header facts, card pictures and a variant choice that named it.

/** What the cleanup is built from. */
export interface CleanupContext extends InventoryContext {
  dataDir: string;
  log: Logger;
  adapters: AdapterRegistry;
  settings: Pick<SettingsStore, 'config' | 'set'>;
  modelFiles: Pick<
    ModelFilesRoutes,
    'inventory' | 'presence' | 'roots' | 'forgetHashes' | 'origins'
  >;
  /** The checkpoints installed from Hugging Face: a deleted one ends its record. */
  localModels?: Pick<WiredLocalModels, 'isInstalled' | 'uninstall'> | undefined;
  loras: InventoryContext['loras'] & { origins: LoraOriginStore; triggers: LoraTriggerStore };
  helpers: InventoryContext['helpers'] & Pick<HelperHubRoutes, 'origins'>;
}

/** The files of `held` that are really gone: one put back by a download in the undo window is not. */
async function goneOf(context: CleanupContext, held: readonly HeldFile[]): Promise<HeldFile[]> {
  const gone: HeldFile[] = [];
  for (const file of held) {
    const root = rootsOf(context).find((one) => slashed(one.path) === slashed(file.root));
    if (root === undefined || !(await exists(join(root.path, ...file.path.split('/'))))) {
      gone.push(file);
    }
  }
  return gone;
}

/** Clears the variant choices that named a deleted file (the role falls back to the default). */
async function clearChoices(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const chosen = context.settings.config().models.variants;
  const clear: Record<string, Record<string, null>> = {};
  for (const ref of files.flatMap((file) => file.refs ?? [])) {
    if (ref.variant !== undefined && chosen[ref.model]?.[ref.role] === ref.variant) {
      clear[ref.model] = { ...clear[ref.model], [ref.role]: null };
    }
  }
  if (Object.keys(clear).length > 0) {
    await context.settings.set({ models: { variants: clear } });
  }
}

/** Clears the user's own values (`llm.local.models`) of a deleted «LLM» model, and a model's quant pick (`llm.local.quants`) that names it. */
async function clearOverrides(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const { models: known, quants: picks } = context.settings.config().llm.local;
  const gone = new Set(files.filter((file) => file.kind === 'llm').map((file) => file.name));
  const clear = Object.fromEntries(
    [...gone].filter((name) => name in known).map((name) => [name, null]),
  );
  const quants = Object.fromEntries(
    Object.entries(picks)
      .filter(([, id]) => gone.has(id))
      .map(([model]) => [model, null]),
  );
  const local = {
    ...(Object.keys(clear).length > 0 ? { models: clear } : {}),
    ...(Object.keys(quants).length > 0 ? { quants } : {}),
  };
  if (Object.keys(local).length > 0) {
    await context.settings.set({ llm: { local } });
  }
}

/** The origin of a deleted «LLM» or «LoRA» file, ended with its row; `undefined` for another kind or a file with none. */
function endOrigin(context: CleanupContext, file: HeldFile) {
  const sha256 = file.sha256 ?? '';
  const { loras, llm } = context;
  const origin = file.kind === 'lora' ? loras.origins.get(sha256) : llm.origins.byHash(sha256);
  if (file.kind === 'lora') {
    loras.origins.remove(sha256);
    loras.triggers.clear(file.name);
  } else {
    llm.origins.remove(sha256);
  }
  return (
    origin && {
      repo: origin.repo,
      revision: origin.revision,
      kind: file.kind === 'lora' ? ('lora' as const) : ('llm' as const),
    }
  );
}

/**
 * Ends the origin rows, trigger words, header facts and card pictures of deleted «LLM» and «LoRA» files; a file whose hash another
 * file still has keeps its rows, and a repo keeps its pictures while any of its files is left.
 */
async function forgetRows(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const left = await Promise.all([inventoryPart(context, 'lora'), inventoryPart(context, 'llm')]);
  const still = new Set(left.flatMap((part) => part.files.map((file) => file.sha256 ?? '')));
  const hashed = files.filter((file) => file.sha256 !== undefined && !still.has(file.sha256));
  const forgetter = makeHubForgetter(join(context.dataDir, 'cache', 'hub'));
  const repos = new Map<string, NonNullable<ReturnType<typeof endOrigin>>>();
  for (const file of hashed) {
    const ended = endOrigin(context, file);
    if (ended !== undefined) {
      repos.set(ended.repo, ended);
    }
  }
  await forgetter.dropHeaders(hashed.map((file) => file.sha256 ?? ''));
  const kept = {
    lora: new Set(context.loras.origins.all().map((origin) => origin.repo)),
    llm: new Set(context.llm.origins.all().map((origin) => origin.repo)),
  };
  for (const { repo, revision, kind } of repos.values()) {
    if (!kept[kind].has(repo)) {
      await forgetter.dropPictures(kind, repo, revision);
    }
  }
}

/**
 * Ends the origins of deleted helper files (a file whose hash another file still has keeps its row) and clears a pick that named one, so
 * the kind runs its default and a file downloaded again is not picked behind the user's back.
 */
async function forgetHelpers(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const left = new Set((await inventoryPart(context, 'helper')).files.map((file) => file.sha256));
  for (const file of files) {
    if (file.sha256 !== undefined && !left.has(file.sha256)) {
      context.helpers.origins.remove(file.sha256);
    }
  }
  const picks = helpersSettingsOf(context.settings.config());
  const clear: Record<string, string> = {};
  for (const file of files) {
    const folder = file.path.split('/')[0];
    for (const kind of HELPER_KINDS) {
      // kinds that read one folder each keep a pick of the same file name, so every one of them is checked
      const key = kind === 'preview-decoder' ? undefined : kind;
      if (
        key !== undefined &&
        folder === HELPER_KIND_TABLE[kind].folder &&
        picks[key]?.toLowerCase() === file.name.toLowerCase()
      ) {
        clear[key] = '';
      }
    }
  }
  if (Object.keys(clear).length > 0) {
    await context.settings.set({ helpers: clear });
  }
}

/** Ends the download record of every «Дифузія» file that is gone, so the record never lists a file the studio no longer holds. */
function forgetModelOrigins(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  for (const file of files) {
    context.modelFiles.origins.remove(file.path);
  }
  return Promise.resolve();
}

/**
 * The models the held files belong to, among those `chosen` takes, that hold none of their own weights any more. Presence is
 * read by name and size, nothing is hashed.
 */
async function weightlessOf(
  context: CleanupContext,
  files: readonly HeldFile[],
  chosen: (manifest: ModelAdapter['manifest']) => boolean,
): Promise<ModelAdapter['manifest'][]> {
  const ids = new Set(files.flatMap((file) => (file.refs ?? []).map((ref) => ref.model)));
  const weightless: ModelAdapter['manifest'][] = [];
  for (const { manifest } of context.adapters.list()) {
    if (!ids.has(manifest.id) || !chosen(manifest)) {
      continue;
    }
    const present = await context.modelFiles.presence(manifest);
    if (
      !present.some((file) => file.present && holdsOwnWeights(manifest.catalog?.roles, file.role))
    ) {
      weightless.push(manifest);
    }
  }
  return weightless;
}

/** The cards of «Дифузія» models that have no weights left lose their pictures. */
async function forgetCards(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const forgetter = makeHubForgetter(join(context.dataDir, 'cache', 'hub'));
  // a header is a cache: one a copy still needs is read again by the background reader
  await forgetter.dropHeaders(
    files.flatMap((file) => (file.sha256 === undefined ? [] : [file.sha256])),
  );
  for (const manifest of await weightlessOf(
    context,
    files,
    (one) => one.catalog?.card !== undefined,
  )) {
    const card = manifest.catalog?.card;
    if (card !== undefined) {
      await forgetter.dropPictures('diffusion', card);
    }
  }
}

/**
 * The record of a checkpoint installed from Hugging Face ends with its weights, so the model leaves the list; until the hold is purged the
 * record stays, and a delete taken back finds the model as it was.
 */
async function forgetInstalls(context: CleanupContext, files: readonly HeldFile[]): Promise<void> {
  const { localModels } = context;
  if (localModels === undefined) {
    return;
  }
  for (const manifest of await weightlessOf(context, files, (one) =>
    localModels.isInstalled(one.id),
  )) {
    await localModels.uninstall(manifest.id);
  }
}

/** The cleanup core runs when a hold is purged: every step on its own, a failing step is logged and the rest still run. */
export function makeCleanup(context: CleanupContext): (held: readonly HeldFile[]) => Promise<void> {
  return async (held) => {
    const gone = await goneOf(context, held);
    const keys = new Set(gone.map((file) => fileKey(file.root, file.path)));
    const cards = gone.filter((file) => file.kind === 'diffusion');
    const rows = gone.filter((file) => file.kind === 'lora' || file.kind === 'llm');
    const helpers = gone.filter((file) => file.kind === 'helper');
    const steps: [string, () => Promise<void>][] = [
      ['model hashes', () => context.modelFiles.forgetHashes(keys)],
      ['LoRA hashes', () => context.loras.catalog.forget(keys)],
      ['LLM hashes', () => context.llm.catalog.forget(keys)],
      ['rows and caches', () => forgetRows(context, rows)],
      ['helper origins', () => forgetHelpers(context, helpers)],
      ['model origins', () => forgetModelOrigins(context, cards)],
      ['variant choices', () => clearChoices(context, gone)],
      ['LLM settings', () => clearOverrides(context, gone)],
      ['cards', () => forgetCards(context, cards)],
      ['installed checkpoints', () => forgetInstalls(context, cards)],
    ];
    for (const [what, step] of steps) {
      await step().catch((error: unknown) => {
        context.log.warn({ err: error }, `cannot forget ${what} of deleted files`);
      });
    }
  };
}
