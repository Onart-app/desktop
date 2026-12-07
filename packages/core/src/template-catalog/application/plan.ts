/**
 * Plans the model files of one entry: for each role, the template's file pinned on Hugging Face, the loader
 * files of the extra templates and the quant siblings of those files as variants, and the folder that keeps a same-named file
 * of another repo from shadowing it.
 */
import {
  collisionFolder,
  FileRefusal,
  minComputeCapOf,
  parseTemplateUrl,
  pinFile,
  quantSiblings,
  variantName,
} from '../domain/files.ts';

import type { BoundFile } from '../domain/bind.ts';
import type { KnownFile, PinnedFile, RepoView } from '../domain/files.ts';
import type { PlannedRole, PlannedVariant } from '../domain/planned.ts';
import type { Review } from '../domain/review.ts';
import type { RepoLookup } from './ports.ts';

/** What a hand review says about the files of an entry: variant ids for files a quant suffix does not name, and siblings never offered. */
export interface PlanReview {
  readonly variants?: Review['variants'];
  readonly skipSiblings?: readonly string[];
}

/** What planning reads: the Hugging Face lookup, the files already placed by other entries and the review data. */
export interface PlanDeps {
  readonly lookup: RepoLookup;
  readonly known: readonly KnownFile[];
  readonly review: PlanReview;
  /** Hears a line about the review that no longer matches the sources (a sibling it skips that is gone); absent: unheard. */
  readonly note?: (line: string) => void;
}

/** The plan of one entry: the deps and the `skipSiblings` names that matched a sibling so far. */
interface PlanRun extends PlanDeps {
  readonly matched: Set<string>;
}

const OFFICIAL_OWNER = 'Comfy-Org/';

/** The owner of a Hugging Face repo (`owner/name`). */
const ownerOf = (repo: string): string => repo.split('/')[0] ?? repo;

interface Candidate {
  readonly file: PinnedFile;
  /** A file a template names (not a sibling found by name). */
  readonly fromTemplate: boolean;
  readonly isDefault: boolean;
}

/** Pins a template file, reading each repo once. */
async function pinTemplateFile(
  deps: PlanDeps,
  views: Map<string, RepoView>,
  file: BoundFile,
): Promise<{ pinned: PinnedFile; view: RepoView }> {
  const { repo, path } = parseTemplateUrl(file.url);
  let view = views.get(repo);
  if (view === undefined) {
    view = await deps.lookup(repo);
    views.set(repo, view);
  }
  const pinned = pinFile(view, path);
  if (pinned.name !== file.name) {
    throw new FileRefusal(
      'file-missing',
      `${file.url} ends in ${pinned.name}, the loader names ${file.name}`,
    );
  }
  return { pinned, view };
}

/** The candidates of one role: the primary file, the extra templates' files, and the quant siblings of all of them. */
async function candidatesOf(
  deps: PlanRun,
  role: string,
  primary: BoundFile,
  extras: readonly BoundFile[],
): Promise<Candidate[]> {
  const views = new Map<string, RepoView>();
  const out: Candidate[] = [];
  const first = await pinTemplateFile(deps, views, primary);
  out.push({ file: first.pinned, fromTemplate: true, isDefault: true });
  const templated = [first];
  for (const extra of extras.filter((one) => one.role === role && one.name !== primary.name)) {
    const pinned = await pinTemplateFile(deps, views, extra);
    templated.push(pinned);
    out.push({ file: pinned.pinned, fromTemplate: true, isDefault: false });
  }
  const skipped: readonly string[] = deps.review.skipSiblings ?? [];
  for (const { pinned, view } of templated) {
    for (const sibling of quantSiblings(view, pinned)) {
      if (skipped.includes(sibling.name)) {
        deps.matched.add(sibling.name);
        continue;
      }
      out.push({ file: sibling, fromTemplate: false, isDefault: false });
    }
  }
  return out;
}

/** Plans one role. */
async function planRole(
  deps: PlanRun,
  primary: BoundFile,
  extras: readonly BoundFile[],
): Promise<PlannedRole> {
  const candidates = await candidatesOf(deps, primary.role, primary, extras);
  const unique = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const key = `${candidate.file.name.toLowerCase()}:${candidate.file.sha256}`;
    const seen = unique.get(key);
    unique.set(
      key,
      seen === undefined
        ? candidate
        : { ...seen, isDefault: seen.isDefault || candidate.isDefault },
    );
  }
  const ordered = [...unique.values()].sort(
    (a, b) => b.file.bytes - a.file.bytes || (a.file.name < b.file.name ? -1 : 1),
  );
  const variants = ordered.map(({ file, fromTemplate }): PlannedVariant => {
    const named = deps.review.variants?.[file.name];
    const { id, label } = variantName(file.name, named);
    // No «untested» flag on a catalog variant: whether it runs is the memory estimate, not a hand check.
    // Official: a file the template names, one from the ComfyUI repack, or one from the owner of the repo the template's own file sits in.
    const official =
      fromTemplate ||
      file.repo.startsWith(OFFICIAL_OWNER) ||
      ownerOf(file.repo) === ownerOf(parseTemplateUrl(primary.url).repo);
    const minComputeCap = minComputeCapOf(file.name);
    return {
      id,
      label,
      url: file.url,
      bytes: file.bytes,
      sha256: file.sha256,
      origin: official ? 'official' : 'community',
      ...(minComputeCap === undefined ? {} : { minComputeCap }),
      ...(named?.cpu === true ? { cpu: true as const } : {}),
    };
  });
  const ids = new Set(variants.map((one) => one.id));
  if (ids.size !== variants.length) {
    throw new Error(
      `role ${primary.role}: two files get the same variant id; name them in review.json "variants"`,
    );
  }
  const standard = primary.directory;
  const sub = collisionFolder(
    standard,
    ordered.map((one) => one.file),
    deps.known,
  );
  const defaultCandidate = ordered.find((one) => one.isDefault);
  const defaultVariant =
    variants[defaultCandidate === undefined ? 0 : ordered.indexOf(defaultCandidate)];
  return {
    role: primary.role,
    folder: sub === undefined ? standard : `${standard}/${sub}`,
    default: defaultVariant?.id ?? '',
    variants,
  };
}

/**
 * Plans every role of an entry: `primary` are the bound files of the entry's template, `extras` the bound files of its extra
 * templates (their files for a role become variants of it).
 */
export async function planRoles(
  deps: PlanDeps,
  primary: readonly BoundFile[],
  extras: readonly BoundFile[],
): Promise<PlannedRole[]> {
  const roles: PlannedRole[] = [];
  const run: PlanRun = { ...deps, matched: new Set<string>() };
  for (const file of primary) {
    roles.push(await planRole(run, file, extras));
  }
  const stale = (deps.review.skipSiblings ?? []).filter((name) => !run.matched.has(name));
  if (stale.length > 0) {
    // A skip of a file that is gone skips nothing; the plan stands.
    deps.note?.(`review.skipSiblings names no sibling of any role: ${stale.join(', ')}`);
  }
  return roles;
}
