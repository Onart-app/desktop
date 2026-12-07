import { HfRepoIdSchema } from '@onart/contracts';

import { installPlan as llmInstallPlan } from '../../llm-hub/index.ts';
import { firstPartOf, splitPartOf, unsplitStem } from '../../llm-runtime/index.ts';
import { installPlan as loraInstallPlan } from '../../lora-hub/index.ts';

/** A `.gguf` file of the download root as the leftovers of split downloads see it. */
export interface GgufFile {
  /** The folder below the root, `/` between the segments (`llm/hf/<owner>/<repo>/…`). */
  readonly folder: string;
  readonly name: string;
  readonly bytes: number;
  /** The repo an origin names for it: the studio's own download, proven by the file's sha256; absent for a file of his own and for one not hashed yet. */
  readonly repo?: string | undefined;
}

/** Where a hub file is saved: its folder below the model root, its file name and the catalog name an event gives it. */
interface HubFilePlace {
  readonly folder: string;
  readonly name: string;
  readonly catalogName: string;
}

/** A catalog's download rule: where it saves a file of a repo (its module's `installPlan`), and a file name it accepts. */
interface HubRule {
  readonly place: (repo: string, path: string) => HubFilePlace;
  /** A file name the rule accepts, to ask it where a catalog's files lie. */
  readonly probe: string;
}

/** The two Hugging Face catalogs: LoRA files and GGUF files, each placed by its own module. */
const HUB_RULES = {
  loras: { place: (repo, path) => loraInstallPlan(repo, path), probe: 'file.safetensors' },
  llm: {
    place: (repo, path) => {
      const { folder, name, id } = llmInstallPlan(repo, path);
      return { folder, name, catalogName: id };
    },
    probe: 'file.gguf',
  },
} as const satisfies Record<string, HubRule>;

/** A catalog that downloads from Hugging Face. */
type HubCatalog = keyof typeof HUB_RULES;

/** The catalogs whose files lie under `<folder>/hf/<owner>/<repo>`, in the order the listing shows them. */
export const HUB_CATALOGS: readonly HubCatalog[] = ['loras', 'llm'];

/**
 * The folder below a model root that holds every `.part` of a catalog's downloads (`<owner>/<repo>/…` lies below it): what
 * the catalog's own plan puts before `<owner>/<repo>`, so the prefix has one owner.
 */
export const hubPartsFolder = (catalog: HubCatalog): string => {
  const { place, probe } = HUB_RULES[catalog];
  return place('owner/repo', probe).folder.slice(0, -'/owner/repo'.length);
};

/**
 * Where the file `path` of `repo` is saved by the catalog's download, by the same rule as the download (the catalog's
 * `installPlan`); `undefined` for a path the download would refuse.
 */
export const hubFilePlace = (
  catalog: HubCatalog,
  repo: string,
  path: string,
): HubFilePlace | undefined => {
  try {
    return HUB_RULES[catalog].place(repo, path);
  } catch {
    return undefined; // a path the download would refuse is not one of its files
  }
};

/** The repo and path of the hub file a `.part` lies for, and where it is saved. */
interface HubPart extends HubFilePlace {
  readonly repo: string;
  readonly path: string;
}

/**
 * The file a `.part` was for, from where it lies: `relative` is its path below {@link hubPartsFolder} without the `.part`
 * (`<owner>/<repo>/<dirs>/<name>`). `undefined` unless the path is exactly where the catalog's download would save a file, so a
 * `.part` somebody else put there is not taken for one of ours.
 */
export const hubPartOf = (catalog: HubCatalog, relative: string): HubPart | undefined => {
  const segments = relative.split('/');
  const [owner, repoName, ...rest] = segments;
  if (owner === undefined || repoName === undefined || rest.length === 0) {
    return undefined;
  }
  const repo = `${owner}/${repoName}`;
  const path = rest.join('/');
  const place = HfRepoIdSchema.safeParse(repo).success
    ? hubFilePlace(catalog, repo, path)
    : undefined;
  const lies = `${hubPartsFolder(catalog)}/${segments.slice(0, -1).join('/')}`;
  return place?.folder === lies ? { ...place, repo, path } : undefined;
};

/** The finished parts of a split download that never became a model: the files the studio's own download wrote, and the set they belong to. */
export interface SplitLeftover {
  /** The repo an origin names. */
  readonly repo: string;
  /** The path of the set's first part in the repo, the file `llm.download` is given. */
  readonly path: string;
  /** The set's file name without its part number. */
  readonly name: string;
  /** How many parts the set has. */
  readonly of: number;
  /** The parts of the set that the studio's download wrote and that lie where it would save them, in order. */
  readonly parts: readonly GgufFile[];
}

/** The place in a repo a finished file lies for, when an origin names its repo and the file lies exactly where that repo's download saves it; `undefined` for any other file. */
const downloadedPartOf = (file: GgufFile): HubPart | undefined => {
  const below = `${hubPartsFolder('llm')}/`;
  const full = `${file.folder}/${file.name}`;
  const part =
    file.repo === undefined || !full.startsWith(below)
      ? undefined
      : hubPartOf('llm', full.slice(below.length));
  return part?.repo.toLowerCase() === file.repo?.toLowerCase() ? part : undefined;
};

/** Whether `files` hold every part `1..count` of one set. */
const isWhole = (files: readonly GgufFile[], count: number): boolean => {
  const present = new Set(files.map((file) => splitPartOf(file.name)?.index));
  return Array.from({ length: count }, (_, at) => at + 1).every((index) => present.has(index));
};

/**
 * The split sets `files` hold that are not whole: some part is there, another is not, so no model is made of them. A set is judged by every file of its
 * folder, whoever put it there (a part he placed completes it, and then nothing is listed); only the parts the studio's own download wrote are listed
 * (an origin names their repo and each lies exactly where that repo's download saves it), and a set none of them belongs to is not one. Whether a download of the
 * set runs is the caller's to judge.
 */
export function splitLeftoversOf(files: readonly GgufFile[]): SplitLeftover[] {
  const sets = new Map<string, GgufFile[]>();
  for (const file of files) {
    const part = splitPartOf(file.name);
    if (part !== undefined) {
      const key = `${file.folder.toLowerCase()}\u0000${part.base}\u0000${String(part.count)}`;
      sets.set(key, [...(sets.get(key) ?? []), file]);
    }
  }
  return [...sets.values()].flatMap((group): SplitLeftover[] => {
    const count = splitPartOf(group[0]?.name ?? '')?.count ?? 0;
    const own = group
      .flatMap((file) => {
        const part = downloadedPartOf(file);
        return part === undefined ? [] : [{ file, part }];
      })
      .toSorted(
        (a, b) => (splitPartOf(a.file.name)?.index ?? 0) - (splitPartOf(b.file.name)?.index ?? 0),
      );
    const [first] = own;
    const path = first === undefined ? undefined : firstPartOf(first.part.path);
    if (first === undefined || path === undefined || isWhole(group, count)) {
      return [];
    }
    // the repo as the origin names it; the folder's letters may differ in case on Windows
    const repo = first.file.repo ?? first.part.repo;
    return [
      {
        repo,
        path,
        name: unsplitStem(first.file.name),
        of: count,
        parts: own
          .filter((one) => one.part.repo.toLowerCase() === repo.toLowerCase())
          .map((one) => one.file),
      },
    ];
  });
}
