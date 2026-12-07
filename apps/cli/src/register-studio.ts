import { DegridModeSchema, PROMPT_TEXT_KEYS } from '@onart/contracts';
import { InvalidArgumentError, Option } from 'commander';

import {
  environmentCommand,
  hardwareCommand,
  httpsCheckCommand,
  launcherCommand,
  postProcessCommand,
  PP_PROCEDURES,
  statusCommand,
  whereCommand,
} from './commands.ts';
import { invalidInput } from './failure.ts';
import { document } from './help-notes.ts';
import {
  authorOption,
  collect,
  finiteNumber,
  runOnStudio,
  waitOptions,
  wholeNumber,
} from './host.ts';
import { runLauncher } from './launcher-process.ts';
import { registerUpdate } from './register-update.ts';
import { loadCommand, memoryCommand, unloadCommand } from './memory-commands.ts';
import { llmCommand, llmRestartCommand } from './manage-commands.ts';
import { PROFILE_ACTIONS, profilesArgs, profilesCommand } from './prompt-profiles.ts';
import { promptsCommand } from './prompts-commands.ts';
import { parseIfNotLoaded } from './run-input.ts';
import { resolveLauncherTarget, resolveStatusTarget } from './studio-target.ts';
import { readText } from './text-input.ts';
import { waitSettings } from './wait.ts';

import type { CommandHost } from './host.ts';
import type { MemoryFlags } from './memory-commands.ts';
import type { CliOutcome } from './studio-call.ts';
import type { TargetOptions } from './studio-target.ts';
import type { Command } from 'commander';
import type { DegridMode, IfNotLoaded } from '@onart/contracts';

/** What `onart pp` was given besides its arguments. */
interface PostProcessOptions {
  author?: string;
  force?: boolean;
  wait?: boolean;
  waitTimeout?: number;
  ifNotLoaded?: IfNotLoaded;
  scale?: number;
  longSide?: number;
  helper?: string;
  degrid?: DegridMode;
}

/** A commander option parser: the degrid choice of an upscale. */
const degridMode = (value: string): DegridMode => {
  const mode = DegridModeSchema.safeParse(value);
  if (!mode.success) {
    throw new InvalidArgumentError('expected on, off or auto');
  }
  return mode.data;
};

const PORT_MAX = 65_535;

/** A commander option parser: a TCP port, 1 to 65535 (the launcher refuses the reserved ones). */
const portNumber = (value: string): number => {
  const port = wholeNumber(1)(value);
  if (port > PORT_MAX) {
    throw new InvalidArgumentError(`expected a port from 1 to ${String(PORT_MAX)}`);
  }
  return port;
};

/**
 * `--port` and `--data-dir`: name the studio a command acts on, besides `ONART_URL`. Without
 * them the target is `ONART_URL`, else the default studio.
 */
export const targetOptions = (command: Command): Command =>
  command
    .option('--port <n>', 'act on the studio on this port', portNumber)
    .option('--data-dir <dir>', 'act on the studio of this data dir');

/** Registers `status`, `hardware`, `environment`, `up`, `down`, `pp`, `llm` and `where`: the studio itself, its PC, post-processing and the helper's LLM. */
export function registerStudio(host: CommandHost): void {
  const { program, io, done } = host;

  targetOptions(
    program.command('status').description('the studio at a glance; exit 4 when it is not running'),
  ).action(async (options: TargetOptions) => {
    const target = resolveStatusTarget(io, options);
    if ('error' in target) {
      done(target);
      return;
    }
    await runOnStudio(host, statusCommand, target);
  });

  targetOptions(
    program
      .command('up')
      .description('start the studio unless it runs')
      .option('--open', 'open it in the default browser'),
  ).action(async (options: TargetOptions & { open?: boolean }) => {
    done(await launch(host, 'up', options));
  });

  // `--force` is parsed to be refused with its reason, never offered: a quit over open work is the user's, from the app.
  targetOptions(
    program
      .command('down')
      .description('stop the studio')
      .addOption(new Option('--force').hideHelp()),
  ).action(async (options: TargetOptions & { force?: boolean }) => {
    done(await launch(host, 'down', options));
  });

  program
    .command('hardware')
    .description('what this PC runs locally: tier, graphics card, fit of each model')
    .option('--refresh', 'read the PC again (a second or two)')
    .action(async (options: { refresh?: boolean }) => {
      await runOnStudio(host, (ctx) => hardwareCommand(ctx, options));
    });

  program
    .command('environment')
    .description("where the engine's install stands; --update brings it to what the app pins")
    .option('--update [engine]', 'bring an engine to the pin: comfy (default) or llama')
    .action(async (options: { update?: boolean | string }) => {
      await runOnStudio(host, (ctx) => environmentCommand(ctx, options));
    });

  registerUpdate(host);

  document(
    program
      .command('https-check')
      .description(
        'https for other devices: the check page, the root fingerprint, the phones’ runs',
      )
      .action(async () => {
        await runOnStudio(host, httpsCheckCommand);
      }),
    {
      example: 'onart https-check',
      notes: [
        'Open one of `urls` on the phone (twice: once clicking through the warning, once with the root installed) and compare the fingerprint with `root.fingerprint`.',
        '`checks` lists the runs devices posted, newest first: secure context, clipboard, service worker, install prompt, `Secure` cookie, whether the browser warned.',
      ],
    },
  );

  registerPostProcess(host);
  registerMemory(host);
  registerLlm(host);
  registerPrompts(host);

  program
    .command('where')
    .description('a path in both forms, { win, wsl }; relative paths resolve against the cwd')
    .argument('<path>', 'a WSL, Windows or relative path')
    .action((path: string) => {
      done(whereCommand(path, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }));
    });
}

/** Registers `pp`: post-process a frame into a child frame. */
function registerPostProcess(host: CommandHost): void {
  const { program, io } = host;
  const pp = waitOptions(
    authorOption(
      program
        .command('pp')
        .description('post-process a frame into a child frame (a version of its card)')
        .argument('<procedure>', `one of: ${Object.keys(PP_PROCEDURES).join(', ')}`)
        .argument('<frame>', 'a frame id, frm_...'),
    )
      .option('--force', 'skip the cache: make a new child frame')
      .option('--scale <n>', 'upscale: the factor of both sides', finiteNumber)
      .option('--long-side <px>', 'upscale: the long side in px', wholeNumber(1))
      .option('--helper <id>', 'upscale, cutout, restore: a catalog row, this call only')
      .option('--degrid <mode>', 'upscale: on, off or auto, this call only', degridMode)
      .option(
        '--if-not-loaded <policy>',
        'model not in memory: refuse (exit 7) or wait',
        parseIfNotLoaded,
      ),
    'follow the job, print the child frame',
  ).action(async (procedure: string, frame: string, options: PostProcessOptions) => {
    const wait = options.wait === true ? waitSettings(options.waitTimeout, io) : undefined;
    await runOnStudio(host, (ctx) =>
      postProcessCommand(ctx, { procedure, frame, ...options }, wait),
    );
  });
  document(pp, {
    example: 'onart pp 2048 frm_0123456789 --wait',
    notes: [
      '2048: degrid, the picked upscaler (Remacri by default), Lanczos to a 2048 long side. upscale: the same to --scale or --long-side. cutout: transparent background. restore: the picked cleaner, same size. whiten: near-white ground to pure white (no model, no GPU).',
      '--helper takes a row of `onart helpers` for this call; the user’s pick stays theirs.',
      'The result is a version of the frame’s card; it is the main unless the main is the user’s own picture.',
    ],
  });
}

/**
 * Registers `memory`, `load` and `unload`: what is in memory, and the agent's explicit load and unload. `load`
 * takes one target, a model (with `--role`), `--llm`, `--pp <procedure>` or `--chosen`.
 */
function registerMemory(host: CommandHost): void {
  const { program } = host;
  document(
    program
      .command('memory')
      .description('what is in memory: every chosen part, its place and state')
      .option('--model <id>', 'only the parts of this model')
      .option('--installed', 'the parts of every installed model (chooses nothing)')
      .action(async (options: { model?: string; installed?: boolean }) => {
        await runOnStudio(host, (ctx) => memoryCommand(ctx, options));
      }),
    {
      notes: [
        'Also GPU and RAM: who holds them (others, llm, ours); why there is no engine (engine.absent).',
      ],
    },
  );

  for (const move of MEMORY_MOVES) {
    const command = program
      .command(move.name)
      .description(move.description)
      .argument('[model]', move.model);
    for (const [flags, help] of move.options) {
      command.option(flags, help);
    }
    document(waitOptions(command, move.follow).action(memoryAction(host, move.run)), move.docs);
  }
}

/** What differs between `onart load` and `onart unload`: the words, the options, what each runs. */
const MEMORY_MOVES = [
  {
    name: 'load',
    description: 'load a model into memory',
    model: 'a model id from `onart models`',
    options: [
      ['--role <role>', 'one part of the model, by role (onart memory)'],
      ['--llm', "the helper's LLM"],
      ['--pp <procedure>', 'the parts of a procedure: 2048, upscale, cutout or restore'],
      ['--chosen', 'every chosen part not in memory'],
      ['--to <place>', 'auto, vram or ram, once; stores nothing'],
    ],
    follow: 'follow the parts until each is loaded',
    run: loadCommand,
    docs: {
      example: 'onart load qwen-image-2.1 --wait',
      notes: [
        'Without --to each part goes where it is meant to (its where in onart memory). While a job runs it answers started at once and loads after the job.',
        'A fixed place that does not hold the part is refused, never split.',
      ],
    },
  },
  {
    name: 'unload',
    description: 'unload a model out of memory',
    model: 'a model id',
    options: [
      ['--llm', "the helper's LLM"],
      ['--all', 'every engine part and the LLM'],
      ['--to <place>', 'ram: move to RAM instead'],
    ],
    follow: 'follow the parts until they have left memory',
    run: unloadCommand,
    docs: {
      notes: [
        'A part in use is refused. While a job runs it answers at once and unloads after the job.',
      ],
    },
  },
] as const;

/** The options of `onart load` and `onart unload` as commander hands them over (`--pp` is `MemoryFlags.postprocess`). */
interface MemoryOptions {
  role?: string;
  llm?: boolean;
  pp?: string;
  chosen?: boolean;
  all?: boolean;
  to?: string;
  wait?: boolean;
  waitTimeout?: number;
}

/** The action of `onart load` and `onart unload`: the flags and the `--wait` settings, run on the studio. */
const memoryAction =
  (host: CommandHost, command: typeof loadCommand) =>
  async (model: string | undefined, options: MemoryOptions): Promise<void> => {
    const wait = options.wait === true ? waitSettings(options.waitTimeout, host.io) : undefined;
    await runOnStudio(host, (ctx) => command(ctx, memoryFlags(model, options), wait));
  };

/** The `MemoryFlags` of a `onart load` / `onart unload` call: the model argument and the options. */
const memoryFlags = (model: string | undefined, options: MemoryOptions): MemoryFlags => ({
  model,
  role: options.role,
  llm: options.llm,
  postprocess:
    options.pp === undefined
      ? undefined
      : Object.hasOwn(PP_PROCEDURES, options.pp)
        ? PP_PROCEDURES[options.pp]
        : options.pp,
  chosen: options.chosen,
  all: options.all,
  to: options.to,
});

/** Registers `llm` and `llm restart`: the helper's llama-server and its active model. */
function registerLlm(host: CommandHost): void {
  const llm = host.program
    .command('llm')
    .description("the helper's LLM: its server and the active model")
    .action(async () => {
      await runOnStudio(host, llmCommand);
    });
  llm
    .command('restart')
    .description("start the helper's llama-server afresh")
    .action(async () => {
      await runOnStudio(host, llmRestartCommand);
    });
}

/** `onart up` / `onart down`: resolves the target, then runs the launcher aimed at exactly it. */
async function launch(
  { io }: CommandHost,
  command: 'up' | 'down',
  options: TargetOptions & { open?: boolean; force?: boolean },
): Promise<CliOutcome> {
  const invocation = await resolveLauncherTarget(io, command, options);
  return 'error' in invocation
    ? invocation
    : launcherCommand(invocation.args, io.launcher ?? runLauncher);
}

/** Registers `prompts`: read, set or reset the text each mode of the assistant is told, per profile; `prompts profiles` makes the profiles. */
function registerPrompts(host: CommandHost): void {
  const { program, io } = host;
  const prompts = program
    .command('prompts')
    .description('the texts the prompt helper and the image model are told, per prompt profile')
    .argument('[mode]', `one of ${PROMPT_TEXT_KEYS.join(', ')}`)
    .option('--profile <name|id>', 'the profile whose texts are read or set')
    .option('--workspace <name>', 'read or set the texts of the profile this workspace uses')
    .option('--use <name|id>', 'with --workspace: it takes this profile')
    .option('--route <kind=on|off>', 'the assistant writes this area kind’s prompt', collect)
    .option('--text <text>', "set the mode's text")
    .option('--text-file <path>', "set the mode's text from a file, or - for stdin")
    .option('--reset', 'bring the shipped text back')
    .action(
      async (
        mode: string | undefined,
        options: {
          text?: string;
          textFile?: string;
          reset?: boolean;
          workspace?: string;
          profile?: string;
          use?: string;
          route?: string[];
        },
      ) => {
        try {
          const text = await readText(
            { name: 'text', inline: options.text, file: options.textFile },
            { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin },
          );
          await runOnStudio(host, (ctx) =>
            promptsCommand(ctx, {
              mode,
              text,
              reset: options.reset,
              workspace: options.workspace,
              profile: options.profile,
              use: options.use,
              route: options.route,
            }),
          );
        } catch (error) {
          if (!(error instanceof RangeError)) {
            throw error;
          }
          host.done(invalidInput(error.message));
        }
      },
    );
  document(prompts, {
    example: 'onart prompts create --text-file text.txt',
    notes: [
      'Bare lists create, edit, describe, area (a request with a base picture), remove (what fills a removed object’s area) and detail, then areaRemove, areaFix and areaDetail (the image model’s ready text of each area kind, used when the kind’s route does not ask the assistant) as { profile, usedBy, routes, prompts: { <mode>: { text, source } } }; a mode gives { profile, mode, text, source }: shipped or departure.',
      'The text is the mode’s general instruction in plain words; the studio adds the role, the input and answer formats, the model’s rules and the LoRA and negative rules itself, so no text can break the helper.',
      'The texts belong to a prompt profile: --profile names it, --workspace takes the one that workspace uses, neither is standard. --use <profile> --workspace <name> has the workspace use the profile. --route remove=on|off, fix=…, detail=… sets whether the assistant writes that kind’s prompt when the area has no text and no idea text (a typed text always goes as it is).',
      'A text is live at once. The text is the user’s: change it only when asked.',
    ],
  });
  registerProfiles(host, prompts);
}

/** Registers `prompts profiles`: the prompt profiles, made, renamed, copied and deleted. */
function registerProfiles(host: CommandHost, prompts: Command): void {
  const profiles = prompts
    .command('profiles')
    .description('list, make, rename, copy or delete prompt profiles')
    .argument('<action>', PROFILE_ACTIONS.join(' | '))
    .argument(
      '[names...]',
      'new <name>; rename <profile> <name>; copy <profile> [name]; delete <profile>',
    )
    .option('--from <profile>', 'with new: start from a copy of this one')
    .action(async (action: string, names: string[], options: { from?: string }) => {
      await runOnStudio(host, (ctx) =>
        profilesCommand(ctx, { ...profilesArgs(action, names), from: options.from }),
      );
    });
  document(profiles, {
    example: 'onart prompts profiles new "Mascot style" --from standard',
    notes: [
      'list answers { profiles: [{ id, name, usedBy }] }, standard first; the others answer the profile acted on.',
      'delete moves the profile’s workspaces to standard; standard is never renamed or deleted. copy names the copy "<name> 2" unless given a name.',
    ],
  });
}
