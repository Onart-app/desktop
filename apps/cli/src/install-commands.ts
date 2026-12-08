import { setTimeout as sleep } from 'node:timers/promises';

import {
  ActiveDownloadsSchema,
  CLI_ERROR_CODES,
  DeletedSchema,
  EndedDownloadsSchema,
  ERROR_CODES,
  EXIT_CODES,
  HubDetailSchema,
  LlmDownloadResultSchema,
  LlmHubDetailSchema,
  LlmHubListInputSchema,
  LlmHubListSchema,
  LlmInstalledListSchema,
  LoraDownloadResultSchema,
  ModelCancelResultSchema,
  ModelDownloadResultSchema,
  ModelTargetFilesSchema,
  SettingsSetResultSchema,
} from '@onart/contracts';

import { confirmed } from './confirm.ts';
import {
  CliAbort,
  invalidInput,
  invalidSchema,
  isFailure,
  notFound,
  studioAnswered,
} from './failure.ts';
import { installHubRepo } from './hub-install.ts';
import { defaultModelOf, studioModels } from './models-command.ts';
import { providerFilter, providerRefusal } from './provider-flag.ts';
import { ask, askChange, askPoll, succeed } from './studio-call.ts';
import { withRetries } from './wait.ts';

import type { YesFlags } from './confirm.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';
import type { ActiveDownload, FailedDownload } from '@onart/contracts';

/** How long `--wait` follows a download before it gives up, when `--wait-timeout` is not given: a model is tens of gigabytes. */
export const DOWNLOAD_WAIT_SECONDS = 3600;

/** What a waiting install takes. */
export interface InstallFlags {
  /** Follow the files to the end. */
  readonly wait?: boolean | undefined;
}

/** Whether a download is one of the files an install queued. */
type Wanted = (file: ActiveDownload | FailedDownload) => boolean;

const modelFiles =
  (target: string): Wanted =>
  (file) =>
    file.catalog === 'models' && file.target === target;

const hubFiles =
  (catalog: 'loras' | 'llm', repo: string, paths: readonly string[]): Wanted =>
  (file) =>
    file.catalog === catalog && file.repo === repo && paths.includes(file.path);

/** The failure of a wait that ran out of time. */
const timedOut = (settings: WaitSettings): CliFailure => ({
  exitCode: EXIT_CODES.waitTimedOut,
  error: {
    code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
    message: `Gave up waiting after ${String(Math.round(settings.timeoutMs / 1000))} s; the download goes on (onart models --downloads)`,
  },
});

/**
 * Follows the files `wanted` names until none is queued or downloading, then reads whether one of them failed.
 * @returns the failure to print, or undefined when they all arrived.
 * @throws {CliAbort} when a poll fails.
 */
async function followDownloads(
  ctx: StudioContext,
  wanted: Wanted,
  settings: WaitSettings,
): Promise<CliFailure | undefined> {
  const deadline = Date.now() + settings.timeoutMs;
  for (;;) {
    const { downloads } = await withRetries(settings, () =>
      askPoll(ctx, 'models.downloads', ActiveDownloadsSchema, (client, options) =>
        client.models.downloads(undefined, options),
      ),
    );
    if (!downloads.some(wanted)) {
      break;
    }
    if (Date.now() >= deadline) {
      return timedOut(settings);
    }
    await sleep(settings.pollMs, undefined, ctx.signal && { signal: ctx.signal });
  }
  const ended = await askPoll(
    ctx,
    'models.endedDownloads',
    EndedDownloadsSchema,
    (client, options) => client.models.endedDownloads(undefined, options),
  );
  const failed = ended.failed.find(wanted);
  return failed === undefined
    ? undefined
    : {
        exitCode: EXIT_CODES.jobFailed,
        error: {
          code: ERROR_CODES.INTERNAL,
          message: `${failed.name} did not download: ${failed.error.message}`,
          details: { reason: failed.error.reason },
        },
      };
}

/** The answer of an install: what was queued, and with a wait, that it arrived. */
async function installed(
  ctx: StudioContext,
  queued: readonly string[],
  follow: { wanted: Wanted; settings: WaitSettings | undefined },
): Promise<CliOutcome> {
  if (follow.settings === undefined || queued.length === 0) {
    return succeed(
      { queued },
      queued.length === 0
        ? 'nothing to download: the files are here'
        : `${String(queued.length)} file(s) queued; follow with: onart models --downloads`,
    );
  }
  const failure = await followDownloads(ctx, follow.wanted, follow.settings);
  return failure ?? succeed({ queued, installed: true }, 'downloaded');
}

/** What `onart models install` takes. */
export interface ModelsInstallFlags extends InstallFlags {
  /** One variant of every role that has it, instead of the chosen files. */
  readonly variant?: string | undefined;
}

/** The input of `models.download` for `id`: the whole model, or the files of one `variant`. */
async function modelFilesInput(
  ctx: StudioContext,
  id: string,
  variant: string | undefined,
): Promise<
  | { targets: string[] }
  | { files: { target: string; role: string; variant: string }[] }
  | CliFailure
> {
  if (variant === undefined) {
    return { targets: [id] };
  }
  const targets = await ask(
    ctx,
    'models.files',
    ModelTargetFilesSchema.array(),
    (client, options) => client.models.files({ models: [id] }, options),
  );
  const files = targets.find((target) => target.id === id)?.files ?? [];
  const matching = files.filter((file) => file.variant?.id === variant);
  if (matching.length === 0) {
    const known = [...new Set(files.flatMap((file) => (file.variant ? [file.variant.id] : [])))];
    return notFound(`No variant "${variant}" of ${id}; known: ${known.join(', ') || 'none'}`, {
      model: id,
      variant,
    });
  }
  return { files: matching.map((file) => ({ target: id, role: file.role, variant })) };
}

/**
 * `onart models install <id> [--variant v] [--wait]` (`models.download`): queues the model's missing files; the id of a Hugging Face repo
 * the catalog lists (`hf-…`) installs its file with the family's parts (`models.install`).
 */
export async function modelsInstallCommand(
  ctx: StudioContext,
  id: string,
  flags: ModelsInstallFlags,
  settings: WaitSettings | undefined,
): Promise<CliOutcome> {
  const fetched = await installHubRepo(ctx, id);
  if (fetched !== undefined) {
    return installed(ctx, fetched, { wanted: modelFiles(id), settings });
  }
  const input = await modelFilesInput(ctx, id, flags.variant);
  if (isFailure(input)) {
    return input;
  }
  const result = await askChange(
    ctx,
    'models.download',
    ModelDownloadResultSchema,
    (client, options) => client.models.download(input, options),
  );
  return installed(
    ctx,
    result.queued.map((file) => file.name),
    { wanted: modelFiles(id), settings },
  );
}

/** `onart models stop <id>` (`models.cancelDownload`): stops the downloads of that model; a `.part` stays for the next try. */
export async function modelsStopCommand(ctx: StudioContext, id: string): Promise<CliOutcome> {
  const stopped = await askChange(
    ctx,
    'models.cancelDownload',
    ModelCancelResultSchema,
    (client, options) => client.models.cancelDownload({ target: id }, options),
  );
  return succeed(
    { stopped: stopped.cancelled.map((file) => file.name) },
    `${String(stopped.cancelled.length)} download(s) stopped`,
  );
}

/** `onart models remove <id> --yes` (`models.delete`): the files the studio downloaded for that model, held for 60 s. */
export async function modelsRemoveCommand(
  ctx: StudioContext,
  id: string,
  flags: YesFlags,
): Promise<CliOutcome> {
  return removeFiles(
    { ctx, flags, what: 'Removing a model', procedure: 'models.delete' },
    (client, options) => client.models.delete({ id }, options),
  );
}

/** A delete of downloaded files the user said yes to: the studio holds the files for 60 s, so `Deleted` says how to undo it. */
function removeFiles(
  act: { ctx: StudioContext; flags: YesFlags; what: string; procedure: string },
  call: Parameters<typeof askChange>[3],
): Promise<CliOutcome> {
  return confirmed(act.flags, act.what, async () => {
    const deleted = await askChange(act.ctx, act.procedure, DeletedSchema, call);
    return succeed(deleted, `${String(deleted.removed.length)} file(s) removed`);
  });
}

/** What `onart loras install` takes. */
export interface LorasInstallFlags extends InstallFlags {
  /** The model the LoRA is for (default: the studio's default model). */
  readonly model?: string | undefined;
}

/** The file of a repo an install takes: the one named, else the only candidate; a failure lists the choices otherwise. */
function chosenFile<T extends { path: string }>(
  files: readonly T[],
  file: string | undefined,
  what: string,
): T | CliFailure {
  const found = file === undefined ? files : files.filter((one) => one.path === file);
  const [only, ...more] = found;
  if (only !== undefined && more.length === 0) {
    return only;
  }
  return invalidInput(
    `${what}: name the file as the second argument; ${file === undefined ? 'choose from' : `"${file}" is not one of`}: ${files.map((one) => one.path).join(', ') || 'none'}`,
    { files: files.map((one) => one.path) },
  );
}

/** Where the user stores a source's key, as the app words it. */
export const KEYS_PLACE = 'the app’s Settings → App → Source keys';

/** What the user does about a Civitai model that wants a key, never asking the agent for one. */
const keyHint = (repo: string): string =>
  `${repo} needs a Civitai key, and only the user stores one: it goes in ${KEYS_PLACE}. Do not ask for the key or set it; tell the user, and install again once the key is stored.`;

/**
 * Runs a LoRA call; a Civitai repo refused `gated` (its download locked after Civitai refused it with no key stored) ends with what the user does, never asking the agent for a key.
 * Any other failure passes on as it is.
 * @throws {CliAbort} with the failure to print.
 */
async function withKeyHint<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const { failure } = error instanceof CliAbort ? error : { failure: undefined };
    const details = failure?.error.details;
    if (failure === undefined || details?.reason !== 'gated' || details.source !== 'civitai') {
      throw error;
    }
    throw new CliAbort(
      studioAnswered(failure.exitCode, {
        ...failure.error,
        message: keyHint(String(details.repo)),
      }),
    );
  }
}

/** `onart loras install <repo> [file] [--model m] [--wait]` (`loras.download`): one `.safetensors` file of a Hugging Face repo, or of a Civitai one (`civitai/<id>`, file `<version id>/<name>`). */
export async function lorasInstallCommand(
  ctx: StudioContext,
  input: { readonly repo: string; readonly file: string | undefined },
  flags: LorasInstallFlags,
  settings: WaitSettings | undefined,
): Promise<CliOutcome> {
  const model = flags.model ?? defaultModelOf(await studioModels(ctx))?.id;
  if (model === undefined) {
    return invalidInput('The studio has no default model: pass --model <id>');
  }
  const detail = await withKeyHint(() =>
    askPoll(ctx, 'loras.hubDetail', HubDetailSchema, (client, options) =>
      client.loras.hubDetail({ model, repo: input.repo }, options),
    ),
  );
  const candidates = detail.files.filter((file) => file.compatibility === 'compatible');
  const file = chosenFile(
    input.file === undefined ? candidates : detail.files,
    input.file,
    input.repo,
  );
  if (isFailure(file)) {
    return file;
  }
  const result = await withKeyHint(() =>
    askChange(ctx, 'loras.download', LoraDownloadResultSchema, (client, options) =>
      client.loras.download({ model, repo: input.repo, path: file.path }, options),
    ),
  );
  const outcome = await installed(ctx, result.file.state.state === 'present' ? [] : [file.path], {
    wanted: hubFiles('loras', input.repo, [file.path]),
    settings,
  });
  // a Civitai file is tried with no key stored: with `--wait` its refusal comes as the download's failure
  return isFailure(outcome) &&
    outcome.error.details?.reason === 'gated' &&
    input.repo.startsWith('civitai/')
    ? { ...outcome, error: { ...outcome.error, message: keyHint(input.repo) } }
    : outcome;
}

/** `onart loras remove <name> --yes` (`loras.delete`): a LoRA file the studio downloaded, held for 60 s. */
export async function lorasRemoveCommand(
  ctx: StudioContext,
  name: string,
  flags: YesFlags,
): Promise<CliOutcome> {
  return removeFiles(
    { ctx, flags, what: 'Removing a LoRA', procedure: 'loras.delete' },
    (client, options) => client.loras.delete({ name }, options),
  );
}

/** What `onart llm hub` takes. */
export interface LlmHubFlags {
  readonly search?: string | undefined;
  readonly installed?: boolean | undefined;
  /** `--provider`: the repos from this provider only. */
  readonly provider?: string | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: number | undefined;
}

/** How many repos `onart llm hub` shows when `--limit` is not given. */
const LLM_HUB_PAGE = 20;

/** `onart llm hub [--search text] [--installed] [--limit n] [--cursor n]` (`llm.hubList`): GGUF repos for the helper, with their fit. */
export async function llmHubCommand(ctx: StudioContext, flags: LlmHubFlags): Promise<CliOutcome> {
  const refused = providerRefusal(flags.provider);
  if (refused !== undefined) {
    return refused;
  }
  const input = LlmHubListInputSchema.safeParse({
    ...(flags.search !== undefined && { search: flags.search }),
    ...(flags.installed === true && { installed: true }),
    filters: providerFilter(flags.provider),
    ...(flags.cursor !== undefined && { cursor: flags.cursor }),
    limit: flags.limit ?? LLM_HUB_PAGE,
  });
  if (!input.success) {
    return invalidSchema('llm hub flags (--search takes 3-60 characters)', input.error.issues);
  }
  const page = await askPoll(ctx, 'llm.hubList', LlmHubListSchema, (client, options) =>
    client.llm.hubList(input.data, options),
  );
  return succeed(page, `${String(page.items.length)} of ${String(page.total)} repo(s)`);
}

/** `onart llm install <repo> [quant] [--wait]` (`llm.download`): a GGUF quant (and its vision file), the recommended one by default. */
export async function llmInstallCommand(
  ctx: StudioContext,
  input: { readonly repo: string; readonly quant: string | undefined },
  settings: WaitSettings | undefined,
): Promise<CliOutcome> {
  const detail = await askPoll(ctx, 'llm.hubDetail', LlmHubDetailSchema, (client, options) =>
    client.llm.hubDetail({ repo: input.repo }, options),
  );
  const quants = detail.quants.map((quant) => ({ ...quant, name: quant.label }));
  const named =
    input.quant === undefined
      ? []
      : quants.filter((one) => one.label === input.quant || one.path === input.quant);
  const picked =
    input.quant === undefined
      ? (quants.find((one) => one.recommended === true) ??
        (quants.length === 1 ? quants[0] : undefined))
      : named[0];
  if (picked === undefined) {
    return invalidInput(
      `${input.repo}: name the quant as the second argument; ${input.quant === undefined ? 'choose from' : `"${input.quant}" is not one of`}: ${quants.map((one) => one.label).join(', ') || 'none'}`,
      { quants: quants.map((one) => one.label) },
    );
  }
  const result = await askChange(ctx, 'llm.download', LlmDownloadResultSchema, (client, options) =>
    client.llm.download({ repo: input.repo, path: picked.path }, options),
  );
  const queued = result.files.filter((file) => file.state.state !== 'present');
  return installed(
    ctx,
    queued.map((file) => file.path),
    {
      wanted: hubFiles(
        'llm',
        input.repo,
        queued.map((file) => file.path),
      ),
      settings,
    },
  );
}

/** `onart llm remove <id> --yes` (`llm.delete`): an installed GGUF the studio downloaded, held for 60 s; the studio moves a choice that named it. */
export async function llmRemoveCommand(
  ctx: StudioContext,
  id: string,
  flags: YesFlags,
): Promise<CliOutcome> {
  return removeFiles(
    { ctx, flags, what: 'Removing a helper model', procedure: 'llm.delete' },
    (client, options) => client.llm.delete({ id }, options),
  );
}

/** `onart llm use <id>` (`settings.set`): makes an installed GGUF the helper's model; it loads at the helper's next call. */
export async function llmUseCommand(ctx: StudioContext, id: string): Promise<CliOutcome> {
  const { models } = await ask(ctx, 'llm.installed', LlmInstalledListSchema, (client, options) =>
    client.llm.installed(undefined, options),
  );
  if (!models.some((model) => model.id === id)) {
    return notFound(
      `No installed helper model "${id}"; installed: ${models.map((model) => model.id).join(', ') || 'none'}`,
      {
        model: id,
      },
    );
  }
  await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
    client.settings.set({ llm: { local: { active: id } } }, options),
  );
  return succeed({ active: id }, `the helper uses ${id}`);
}
