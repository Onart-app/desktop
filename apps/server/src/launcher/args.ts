import { parseArgs } from 'node:util';

import { AppError } from '@onart/contracts';

import { parseServerArgs } from '../args.ts';

const USAGE =
  'usage: studio up [--open] | down [--force] | status | reap  [--data-dir <dir>] [--port <n>]';

/** A parsed launcher command line. */
export interface LauncherArgs {
  readonly command: 'up' | 'down' | 'status' | 'reap';
  /** `up --open`: open the browser at the studio (the «Onart» shortcut). */
  readonly open: boolean;
  /** `down --force`: stop the studio even while an anonymous session lives, which purges it. */
  readonly force: boolean;
  readonly dataDir?: string;
  readonly port?: number;
}

/** The command each boolean flag belongs to. */
const FLAG_COMMAND = { open: 'up', force: 'down' } as const;

const isCommand = (value: string | undefined): value is LauncherArgs['command'] =>
  value === 'up' || value === 'down' || value === 'status' || value === 'reap';

/** Refuses a boolean flag given to a command it does not belong to. */
const checkFlags = (
  values: Partial<Record<keyof typeof FLAG_COMMAND, boolean>>,
  command: LauncherArgs['command'],
): void => {
  for (const [flag, owner] of Object.entries(FLAG_COMMAND)) {
    if (values[flag as keyof typeof FLAG_COMMAND] === true && command !== owner) {
      throw new AppError('INVALID_INPUT', `--${flag} belongs to "${owner}"\n${USAGE}`);
    }
  }
};

/**
 * Parses `up [--open] | down [--force] | status [--data-dir <dir>] [--port <n>]`; the server's flags keep
 * the server's checks (the 9223–9232 refusal among them). Bad input is `INVALID_INPUT`.
 */
export const parseLauncherArgs = (argv: readonly string[]): LauncherArgs => {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppError('INVALID_INPUT', `${reason}\n${USAGE}`);
  }
  const [command, ...rest] = parsed.positionals;
  if (!isCommand(command) || rest.length > 0) {
    throw new AppError('INVALID_INPUT', `Expected one command: up, down, status or reap\n${USAGE}`);
  }
  checkFlags(parsed.values, command);
  const server: string[] = [];
  if (parsed.values['data-dir'] !== undefined) server.push('--data-dir', parsed.values['data-dir']);
  if (parsed.values.port !== undefined) server.push('--port', parsed.values.port);
  const overrides = parseServerArgs(server);
  if (overrides.port === 0) {
    throw new AppError('INVALID_INPUT', `--port 0 is for tests of the server, not the launcher`);
  }
  return {
    command,
    open: parsed.values.open === true,
    force: parsed.values.force === true,
    ...overrides,
  };
};

const parse = (argv: readonly string[]) =>
  parseArgs({
    args: [...argv],
    options: {
      open: { type: 'boolean' },
      force: { type: 'boolean' },
      'data-dir': { type: 'string' },
      port: { type: 'string' },
    },
    strict: true,
    allowPositionals: true,
  });
