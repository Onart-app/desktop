import { MAX_ACT_FRAMES, SANDBOX_SLUG } from '@onart/contracts';
import { Option } from 'commander';

import { wantsFull } from './answers.ts';
import { invalidInput } from './failure.ts';
import { document } from './help-notes.ts';
import {
  authorOption,
  collect,
  finiteNumber,
  projectThreadOptions,
  runOnStudio,
  textOptions,
  WAIT_STOP_NOTE,
  waitOptions,
  wholeNumber,
} from './host.ts';
import { loraRecommendedCommand, lorasCommand } from './manage-commands.ts';
import { loraHubCommand, modelsCommand } from './models-command.ts';
import { sizeCommand } from './size-command.ts';
import { PROVIDER_FLAG_HELP } from './provider-flag.ts';
import { parseIfNotLoaded } from './run-input.ts';
import { runCommand } from './run-command.ts';
import { refineCommand } from './run-refine.ts';

import type { CliFailure } from './failure.ts';
import type { CommandHost } from './host.ts';
import type { LorasFlags } from './manage-commands.ts';
import type { LoraHubFlags, ModelsFlags } from './models-command.ts';
import type { RunFlags } from './run-flags.ts';
import type { SizeFlags } from './size-command.ts';
import type { Command } from 'commander';

/** The options of a command that answers one page of a hub list; `when` starts each help line. */
const pageOptions = (command: Command, when: string): Command =>
  command
    .option('--provider <name>', `${when}${PROVIDER_FLAG_HELP}`)
    .option('--limit <n>', `${when}rows per page (default 50)`, wholeNumber(1))
    .option('--cursor <n>', `${when}the \`next\` of the last page`, wholeNumber(0));

/** Registers `onart loras`: the catalog `onart run --lora` takes its names from; and `onart loras hub`: what Hugging Face and Civitai offer. */
export function registerLoras(host: CommandHost): void {
  const loras = host.program
    .command('loras')
    .description('the LoRA files on this PC; use one with run --lora')
    .option('--model <id>', 'judge the files against this model')
    .action(async (options: LorasFlags) => {
      await runOnStudio(host, (ctx) => lorasCommand(ctx, options));
    });
  document(loras, {
    example: 'onart loras --model qwen-image-2.1',
    notes: ["Compatible first; put a LoRA's triggerWords in the prompt."],
  });
  document(
    loras
      .command('recommended <name>')
      .description("what a LoRA's file and card recommend")
      .option('--model <id>', "the model (default: the studio's default)")
      .action(async (name: string, _options: LorasFlags, command: Command) => {
        // commander hands `--model` to the parent, which has the same option: read both
        const flags = command.optsWithGlobals<LorasFlags>();
        await runOnStudio(host, (ctx) => loraRecommendedCommand(ctx, name, flags));
      }),
    {
      example: 'onart loras recommended hf/owner/ink.safetensors --model qwen-image-2.1',
      notes: [
        'Strength, steps, cfg, sampler, scheduler, size: each with its source line; run --lora-recommended applies them.',
      ],
    },
  );
  document(
    pageOptions(
      loras
        .command('hub')
        .description('LoRAs Hugging Face and Civitai have for a model (read-only)')
        .option('--model <id>', "the model (default: the studio's default)")
        .option('--search <text>', 'search all LoRAs, any base (3-60 chars)'),
      '',
    ).action(async (_options: LoraHubFlags, command: Command) => {
      // commander hands `--model` to the parent, which has the same option: read both
      const flags = command.optsWithGlobals<LoraHubFlags>();
      await runOnStudio(host, (ctx) => loraHubCommand(ctx, flags));
    }),
    { notes: ["Answers { fetch, items, total, next, hidden }. Downloads are the user's."] },
  );
}

/** How many catalog models the short answer of `onart models --catalog` lists. */
const CATALOG_PAGE = 30;

/** Registers `onart models`: what a request can name, or (`--catalog`) what the studio can download and run. */
export function registerModels(host: CommandHost): void {
  const models = host.program
    .command('models')
    .description('the models a request can name, with modes, knobs and limits')
    .argument('[id]', 'one model, whole')
    .option('--model <id>', 'only this model (not with --catalog)')
    .option('--search <text>', 'catalog: --narrow; huggingface: wide search')
    .option('--missing', 'also catalog models whose files are not all here')
    .option('--catalog', 'what could be downloaded, with its fit on this PC')
    .option('--downloads', 'files downloading now, failures, .part leftovers')
    .option(
      '--family <entry|generic|none>',
      'with --model: the family the user’s own model file runs on',
    )
    .option('--sort <order>', 'catalog: popular, new or recommended')
    .option('--memory <select>', 'catalog: vram, vram-ram (default) or all')
    .option('--narrow <text>', 'catalog: name, maker or size holds this text');
  pageOptions(models, 'catalog: ').action(async (id: string | undefined, options: ModelsFlags) => {
    // the short answer: a catalog page of 30, the plain list with each model's fit
    const short = !wantsFull(host.program);
    const flags: ModelsFlags = {
      ...options,
      model: id ?? options.model,
      fits: short,
      limit: options.limit ?? (short && options.catalog === true ? CATALOG_PAGE : undefined),
    };
    await runOnStudio(host, (ctx) => modelsCommand(ctx, flags));
  });
  document(models, {
    example: 'onart models --catalog --sort recommended',
    notes: [
      'Fit: full (GPU), partial (GPU and RAM), none, unknown. A catalog row with unbuilt cannot be requested yet.',
      'Downloads are the user’s: installed: complete is the only state a request can name.',
      'onart models --catalog --provider huggingface lists Hugging Face’s image models beside the index: source hub, hub.repo, hub.state (pending: files not read yet; runs; choose: a family is to be chosen; gated: needs a token), hub.family, hub.verified (false until a frame made with it has finished on this PC). Only what runs or can be chosen is listed (18+ repos left out: --provider is the only filter flag; others go through onart api models.catalog); --search <text> with it searches all of Hugging Face and lists the repos that cannot run too, each with "unbuilt" saying why. Nothing is installed from the list.',
      'A model file the user dropped in checkpoints, diffusion_models or unet is a row of its own (id local-…, source local, "local" says its file and how its family was read; "unbuilt" says why it cannot run, "local.refusal" is part, format or engine; "local.verified" is false until a frame made with it has finished on this PC). It has no delete. onart models --model local-… --family <entry id|generic|none> sets its family.',
    ],
  });
}

/** Registers `onart size`: the size a `onart run` with the same shape options would get, with nothing queued. */
export function registerSize(host: CommandHost): void {
  const sized = host.program
    .command('size')
    .description('the width and height a run would get; nothing is queued')
    .requiredOption('--model <id>', 'an id from `onart models`')
    .option('--mode <name>', 'model mode (default: by what you bring)');
  shapeOptions(sized, 'sketch, standard, detail or the model’s own')
    .option('--ref <frm_…|ast_…>', 'a reference image: its proportion counts', collect)
    .option('--init <frm_…|ast_…>', 'the start image: it keeps its proportion')
    .option('--mask <frm_…|ast_…>', 'the mask of --init: the area edit, at the start image’s size')
    .option('--project <slug>', 'project of --ref / --init (required with them)')
    .action(async (flags: SizeFlags) => {
      await runOnStudio(host, (ctx) => sizeCommand(ctx, flags));
    });
  document(sized, {
    example: 'onart size --model qwen-image-2.1 --size 1024 --aspect 16:9',
    notes: ['1024 at 16:9 is 1360x765: the pixel count of a 1024 square, in the exact ratio.'],
  });
}

/** The shape options of `onart run` and `onart size`: profile (`profileHelp` says which names it takes), Size, ratio, exact sides — and how a ref or an init sets the proportion. */
function shapeOptions(command: Command, profileHelp: string): Command {
  return command
    .option('--profile <name>', profileHelp)
    .option('--size <n>', 'area as a square side in px (1024)', wholeNumber(1))
    .option('--aspect <ratio|WxH>', 'shape: 16:9 or exact 1024x768')
    .option('--width <px>', 'exact width (with --height)', wholeNumber(1))
    .option('--height <px>', 'exact height (with --width)', wholeNumber(1));
}

/** The matrix of what each model takes, as the agent reads it. */
const EXPAND_NOTE = `--expand: each {a|b} makes a turn, on shared seeds; at most ${String(MAX_ACT_FRAMES)} frames. Prints { turns }.`;

/** `--style` of `onart run`: the client turns the name into the paragraph the request carries. */
function styleOption(command: Command): Command {
  return command.option('--style <name>', 'a saved style; "" drops one');
}

/** `--refine` of `onart run`: the request «Деталізувати» makes for a frame, one logic with the window (`refineRequest`). */
const refineOption = (command: Command): Command =>
  command
    .option('--refine <frm_…>', 'detail a frame')
    .option('--detail-strength <n>', 'mask GREEN areas, 0.2..0.8', finiteNumber)
    // hidden from the run's help, which is at its size: the run notes name them, with the file twins that keep long and non-Latin text out of argv
    .addOption(new Option('--detail-prompt <text>').hideHelp())
    .addOption(new Option('--detail-brief <text>').hideHelp())
    .addOption(new Option('--detail-prompt-file <path>').hideHelp())
    .addOption(new Option('--detail-brief-file <path>').hideHelp());

/** `--param` of `onart run`: the model's own knobs, by name. */
function paramOption(command: Command): Command {
  return command.option('--param <name=value>', 'a model knob, e.g. shift=3; repeatable', collect);
}

/** What is wrong with the options of `run` before any call: a prompt given twice, or a brief for the assistant of a run that has none. */
function refusalOf(prompt: string | undefined, flags: RunFlags): CliFailure | undefined {
  if (prompt !== undefined && (flags.prompt !== undefined || flags.promptFile !== undefined)) {
    return invalidInput('Give the prompt once: as the argument or as --prompt / --prompt-file');
  }
  const brief = flags.detailBrief !== undefined || flags.detailBriefFile !== undefined;
  return brief && flags.refine === undefined
    ? invalidInput('--detail-brief steers the assistant of --refine <frm_…>')
    : undefined;
}

/** Registers `onart run`: one generation request, optionally followed to its frames. */
export function registerRun(host: CommandHost): void {
  const shaped = textOptions(
    textOptions(
      projectThreadOptions(
        host.program
          .command('run')
          .description('make images')
          .argument('[prompt]', 'the prompt, as --prompt'),
        'thread (default main)',
        `project (default ${SANDBOX_SLUG})`,
      )
        .option('--model <id>', "model (default: project's, else studio's)")
        .option('--mode <name>', 'model mode (default: by inputs)'),
      'prompt',
      'the prompt',
      'the prompt',
    ).option('--name <topic>', 'file-name topic (default: the thread)'),
    'negative',
    'negative prompt',
    'negative prompt',
  )
    .option('--ref <image>', 'reference: file or id; repeatable', collect)
    .option('--init <image>', 'img2img start or mask base')
    .option('--mask <image>', 'mask for --init')
    .option('--image <name=image>', 'a named input: control=pose.png', collect)
    // hidden from the run's help, which is at its size: the skill and the MCP tool name it
    .addOption(
      new Option('--boxes <file.json>', 'layout boxes: [{x,y,w,h,kind,words,colour?}]').hideHelp(),
    )
    .option('--lora <name[:strength]>', '`onart loras` name; repeatable', collect)
    .option('--lora-recommended', 'apply LoRA recommendations')
    .option('--strength <n>', 'img2img strength 0..1', finiteNumber)
    .option('--from <frame>', "re-run a frame's request");
  const run = shapeOptions(
    paramOption(styleOption(refineOption(shaped))),
    'sketch, standard, detail or a saved one',
  )
    .option('--expand', '{a|b} groups: one turn per combination')
    .option('--seed <spec>', '42, 1,2,3 or 10-13 (default random)')
    .option('--count <n>', 'that many random seeds', wholeNumber(1))
    .option('--steps <n>', 'sampler steps', wholeNumber(1))
    .option('--cfg <n>', 'guidance scale', finiteNumber)
    .option('--sampler <name>', 'sampler')
    .option('--scheduler <name>', 'scheduler')
    .option('--transparent', 'transparent background')
    .option('--force', 'skip the frame cache')
    .option('--as-version', 'version of the base');
  waitOptions(
    authorOption(run).option(
      '--if-not-loaded <policy>',
      'not loaded: refuse (exit 7) or wait',
      parseIfNotLoaded,
    ),
    'follow the jobs, print the frames',
  ).action(async (prompt: string | undefined, flags: RunFlags) => {
    const refused = refusalOf(prompt, flags);
    if (refused !== undefined) {
      host.done(refused);
      return;
    }
    const given = prompt === undefined ? flags : { ...flags, prompt };
    await runOnStudio(host, (ctx) =>
      given.refine === undefined
        ? runCommand(ctx, host.io, given)
        : refineCommand(ctx, host.io, given),
    );
  });
  document(run, {
    example: 'onart run "a red fox" --project demo --count 4 --wait',
    notes: [
      'Mask: base-size PNG; RED fix, BLUE remove, GREEN detail, 0 keep.',
      EXPAND_NOTE,
      'Prompts with & | % ^ < > " break in PowerShell and cmd: use --prompt-file. Models, profiles and samplers: onart models.',
      WAIT_STOP_NOTE,
      '--refine with --mask: the assistant writes each green area’s own prompt from its crop, steered by --detail-brief; --detail-prompt sends one text for every area and calls no assistant (each has a -file twin: <path|->). With no assistant that sees pictures the run goes without them and its warnings say why.',
    ],
  });
}
