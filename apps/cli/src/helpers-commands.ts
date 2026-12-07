import { setTimeout as sleep } from 'node:timers/promises';

import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  HELPER_KINDS,
  HELPER_SORTS,
  HelperCancelResultSchema,
  HelperDetailSchema,
  HelperDownloadResultSchema,
  HelperIdSchema,
  HelperKindSchema,
  HelperListInputSchema,
  HelperListSchema,
} from '@onart/contracts';

import { invalidInput, invalidSchema } from './failure.ts';
import { providerFilter, providerRefusal } from './provider-flag.ts';
import { askChange, askPoll, succeed } from './studio-call.ts';
import { withRetries } from './wait.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';

/** How many rows `onart helpers` shows when `--limit` is not given. */
const HELPERS_PAGE = 20;

/** What `onart helpers` was given. */
export interface HelpersFlags {
  /** One kind: `upscaler`, `restorer`, `cutout` or `preview-decoder`. */
  readonly kind?: string | undefined;
  /** An installed model's id: only the preview decoders that fit it (`filters.for`). */
  readonly for?: string | undefined;
  readonly narrow?: string | undefined;
  readonly sort?: string | undefined;
  readonly installed?: boolean | undefined;
  /** One provider: `huggingface`, `openmodeldb`, `github` or `local` (a catalog row's `provider`). */
  readonly provider?: string | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: number | undefined;
}

/** The `filters` of `helpers.list` the flags name: the kind and the installed model a decoder must fit. */
const filtersOf = (flags: HelpersFlags) => ({
  ...(flags.kind === undefined ? {} : { kind: [flags.kind] }),
  ...(flags.for === undefined ? {} : { for: [flags.for] }),
});

/**
 * `onart helpers [--kind k] [--for model] [--provider p] [--narrow text] [--sort order] [--installed] [--limit n] [--cursor n]`
 * (`helpers.list`): one page of
 * `{ fetch, items, total, next, hidden }` of the helper models, the kinds one after another, each row with its licence, its file's
 * state and the reason it cannot be installed or run; a preview decoder also says the installed models it fits (`fits`) or its family.
 * `--for model` keeps the decoders that fit that installed model.
 */
export async function helpersCommand(ctx: StudioContext, flags: HelpersFlags): Promise<CliOutcome> {
  if (flags.kind !== undefined && !HelperKindSchema.safeParse(flags.kind).success) {
    return invalidInput(`--kind is one of ${HELPER_KINDS.join(', ')}`, { kind: flags.kind });
  }
  const refused = providerRefusal(flags.provider);
  if (refused !== undefined) {
    return refused;
  }
  const input = HelperListInputSchema.safeParse({
    filters: { ...filtersOf(flags), ...providerFilter(flags.provider) },
    ...(flags.narrow === undefined ? {} : { narrow: flags.narrow }),
    ...(flags.sort === undefined ? {} : { sort: flags.sort }),
    ...(flags.installed === true ? { installed: true } : {}),
    ...(flags.cursor === undefined ? {} : { cursor: flags.cursor }),
    limit: flags.limit ?? HELPERS_PAGE,
  });
  if (!input.success) {
    return invalidSchema(
      `helpers flags (--kind ${HELPER_KINDS.join('|')}, --sort ${HELPER_SORTS.join('|')})`,
      input.error.issues,
    );
  }
  const page = await askPoll(ctx, 'helpers.list', HelperListSchema, (client, options) =>
    client.helpers.list(input.data, options),
  );
  const more = page.next === null ? '' : `; more: --cursor ${String(page.next)}`;
  return succeed(
    page,
    `${String(page.items.length)} of ${String(page.total)} helper model(s)${more}`,
  );
}

/** The failure of a wait that ran out of time. */
const timedOut = (settings: WaitSettings, id: string): CliFailure => ({
  exitCode: EXIT_CODES.waitTimedOut,
  error: {
    code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
    message: `Gave up waiting after ${String(Math.round(settings.timeoutMs / 1000))} s; the download goes on (onart helpers --installed)`,
    details: { id },
  },
});

/** Follows the row until its file is here, is no longer queued (it failed or was stopped), or the time is up. */
async function followRow(
  ctx: StudioContext,
  id: string,
  settings: WaitSettings,
): Promise<CliOutcome> {
  const deadline = Date.now() + settings.timeoutMs;
  for (;;) {
    const row = await withRetries(settings, () =>
      askPoll(ctx, 'helpers.detail', HelperDetailSchema, (client, options) =>
        client.helpers.detail({ id }, options),
      ),
    );
    if (row.state.state === 'present') {
      return succeed({ id, installed: true }, 'downloaded');
    }
    if (row.state.state === 'missing') {
      return {
        exitCode: EXIT_CODES.jobFailed,
        error: {
          code: ERROR_CODES.INTERNAL,
          message: `${row.name} did not arrive: the download ended`,
          details: { id },
        },
      };
    }
    if (Date.now() >= deadline) {
      return timedOut(settings, id);
    }
    await sleep(settings.pollMs, undefined, ctx.signal && { signal: ctx.signal });
  }
}

/**
 * `onart helpers download <id> [--wait]` (`helpers.download`): queues the row's file on the studio's download chain, after the studio
 * checked its size and hash. It never picks the model: the pick is a setting.
 */
export async function helpersDownloadCommand(
  ctx: StudioContext,
  id: string,
  settings: WaitSettings | undefined,
): Promise<CliOutcome> {
  if (!HelperIdSchema.safeParse(id).success) {
    return invalidInput(`"${id}" is not a helper model id (\`onart helpers\` lists them)`, { id });
  }
  const { row } = await askChange(
    ctx,
    'helpers.download',
    HelperDownloadResultSchema,
    (client, options) => client.helpers.download({ id }, options),
  );
  if (row.state.state === 'present') {
    return succeed({ id, installed: true }, 'the file is here');
  }
  return settings === undefined
    ? succeed({ id, queued: true }, 'queued; follow with: onart helpers --installed')
    : followRow(ctx, id, settings);
}

/** `onart helpers cancel [id]` (`helpers.cancel`): stops one helper download, or every one; a `.part` stays for the next try. */
export async function helpersCancelCommand(
  ctx: StudioContext,
  id: string | undefined,
): Promise<CliOutcome> {
  if (id !== undefined && !HelperIdSchema.safeParse(id).success) {
    return invalidInput(`"${id}" is not a helper model id`, { id });
  }
  const { cancelled } = await askChange(
    ctx,
    'helpers.cancel',
    HelperCancelResultSchema,
    (client, options) => client.helpers.cancel(id === undefined ? {} : { id }, options),
  );
  return succeed({ cancelled }, `${String(cancelled.length)} download(s) stopped`);
}
