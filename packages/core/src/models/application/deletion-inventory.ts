import { downloadedByStudio, holdsOwnWeights } from '@onart/contracts';

import {
  folderOf,
  isLaterSplitPart,
  isProjectorFile,
  pairProjector,
  splitSetOf,
} from '../../llm-runtime/index.ts';
import { fileKey } from '../domain/deletion.ts';

import type { JobNeeds } from '../../queue/index.ts';
import type { ModelFileStatus, ModelTargetStatus } from './model-catalog.ts';
import type { FileKey, InventoryFile, InventoryModel, Ownership } from '../domain/deletion.ts';
import type { Manifest, ModelFileRef } from '@onart/contracts';

// The pure builders of the deletion inventory: each turns what a catalog already knows about the
// files on disk, and what its queue is fetching, into the files and the installed models `planDeletion` reasons over. The server
// only gathers their inputs.

/** What the builders produce. */
export interface InventoryPart {
  readonly files: InventoryFile[];
  readonly models: InventoryModel[];
  /** The folders (under a root, `/` between segments) that queued or running downloads write into: an empty-folder prune leaves them. */
  readonly writing: string[];
}

/**
 * Whether a download of the «LLM» or «LoRA» catalog is the studio's (`downloadedByStudio`, the contract's rule, shared with the
 * SPA's menus); a file in a read-only root is `read-only`.
 */
const downloadedOwnership = (file: {
  readOnly: boolean;
  originRepo: string | undefined;
  /** The path under the type folder (`llm`, `loras`), `/` between segments. */
  place: string;
}): Ownership => {
  if (file.readOnly) {
    return 'read-only';
  }
  return downloadedByStudio(file) ? 'ours' : 'not-ours';
};

/** Adds `refs` to the file already under this key, or the file. */
const addFile = (files: Map<FileKey, InventoryFile>, file: InventoryFile): void => {
  const known = files.get(file.key);
  files.set(
    file.key,
    known === undefined ? file : { ...known, refs: [...(known.refs ?? []), ...(file.refs ?? [])] },
  );
};
/** The file behind a spec as it lies on disk, or `undefined` when it is missing: whole in a writable root is the studio's, a damaged copy or a read-only root's is not. */
function diskFileOf(model: string, spec: ModelFileStatus): InventoryFile | undefined {
  const { status } = spec;
  if (status.state === 'missing') {
    return undefined;
  }
  const path = `${spec.folder}/${spec.name}`;
  // a file the user placed himself (`local`) is never the studio's, whatever root it lies in
  const ownership: Ownership = status.readOnly
    ? 'read-only'
    : status.state === 'present' && spec.sha256 !== undefined && spec.variant?.origin !== 'local'
      ? 'ours'
      : 'not-ours';
  return {
    key: fileKey(status.root, path),
    kind: 'diffusion',
    root: status.root,
    path,
    name: spec.name,
    bytes: spec.bytes,
    sha256: spec.sha256,
    ownership,
    refs: [{ model, role: spec.role, variant: spec.variant?.id }],
  };
}

/** `{ local: true }` for a model that is a file the user placed himself: it is never deleted as a model. */
const localMark = (manifest: Manifest | undefined): { local?: true } =>
  manifest?.catalog?.source === 'local' ? { local: true } : {};

/** The folders of the specs that a queued file in `coming` will fill. */
const foldersComing = (
  specs: readonly ModelFileStatus[],
  coming: readonly ModelFileRef[],
): string[] =>
  specs
    .filter((spec) =>
      coming.some((ref) => ref.role === spec.role && ref.variant === spec.variant?.id),
    )
    .map((spec) => spec.folder);

/**
 * The «Дифузія» files over the catalog's judgement of every target: a whole file in a writable root is the studio's (the catalog
 * checked its sha256 against the pinned one), one in a read-only root is not, a damaged copy (a foreign hash) is not. A model is
 * installed when a file of its own weights is present, or when a file of it is `queued` (a download that is on its way relies on the
 * shared files already here, so they stay while it comes), and then it is `downloading`: nothing of it may be deleted.
 */
export function diffusionInventory(
  manifests: readonly Manifest[],
  statuses: readonly ModelTargetStatus[],
  queued: readonly ModelFileRef[] = [],
): InventoryPart {
  const files = new Map<FileKey, InventoryFile>();
  const models: InventoryModel[] = [];
  const writing = new Set<string>();
  for (const target of statuses) {
    const manifest = manifests.find((one) => one.id === target.id);
    const keys: FileKey[] = [];
    const coming = queued.filter((ref) => ref.target === target.id);
    const installed =
      coming.length > 0 ||
      target.files.some(
        (spec) =>
          spec.status.state === 'present' && holdsOwnWeights(manifest?.catalog?.roles, spec.role),
      );
    for (const folder of foldersComing(target.files, coming)) {
      writing.add(folder);
    }
    for (const spec of target.files) {
      const file = diskFileOf(target.id, spec);
      if (file === undefined) {
        continue;
      }
      keys.push(file.key);
      addFile(files, file);
    }
    models.push({
      id: target.id,
      label: manifest?.label ?? target.id,
      kind: 'diffusion',
      files: [...new Set(keys)],
      installed,
      ...(coming.length > 0 && {
        downloading: true,
        downloadingFiles: target.files
          .filter((spec) =>
            coming.some((ref) => ref.role === spec.role && ref.variant === spec.variant?.id),
          )
          .flatMap((spec) => diskFileOf(target.id, spec)?.key ?? []),
      }),
      ...localMark(manifest),
    });
  }
  return { files: [...files.values()], models, writing: [...writing] };
}

/** A `.gguf` on disk as the «LLM» inventory needs it. */
export interface LlmDisk {
  /** The installed id: the path under the root's `llm` folder, `/` between segments. */
  readonly id: string;
  readonly root: string;
  readonly readOnly: boolean;
  readonly bytes: number;
  /** A vision projector, as the catalog read it (the header, else the name). */
  readonly projector?: true | undefined;
  readonly sha256?: string | undefined;
  /** The `repo` and the `pairSha256` of the origin record that names this file's hash. */
  readonly origin?: { readonly repo: string; readonly pairSha256?: string | undefined } | undefined;
  /** The file name of the projector picked for this model (`llm.local.models`), when it picked one. */
  readonly picked?: string | undefined;
}

/**
 * The «LLM» files: each quant is a model needing its file and the projector the runtime pairs it with (the picked one, else the origin's
 * `pairSha256`, else the one beside it), so a projector goes with its last quant. A split quant is one model standing on its first
 * part and needing every part. A projector or a later part is a file, never a model of its own. A queued quant (`queued`: the installed ids of the files on the chain) is a model that relies on the projector
 * already beside it, so that projector stays while it comes; a queued id is `downloading`.
 */
export function llmInventory(
  disks: readonly LlmDisk[],
  queued: readonly string[] = [],
): InventoryPart {
  const files: InventoryFile[] = disks.map((disk) => ({
    key: fileKey(disk.root, `llm/${disk.id}`),
    kind: 'llm',
    root: disk.root,
    path: `llm/${disk.id}`,
    name: disk.id,
    bytes: disk.bytes,
    sha256: disk.sha256,
    projector: disk.projector,
    ownership: downloadedOwnership({
      readOnly: disk.readOnly,
      originRepo: disk.origin?.repo,
      place: disk.id,
    }),
  }));
  const keyOf = (disk: LlmDisk): FileKey => fileKey(disk.root, `llm/${disk.id}`);
  const projectors = disks.filter((disk) => disk.projector === true);
  const labelOf = (id: string): string => id.slice(id.lastIndexOf('/') + 1);
  const wanted = new Set(queued);
  const byId = new Map(disks.map((disk) => [disk.id, disk]));
  const models = disks
    .filter((disk) => disk.projector !== true && !isLaterSplitPart(disk.id))
    .map((disk): InventoryModel => {
      const paired = pairProjector(disk, projectors, disk.origin?.pairSha256, disk.picked);
      const parts = splitSetOf(disk.id, byId.keys())?.ids ?? [disk.id];
      return {
        id: disk.id,
        label: labelOf(disk.id),
        kind: 'llm',
        files: [
          ...parts.flatMap((id) => {
            const part = byId.get(id);
            return part === undefined ? [] : [keyOf(part)];
          }),
          ...(paired === undefined ? [] : [keyOf(paired)]),
        ],
        installed: true,
        ...(parts.some((id) => wanted.has(id)) && {
          downloading: true,
          downloadingFiles: parts.flatMap((id) => {
            const part = byId.get(id);
            return part === undefined || !wanted.has(id) ? [] : [keyOf(part)];
          }),
        }),
      };
    });
  const onDisk = new Set(disks.map((disk) => disk.id));
  const coming = queued
    .filter((id) => !onDisk.has(id) && !isProjectorFile(id) && !isLaterSplitPart(id))
    .map((id): InventoryModel => {
      const paired = pairProjector({ id }, projectors);
      return {
        id,
        label: labelOf(id),
        kind: 'llm',
        files: paired === undefined ? [] : [keyOf(paired)],
        installed: true,
        downloading: true,
      };
    });
  return {
    files,
    models: [...models, ...coming],
    writing: [...new Set(queued.map((id) => ['llm', folderOf(id)].filter(Boolean).join('/')))],
  };
}

/** A LoRA file in a `loras` folder of a model root. */
export interface LoraDisk {
  /** The catalog name, `\` between segments. */
  readonly name: string;
  readonly root: string;
  readonly readOnly: boolean;
  readonly bytes: number;
  readonly sha256?: string | undefined;
  readonly originRepo?: string | undefined;
}

/**
 * The «LoRA» files: each is a model of its own. Profiles hold none. A LoRA relies on no other file, so a queued one
 * (`queued`: the catalog names of the files on the chain) only makes its own name `downloading` and its folder one a prune leaves.
 */
export function loraInventory(
  disks: readonly LoraDisk[],
  queued: readonly string[] = [],
): InventoryPart {
  const files = disks.map((disk): InventoryFile => {
    const place = disk.name.replaceAll('\\', '/');
    return {
      key: fileKey(disk.root, `loras/${place}`),
      kind: 'lora',
      root: disk.root,
      path: `loras/${place}`,
      name: disk.name,
      bytes: disk.bytes,
      sha256: disk.sha256,
      ownership: downloadedOwnership({ ...disk, originRepo: disk.originRepo, place }),
    };
  });
  const wanted = new Set(queued.map((name) => name.toLowerCase()));
  const onDisk = new Set(files.map((file) => file.name.toLowerCase()));
  const models = files.map((file): InventoryModel => ({
    id: file.name,
    label: file.name,
    kind: 'lora',
    files: [file.key],
    installed: true,
    ...(wanted.has(file.name.toLowerCase()) && { downloading: true, downloadingFiles: [file.key] }),
  }));
  const coming = queued
    .filter((name) => !onDisk.has(name.toLowerCase()))
    .map((name): InventoryModel => ({
      id: name,
      label: name,
      kind: 'lora',
      files: [],
      installed: true,
      downloading: true,
    }));
  return {
    files,
    models: [...models, ...coming],
    writing: [
      ...new Set(
        queued.map((name) =>
          ['loras', ...name.replaceAll('\\', '/').split('/').slice(0, -1)].join('/'),
        ),
      ),
    ],
  };
}

/** A helper model's weight file in a folder of a model root. */
export interface HelperDisk {
  /** The ids of the rows that need this file (`upscaler:4x_foolhardy_Remacri.pth`): the models' ids. More than one for a file two rows share (SeedVR2's VAE). */
  readonly ids: readonly string[];
  /** The file's folder under the root: the kind's, or the role's of a model of several files. */
  readonly folder: string;
  /** The path under that folder, `/` between segments. */
  readonly file: string;
  readonly root: string;
  readonly readOnly: boolean;
  readonly bytes: number;
  readonly sha256?: string | undefined;
  /** The studio can prove it downloaded the file (an origin names it); a hand-placed file never is. */
  readonly owned: boolean;
}

/**
 * The helper models: each row is a model of its own, standing on the files its `ids` name it for (a model of one file has one; SeedVR2's
 * has its model and its VAE, and the VAE of the 3B is the 7B's too, so a delete of one keeps it while the other is installed).
 * `queued` are the row ids on the chain: a queued id is `downloading` (nothing of it may be deleted) and `folder` (under a root, `/`
 * between segments) is one a prune leaves.
 */
export function helperInventory(
  disks: readonly HelperDisk[],
  queued: readonly { readonly id: string; readonly folder: string }[] = [],
): InventoryPart {
  const files = disks.map((disk): InventoryFile => {
    const path = `${disk.folder}/${disk.file}`;
    return {
      key: fileKey(disk.root, path),
      kind: 'helper',
      root: disk.root,
      path,
      name: disk.file,
      bytes: disk.bytes,
      sha256: disk.sha256,
      ownership: disk.readOnly ? 'read-only' : disk.owned ? 'ours' : 'not-ours',
    };
  });
  const wanted = new Set(queued.map((one) => one.id));
  const keysOf = new Map<string, FileKey[]>();
  disks.forEach((disk, at) => {
    for (const id of disk.ids) {
      keysOf.set(id, [...(keysOf.get(id) ?? []), files[at]?.key ?? '']);
    }
  });
  /** A row is named by its own file (the id's path), never by the VAE it stands on beside it. */
  const labelOf = (id: string): string => id.slice(id.indexOf(':') + 1);
  const onDisk = new Set(keysOf.keys());
  const models = [...keysOf].map(([id, keys]): InventoryModel => ({
    id,
    label: labelOf(id),
    kind: 'helper',
    files: keys,
    installed: true,
    ...(wanted.has(id) && { downloading: true }),
  }));
  const coming = queued
    .filter((one) => !onDisk.has(one.id))
    .map((one): InventoryModel => ({
      id: one.id,
      label: one.id,
      kind: 'helper',
      files: [],
      installed: true,
      downloading: true,
    }));
  return {
    files,
    models: [...models, ...coming],
    writing: [...new Set(queued.map((one) => one.folder))],
  };
}

/** The files of `part` that a job needs: by sha256, by LoRA name, or all files of a post-processing model it runs. */
export function busyKeys(part: InventoryPart, needs: JobNeeds): Set<FileKey> {
  const names = new Set(
    [...needs.loraNames].map((name) => name.replaceAll('\\', '/').toLowerCase()),
  );
  const keys = part.files
    .filter(
      (file) =>
        (file.sha256 !== undefined && needs.shas.has(file.sha256)) ||
        (file.kind === 'lora' && names.has(file.name.replaceAll('\\', '/').toLowerCase())),
    )
    .map((file) => file.key);
  const ran = part.models.filter((model) => needs.postprocess.has(model.id));
  return new Set([...keys, ...ran.flatMap((model) => model.files)]);
}
