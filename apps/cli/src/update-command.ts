import { UpdateStatusSchema } from '@onart/contracts';

import { invalidInput } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { UpdateAct, UpdateStatus } from '@onart/contracts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** What `onart update` is asked for; at most one of the three. */
export interface UpdateOptions {
  /** Ask the release repository now (`update.check`). */
  readonly check?: boolean | undefined;
  /** Install the newer version (`update.apply`): the studio stops, the installer runs, the new version starts. */
  readonly apply?: boolean | undefined;
  /** End the update before the studio is stopped (`update.cancel`). */
  readonly cancel?: boolean | undefined;
}

/** The act in a few words for the line: `idle`, `waiting for job, queue`, `downloading 40%`, `failed at verifying: hash-differs`. */
const actWords = (act: UpdateAct): string => {
  switch (act.state) {
    case 'waiting':
      return `waiting for ${act.holds.map((hold) => hold.kind).join(', ') || 'nothing'}`;
    case 'downloading':
      return `downloading ${act.total > 0 ? String(Math.floor((act.received * 100) / act.total)) : '0'}%`;
    case 'failed':
      return `failed${act.stage === null ? '' : ` at ${act.stage}`}: ${act.reason}`;
    case 'stopping':
      return act.installer === undefined
        ? 'stopping for the other copy'
        : `stopping, ${act.installer} takes over`;
    case 'updated':
      return `updated from ${act.from} to ${act.to}`;
    default:
      return act.state;
  }
};

/** One line for the status: the running version, the newer one, the act. */
const lineOf = (status: UpdateStatus): string =>
  `running ${status.running}; ${status.available === null ? 'no newer version' : `${status.available.version} is available`}; update ${actWords(status.act)}`;

/**
 * `onart update [--check | --apply | --cancel]`: `update.status` (the version running, the newer one with its notes, why the last check
 * could not tell, and where the update stands); `--check` asks the release repository now; `--apply` installs the newer version (the
 * studio waits for its work to end, fetches the installer, checks its hash, copies the database and the config, then the app window stops
 * the studio, runs the installer and the new version starts: the call answers at once, the status follows); `--cancel` ends it before the
 * stop. `--apply` and `--cancel` are the user's PC only.
 */
export async function updateCommand(
  ctx: StudioContext,
  options: UpdateOptions = {},
): Promise<CliOutcome> {
  const chosen = [options.check, options.apply, options.cancel].filter((one) => one === true);
  if (chosen.length > 1) {
    return invalidInput('--check, --apply and --cancel are three acts: name one', {
      check: options.check,
      apply: options.apply,
      cancel: options.cancel,
    });
  }
  const status =
    options.apply === true
      ? await askChange(ctx, 'update.apply', UpdateStatusSchema, (client, request) =>
          client.update.apply(undefined, request),
        )
      : options.cancel === true
        ? await askChange(ctx, 'update.cancel', UpdateStatusSchema, (client, request) =>
            client.update.cancel(undefined, request),
          )
        : options.check === true
          ? await ask(ctx, 'update.check', UpdateStatusSchema, (client, request) =>
              client.update.check(undefined, request),
            )
          : await ask(ctx, 'update.status', UpdateStatusSchema, (client, request) =>
              client.update.status(undefined, request),
            );
  return succeed(status, lineOf(status));
}
