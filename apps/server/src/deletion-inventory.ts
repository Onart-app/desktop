import { join, parse } from 'node:path';

import {
  busyKeys,
  decoderKeysInUse,
  HELPER_KIND_TABLE,
  helperInventory,
  jobsNeed,
  llmInventory,
  loraInventory,
  primaryFolderOf,
} from '@onart/core';

import { previewMethodOf } from './settings-previews.ts';

import type { StudioConfig } from './config.ts';
import type { HelperHubRoutes } from './helper-hub.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { WiredLoras } from './loras.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { Stores } from './stores.ts';
import type {
  DeletionInventory,
  DeletionKind,
  InventoryPart,
  JobNeeds,
  ModelFileRow,
  ModelRoot,
} from '@onart/core';
import type {
  ActiveDownload,
  ModelFileRef,
  PreviewDecoderInfo,
  StorageFree,
} from '@onart/contracts';

// The deletion inventory: what the catalogs know about the files on disk, put in the shape core's
// `planDeletion` reasons over, with what queued jobs and the helper need.

/** The path with `/` and lower case: how core's `fileKey` and the catalogs' forget sets spell it. */
export const slashed = (path: string): string => path.replaceAll('\\', '/').toLowerCase();

/** What the inventory is built from. */
export interface InventoryContext {
  config: () => StudioConfig;
  stores: Pick<Stores, 'jobs'>;
  modelFiles: Pick<ModelFilesRoutes, 'inventory' | 'roots'>;
  loras: Pick<WiredLoras, 'catalog'>;
  llm: Pick<WiredLlm, 'catalog' | 'origins' | 'roots'>;
  /** The helper models: the files in the kinds' folders, the downloads queued and the origins that prove a file ours. */
  helpers: Pick<HelperHubRoutes, 'catalog' | 'queued'>;
  /** Every file queued or downloading on the studio's one chain, of the three queues (the `models.downloads` answer). */
  downloads: () => readonly ActiveDownload[];
  /** The preview decoder the image model `model` needs, as far as it is known (`previewDecoderOf`): which decoder files a generation of it may load. */
  decoderOfModel: (model: string) => PreviewDecoderInfo | undefined;
}

/** The model root the catalogs read (the llm and model-file catalogs both name it). */
export const rootsOf = (context: InventoryContext): readonly ModelRoot[] => [
  ...context.llm.roots(),
  ...context.modelFiles.roots(),
];

/** The root whose `<type>` folder holds the absolute `path`. */
const rootHolding = (
  roots: readonly ModelRoot[],
  path: string,
  type: string,
): ModelRoot | undefined =>
  roots.find((root) => slashed(path).startsWith(`${slashed(root.path)}/${type}/`));

/** The files of one catalog on the chain, as the inventory names them: the installed id of an «LLM» file, the catalog name of a «LoRA». */
const queuedNames = (context: InventoryContext, catalog: 'llm' | 'loras'): string[] =>
  context
    .downloads()
    .flatMap((download) =>
      download.catalog === catalog && 'repo' in download ? [download.name] : [],
    );

/** The «Дифузія» files on the chain, named as `models.download` names them. */
const queuedModelFiles = (context: InventoryContext): ModelFileRef[] =>
  context.downloads().flatMap((download) =>
    download.catalog === 'models'
      ? [
          {
            target: download.target,
            role: download.role,
            ...(download.variant === undefined ? {} : { variant: download.variant }),
          },
        ]
      : [],
  );

/** The «LoRA» files under a root's `loras` folder; one outside every root (a custom drop folder) is not listed. */
async function loraPart(context: InventoryContext): Promise<InventoryPart> {
  const roots = rootsOf(context);
  const entries = await context.loras.catalog.list();
  return loraInventory(
    entries.flatMap((entry) => {
      const root = rootHolding(roots, entry.path.win, 'loras');
      return root === undefined
        ? []
        : [
            {
              name: entry.name,
              root: root.path,
              readOnly: root.readOnly,
              bytes: entry.sizeBytes,
              sha256: entry.sha256 ?? undefined,
              originRepo: entry.origin?.repo,
            },
          ];
    }),
    queuedNames(context, 'loras'),
  );
}

/** The «LLM» files with the origin record that names each one's hash. */
async function llmPart(context: InventoryContext): Promise<InventoryPart> {
  const { llm } = context;
  const picks = context.config().llm.local.models;
  return llmInventory(
    (await llm.catalog.files()).map((file) => {
      const origin = file.sha256 === undefined ? undefined : llm.origins.byHash(file.sha256);
      return {
        id: file.id,
        root: file.root.path,
        readOnly: file.root.readOnly,
        bytes: file.bytes,
        projector: file.projector,
        sha256: file.sha256,
        origin: origin && { repo: origin.repo, pairSha256: origin.pairSha256 },
        picked: picks[file.id]?.projector,
      };
    }),
    queuedNames(context, 'llm'),
  );
}

/** The «Допоміжні моделі» files in the kinds' folders of the model roots, with what is queued. */
const helperPart = async (context: InventoryContext): Promise<InventoryPart> =>
  helperInventory(await context.helpers.catalog.disks(), context.helpers.queued());

/**
 * The files a queued or running job runs: the file each kind of post-processing model picks (the user's pick, else the default) when a
 * job of that kind is not done. The files are the kind's, never another kind's of the same name.
 */
async function helperBusy(
  context: InventoryContext,
  part: InventoryPart,
  needs: JobNeeds,
): Promise<string[]> {
  const kinds = (Object.keys(HELPER_KIND_TABLE) as (keyof typeof HELPER_KIND_TABLE)[]).filter(
    (kind) => needs.postprocess.has(HELPER_KIND_TABLE[kind].target),
  );
  const picks = await Promise.all(kinds.map((kind) => context.helpers.catalog.pickOf(kind)));
  const paths = new Set(
    picks.flatMap(({ row }) =>
      row === undefined
        ? []
        : [
            slashed(`${primaryFolderOf(row.runner)}/${row.file}`),
            ...(row.companions ?? []).map((one) => slashed(`${one.folder}/${one.file}`)),
          ],
    ),
  );
  return part.files.filter((file) => paths.has(slashed(file.path))).map((file) => file.key);
}

/**
 * The preview-decoder files a queued or running generation may load: when the studio previews sharp for the image model of a job (`previewMethodOf`: the switch is
 * on, and the user's pick, when there is one, serves the model's decoder), the decoder files that serve the model's decoder name; any, while that is not known.
 */
function decoderBusy(context: InventoryContext, part: InventoryPart, needs: JobNeeds): string[] {
  const view = context.config();
  const previewing = [...needs.models]
    .map((model) => context.decoderOfModel(model))
    .filter((decoder) => previewMethodOf(view, decoder) === 'taesd');
  return decoderKeysInUse(part, previewing);
}

/** The files and installed models of one kind. */
export const inventoryPart = (
  context: InventoryContext,
  kind: DeletionKind,
): Promise<InventoryPart> =>
  ({
    diffusion: () => context.modelFiles.inventory(queuedModelFiles(context)),
    llm: () => llmPart(context),
    lora: () => loraPart(context),
    helper: () => helperPart(context),
  })[kind]();

/** The files of the helper's active local model, which no delete may take. */
const activeKeys = (context: InventoryContext, part: InventoryPart): Set<string> => {
  const { source, local } = context.config().llm;
  const active =
    source === 'studio' ? part.models.find((model) => model.id === local.active) : undefined;
  return new Set(active?.files ?? []);
};

/** The kinds of model the disk section lists the files of, in the order the catalogs show them. */
const ROW_KINDS: readonly DeletionKind[] = ['diffusion', 'llm', 'lora', 'helper'];

/** One file of an inventory. */
type InventoryFile = DeletionInventory['files'][number];

/** The delete that takes `file`, by its catalog; none when no catalog delete names it (a later part of a split model). */
const freeOf = (
  part: InventoryPart,
  file: InventoryFile,
): { free: StorageFree; model?: string } | undefined => {
  switch (file.kind) {
    case 'diffusion': {
      const model = file.refs?.[0]?.model;
      return model === undefined
        ? undefined
        : { free: { via: 'model-file', model, root: file.root, path: file.path } };
    }
    case 'llm':
      if (file.projector === true) {
        return { free: { via: 'llm-file', id: file.name } };
      }
      return part.models.some((model) => model.id === file.name)
        ? { free: { via: 'llm', id: file.name }, model: file.name }
        : undefined;
    case 'lora':
      return { free: { via: 'lora', name: file.name }, model: file.name };
    case 'helper': {
      const id = part.models.find((model) => model.files.includes(file.key))?.id;
      return id === undefined ? undefined : { free: { via: 'helper', id }, model: id };
    }
  }
};

/** One file of an inventory as a row of the disk section. */
const rowOf = (part: InventoryPart, file: InventoryFile): ModelFileRow => {
  const taken = freeOf(part, file);
  return {
    key: file.key,
    label: parse(file.name.replaceAll('\\', '/')).name,
    path: join(file.root, ...file.path.split('/')),
    bytes: file.bytes,
    owner: file.ownership === 'ours' ? 'studio' : 'user',
    readOnly: file.ownership === 'read-only',
    usedBy: part.models
      .filter(
        (model) => model.installed && model.id !== taken?.model && model.files.includes(file.key),
      )
      .map((model) => model.label),
    free: taken?.free,
  };
};

/**
 * Every model file the catalogs know, of the four kinds, as the disk section's rows (the inventory's own judgement of whose each
 * file is and which delete takes it). It scans the catalogs: the count calls it, never a request.
 */
export async function storageFiles(context: InventoryContext): Promise<ModelFileRow[]> {
  const rows: ModelFileRow[] = [];
  for (const kind of ROW_KINDS) {
    const part = await inventoryPart(context, kind);
    rows.push(...part.files.map((file) => rowOf(part, file)));
  }
  return rows;
}

/** The inventory of one kind for `planDeletion`: its files and models, the files jobs need and the helper's. */
export async function buildInventory(
  context: InventoryContext,
  kind: DeletionKind,
): Promise<DeletionInventory> {
  const part = await inventoryPart(context, kind);
  const needs = jobsNeed(context.stores.jobs);
  const picked =
    kind === 'helper'
      ? [...(await helperBusy(context, part, needs)), ...decoderBusy(context, part, needs)]
      : [];
  return {
    files: part.files,
    models: part.models,
    writing: part.writing,
    busy: new Set([...busyKeys(part, needs), ...picked]),
    active: kind === 'llm' ? activeKeys(context, part) : new Set(),
  };
}
