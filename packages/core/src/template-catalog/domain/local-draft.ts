import { LOCAL_MAKER, LOCAL_VARIANT_ID } from '@onart/contracts';

import type {
  LocalFolder,
  LocalRead,
  LocalVariant,
  ManifestCatalog,
  UrlVariant,
} from '@onart/contracts';

// What the rules of a file of his own are given of one file: the draft, and the words and the variant its model is made of. Pure.

/** The label of the one variant of a local role. */
const LOCAL_LABEL = 'Own';

/** The variant id of an installed checkpoint, the one variant of its role. */
const HUB_VARIANT_ID = 'hub';

/** A hash that stands in until the file's is known: the entry is only asked whether it runs. */
const PENDING_SHA = '0'.repeat(64);

/** What a scan knows of one file. */
export interface LocalDraft {
  readonly id: string;
  readonly folder: LocalFolder;
  /** The name the engine lists, relative to the folder, `\` between segments. */
  readonly file: string;
  readonly bytes: number;
  /** The content hash; `undefined` until it has been counted. */
  readonly sha256: string | undefined;
  readonly read: LocalRead;
  /**
   * Set on a checkpoint of a Hugging Face repo the studio installed: the file is fetched, not found, so it is a pinned URL variant (its
   * `sha256` the repo's, verified by the download), the model is `hub`-sourced and its `file` is the name below `folder`.
   */
  readonly pinned?: InstalledFile;
}

/** Where an installed checkpoint came from and where it lies. */
export interface InstalledFile {
  /** The repo's id. */
  readonly repo: string;
  /** The URL pinned at the commit the file was judged at. */
  readonly url: string;
  /** The role's folder: the loader folder, then `hf/<owner>/<repo>/<dirs>`, `/` between segments. */
  readonly folder: string;
}

/** The role's one variant: the file as the engine lists it, with the hash the frame key reads; an installed checkpoint's is a pinned URL. */
export const variantOf = (draft: LocalDraft): LocalVariant | UrlVariant =>
  draft.pinned === undefined
    ? {
        id: LOCAL_VARIANT_ID,
        label: LOCAL_LABEL,
        file: draft.file,
        bytes: draft.bytes,
        sha256: draft.sha256 ?? PENDING_SHA,
        origin: 'local',
      }
    : {
        id: HUB_VARIANT_ID,
        label: 'Hub',
        url: draft.pinned.url,
        bytes: draft.bytes,
        sha256: draft.sha256 ?? PENDING_SHA,
        origin: 'community',
      };

/** The name a model of his own shows: the file's own title, else its name without the extension. */
export function labelOf(draft: LocalDraft): string {
  const title = draft.read.spec?.title;
  const base = draft.file.slice(draft.file.lastIndexOf('\\') + 1);
  return title ?? (base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base);
}

/** What names a model's origin: its label and the `catalog` fields that say where it came from (a file of his own, or the repo of an installed checkpoint). */
export function originOf(draft: LocalDraft): {
  label: string;
  catalog: Pick<ManifestCatalog, 'source' | 'maker' | 'description' | 'card'>;
} {
  const { pinned } = draft;
  const text = draft.read.spec?.description;
  if (pinned === undefined) {
    return {
      label: labelOf(draft),
      catalog: {
        source: 'local',
        maker: LOCAL_MAKER,
        description: text ?? `File in folder ${draft.folder}: ${draft.file}`,
      },
    };
  }
  const [owner = LOCAL_MAKER, name = draft.id] = pinned.repo.split('/');
  return {
    label: name,
    catalog: {
      source: 'hub',
      maker: owner,
      description: text ?? `${pinned.repo}: ${draft.file.split('\\').at(-1) ?? draft.file}`,
      card: pinned.repo,
    },
  };
}
