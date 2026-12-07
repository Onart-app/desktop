import {
  licenseClassField,
  needsKeyField,
  repoDownloadOf,
  repoName,
  timestampOf,
} from '../../hub/index.ts';
import { curatedOf, isTrustedAuthor, paramsLabel } from '../domain/catalog.ts';
import { engineRuns, estimateNeedMb, notAssistantOf } from '../../llm-runtime/index.ts';
import { classifyGguf } from '../domain/files.ts';
import { HUB_CONTEXT, headerCandidate, judgeQuants } from '../domain/quants.ts';
import { makeLlmInstalledView } from './installed-view.ts';
import { queuedStateOf } from './queued-state.ts';

import type { HubFileRef, LlmInstalledView } from './installed-view.ts';
import type { LlmInstalledSource, LlmRepoRaw } from './ports.ts';
import type { GgufEntry, GgufFiles } from '../domain/files.ts';
import type { JudgedFile } from '../domain/quants.ts';
import type { HubDownloads, KeySet } from '../../hub/index.ts';
import type { GpuProbe, MemoryProbe } from '../../system/index.ts';
import type {
  GgufFacts,
  GgufHeader,
  HubFileState,
  LlmHubFile,
  LlmHubList,
  LlmHubRepo,
} from '@onart/contracts';

// One repo as the list and the card show it: the same judgement for both.

/** What every repo is judged against. */
export interface RepoEnv {
  /** The GPU's total memory in MiB; null with no reading (every fit is then `unknown`). */
  gpuTotalMb: number | null;
  /** The PC's total RAM in MiB; null counts as no spill room. */
  ramTotalMb: number | null;
  view: LlmInstalledView;
  /** The installed files as one string, to tell whether they changed between two reads. */
  installedKey: string;
  /** Files in the download queue; without it nothing is `queued`. */
  downloads?: HubDownloads | undefined;
  /** The llama.cpp build the studio's llama-server is; null when it is not known (no engine, or not read). */
  engineBuild: number | null;
  /** Whether a source's token is stored: without it a gated repo's row and page carry `needsKey`. */
  keySet?: KeySet | undefined;
}

/** The ports {@link readEnv} reads the machine through. */
export interface RepoEnvSources {
  gpu: GpuProbe;
  memory: MemoryProbe;
  installed: LlmInstalledSource;
  downloads?: HubDownloads | undefined;
  /** The running llama-server's build (once per exe); absent: a name the architecture literal lacks is marked. */
  engineBuild?: (() => Promise<number | undefined>) | undefined;
  keySet?: KeySet | undefined;
}

/** Reads the machine now: the GPU and RAM the fit is judged against, and the models on this PC. */
export async function readEnv(sources: RepoEnvSources): Promise<RepoEnv> {
  const [gpu, memory, files, build] = await Promise.all([
    sources.gpu.read(),
    Promise.resolve(sources.memory.read()),
    sources.installed.list(),
    sources.engineBuild?.(),
  ]);
  const gpuMb = gpu?.totalMb ?? 0;
  return {
    gpuTotalMb: gpuMb > 0 ? gpuMb : null,
    ramTotalMb: memory?.totalMb ?? null,
    view: makeLlmInstalledView(files),
    installedKey: JSON.stringify(files),
    downloads: sources.downloads,
    engineBuild: build ?? null,
    keySet: sources.keySet,
  };
}

/** The facts of a header that was read completely. */
function factsOf(header: GgufHeader | undefined): GgufFacts | undefined {
  return header !== undefined && 'complete' in header && header.complete ? header.facts : undefined;
}

/** `{ [key]: value }`, or nothing when there is no value: an optional field that is absent rather than `undefined`. */
function maybe<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Partial<Record<K, V>>);
}

/** The fields every row has, with or without its detail. */
function baseRow(listed: LlmRepoRaw): Omit<LlmHubRepo, 'fit' | 'installed' | 'here'> {
  return {
    repo: listed.id,
    author: listed.author,
    name: repoName(listed.id),
    provider: 'huggingface',
    likes: listed.likes,
    downloads: listed.downloads,
    ...maybe('createdAt', timestampOf(listed.createdAt)),
    ...maybe('lastModified', timestampOf(listed.lastModified)),
    ...maybe('license', listed.license),
    ...licenseClassField(listed.license),
    ...maybe('curated', curatedOf(listed.id)),
    trusted: isTrustedAuthor(listed.author),
  };
}

/** What the model says about itself: its header when it is read, else what the list call expands. */
function selfFacts(
  gguf: LlmRepoRaw['gguf'],
  facts: GgufFacts | undefined,
): Pick<LlmHubRepo, 'architecture' | 'params' | 'contextMax'> {
  return {
    ...maybe('architecture', facts?.architecture ?? gguf?.architecture),
    ...maybe('params', paramsLabel(facts?.sizeLabel, gguf?.totalParams)),
    ...maybe('contextMax', facts?.contextLength ?? gguf?.contextLength),
  };
}

/** The row with the model's own facts and the license the detail names. */
function describedRow(
  listed: LlmRepoRaw,
  detail: LlmRepoRaw | undefined,
  facts: GgufFacts | undefined,
  env: Pick<RepoEnv, 'engineBuild' | 'keySet'>,
): Omit<LlmHubRepo, 'fit' | 'installed' | 'here'> {
  const self = selfFacts(detail?.gguf ?? listed.gguf, facts);
  const notAssistant = notAssistantOf({
    architecture: self.architecture,
    poolingType: facts?.poolingType,
  });
  return {
    ...baseRow(listed),
    ...needsKeyField({ id: listed.id, gated: listed.gated || detail?.gated === true }, env.keySet),
    ...maybe('license', detail?.license ?? listed.license),
    ...licenseClassField(detail?.license ?? listed.license),
    ...self,
    ...(engineRuns(self.architecture, env.engineBuild ?? undefined)
      ? {}
      : { needsNewerEngine: true as const }),
    ...maybe('notAssistant', notAssistant),
  };
}

/** Where one file stands on this PC: installed, in the download queue, or missing. */
function stateOf(repo: string, entry: HubFileRef, env: RepoEnv): HubFileState {
  const name = env.view.nameOf(repo, entry);
  if (name !== undefined) {
    return {
      state: 'present',
      name,
      ...(env.view.isByHand(name) ? { byHand: true as const } : {}),
    };
  }
  return queuedStateOf(env.downloads, repo, entry) ?? { state: 'missing' };
}

/** A judged file with its local state. */
function shown(repo: string, file: JudgedFile, env: RepoEnv): LlmHubFile {
  return { ...file, state: stateOf(repo, file, env) };
}

/** A projector on this PC with the quants that pair it, so a delete names what loses its sight; any other file as it is. */
function withUsers(file: LlmHubFile, env: RepoEnv): LlmHubFile {
  const users = file.state.state === 'present' ? env.view.quantsOf(file.state.name) : [];
  return users.length === 0 ? file : { ...file, usedBy: users };
}

/** A repo as the catalog shows it. */
export interface RepoView {
  readonly row: LlmHubRepo;
  /** The quants, largest first, with their state; empty before the detail is known. */
  readonly quants: readonly LlmHubFile[];
  /** The projectors, the studio's pick first. */
  readonly projectors: readonly LlmHubFile[];
  /** The repo's `.gguf` files told apart; absent before the detail is known. */
  readonly files?: GgufFiles;
  /** The quant whose header the filler reads; absent when the repo has no runnable quant. */
  readonly headerFile?: GgufEntry;
}

/** The judged part of a view: every file of a repo whose detail is known. */
function judgedView(
  listed: LlmRepoRaw,
  detail: LlmRepoRaw,
  facts: GgufFacts | undefined,
  env: RepoEnv,
): RepoView {
  const files = classifyGguf(detail.siblings);
  const judged = judgeQuants(files, {
    gpuTotalMb: env.gpuTotalMb,
    ramTotalMb: env.ramTotalMb,
    needMb: (modelBytes, projectorBytes) =>
      estimateNeedMb({
        modelBytes,
        projectorBytes,
        context: HUB_CONTEXT,
        ...(facts === undefined ? {} : { facts }),
      }),
  });
  const quants = judged.quants.map((file) => shown(listed.id, file, env));
  const recommended =
    judged.recommended === undefined ? undefined : shown(listed.id, judged.recommended, env);
  const smallest =
    judged.smallest === undefined ? undefined : shown(listed.id, judged.smallest, env);
  const projectors = judged.projectors.map((file) => withUsers(shown(listed.id, file, env), env));
  const here = quants.flatMap((file) => (file.state.state === 'present' ? [file.state.name] : []));
  return {
    row: {
      ...describedRow(listed, detail, facts, env),
      vision: files.projectors.length > 0,
      quantCount: files.models.length,
      ...maybe('recommended', recommended),
      ...maybe('smallest', smallest),
      ...maybe('download', repoDownloadOf([...quants, ...projectors])),
      fit: judged.fit,
      installed: env.view.hasRepo(listed.id) || here.length > 0,
      here,
    },
    quants,
    projectors,
    files,
    ...maybe('headerFile', headerCandidate(files.models)),
  };
}

/**
 * Shows a repo. Without `detail` it is a bare row from the list call: the header facts the list expands, a fit of
 * `unknown`. With the detail (sizes, hashes) every file is judged: with `header` the estimate uses the model's attention
 * shape, without it the estimate falls back to a share of the file size.
 */
export function viewRepo(input: {
  listed: LlmRepoRaw;
  detail?: LlmRepoRaw | undefined;
  header?: GgufHeader | undefined;
  env: RepoEnv;
}): RepoView {
  const { listed, detail, header, env } = input;
  if (detail === undefined) {
    return {
      row: {
        ...describedRow(listed, undefined, undefined, env),
        fit: 'unknown',
        installed: env.view.hasRepo(listed.id),
      },
      quants: [],
      projectors: [],
    };
  }
  const view = judgedView(listed, detail, factsOf(header), env);
  // a header of a version above the reader's: the file is whole, the engine has to be newer
  return header !== undefined && 'newerVersion' in header
    ? { ...view, row: { ...view.row, needsNewerEngine: true } }
    : view;
}

/** The reading the fits were judged with, as an answer carries it (`gpu` and `ramMb`, null with none): the list and a repo's page draw their fit card from it. */
export const readingOf = (
  env: Pick<RepoEnv, 'gpuTotalMb' | 'ramTotalMb'>,
): Pick<LlmHubList, 'gpu' | 'ramMb'> => ({
  gpu: env.gpuTotalMb === null ? null : { totalMb: env.gpuTotalMb },
  ramMb: env.ramTotalMb,
});
