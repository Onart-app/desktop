import { AppError, isRecord } from '@onart/contracts';

import { readConfigFile, writeConfigFile } from './config.ts';
import { validated } from './settings-change.ts';
import { liveSections } from './settings-live.ts';
import { llmFlagsChanged } from './settings-llm.ts';
import { TRANSFER_TABLE } from './transfer-table.ts';

import type { StudioConfig } from './config.ts';
import type { McpHooksRef } from './settings-agent.ts';
import type { ConfigPatch } from './settings-change.ts';
import type { LlmHooksRef } from './settings-llm.ts';
import type { makeMoves } from './settings-moves.ts';
import type { LlmTask } from '@onart/contracts';
import type { Logger } from 'pino';

// What follows a write of `config.json` in the runtimes (the helper, the engine, the MCP server), and the replacement of whole
// sections a settings import makes.

/** Whether a change may move the studio's llama-server: the source or the studio-run models (sampling alone queues nothing). */
const movesLlmServer = ({ llm }: ConfigPatch): boolean =>
  llm?.source !== undefined || llm?.local !== undefined;

/** Tells the runtimes a change moves what it concerns: the studio's llama-server (`llm.source`, `llm.local`) and the MCP server (`agent.*`). */
export const notifyRuntimes = (
  patch: ConfigPatch,
  author: LlmTask['author'],
  hooks: { llm: LlmHooksRef; mcp: McpHooksRef },
): void => {
  if (movesLlmServer(patch)) {
    hooks.llm.current?.changed(author);
  }
  if (patch.agent?.mcp !== undefined) {
    hooks.mcp.current?.changed();
  }
};

/** Announces the settings again once the engine's flag act is over (`acted`); a throw there is logged, never left unhandled. */
export const announceAfterFlags = async (
  acted: Promise<boolean>,
  announce: () => void,
  log: Logger | undefined,
): Promise<void> => {
  try {
    if (await acted) {
      announce();
    }
  } catch (error) {
    log?.error(
      { err: error },
      'the settings could not be announced after the engine took its flags',
    );
  }
};

/** Whether the engine or the helper acted on the start flags a change names: each takes them at its stop on the lane (`pending` tells whether it did). */
export const flagsActed = async (
  moves: ReturnType<typeof makeMoves>,
  patch: ConfigPatch,
  llmHooks: LlmHooksRef,
): Promise<boolean> =>
  (
    await Promise.all([moves.flagsChanged(patch), llmFlagsChanged(patch.llm, llmHooks.current)])
  ).some(Boolean);

/** The stored file with `sections` put in place of its own (`undefined` removes a section). */
const withSections = (
  stored: Readonly<Record<string, unknown>>,
  sections: Readonly<Record<string, unknown>>,
): Record<string, unknown> =>
  Object.fromEntries(
    [...Object.entries(stored).filter(([key]) => !(key in sections)), ...Object.entries(sections)]
      // a section given as `undefined` is the import's «at its defaults»: it leaves the file
      .filter(([, value]) => value !== undefined),
  );

/** The change a replacement of whole sections makes to what the runtimes follow: the helper's source and flags, the engine's flags. */
const runtimeChangeOf = (before: StudioConfig, after: StudioConfig): ConfigPatch => ({
  ...(JSON.stringify(before.llm) === JSON.stringify(after.llm)
    ? {}
    : { llm: { source: after.llm.source, flags: after.llm.flags ?? '' } }),
  ...(JSON.stringify(before.engine) === JSON.stringify(after.engine)
    ? {}
    : { engine: { flags: after.engine?.flags ?? [] } }),
});

/**
 * Refuses a replacement that names a section of this PC (its folders, ports, network, door, password, hardware): the transfer's
 * table says which, and no import may write one.
 * @throws AppError `INVALID_INPUT`
 */
const refusePcSections = (sections: Readonly<Record<string, unknown>>): void => {
  const own = Object.keys(sections).filter((key) => {
    const row = TRANSFER_TABLE.sections[key];
    return row === undefined || row.carry === 'pc';
  });
  if (own.length > 0) {
    throw new AppError('INVALID_INPUT', `These settings stay this PC's own: ${own.join(', ')}`, {
      details: { sections: own },
    });
  }
};

/**
 * The sections a replacement puts in place of the file's own: given whole, or made from the file as stored when the write takes its turn
 * in the queue (what a plan that keeps parts of the file needs, so a write that waited ahead of it is never overwritten).
 */
export type SectionsPlan =
  | Readonly<Record<string, unknown>>
  | ((stored: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>);

/** What a replacement of whole sections reads and moves in the settings store. */
export interface ReplaceContext {
  readonly file: string;
  /** The config in force: the replacement puts the new one in its place. */
  readonly state: { current: StudioConfig };
  readonly moves: ReturnType<typeof makeMoves>;
  readonly llmHooks: LlmHooksRef;
  readonly mcpHooks: McpHooksRef;
  /** Announces the settings now in force (`settings.changed`). */
  readonly republish: () => void;
  readonly log?: Logger | undefined;
}

/**
 * Replaces whole sections of `config.json` with the values given, as they are stored: the whole file validated and written at once,
 * the sections not named kept, then announced, the helper and the engine following a changed `llm` or `engine` as after a change.
 * @throws AppError `INVALID_INPUT` for a section of this PC or a result that would not be a valid config; nothing is written then
 */
export const replaceStoredSections = async (
  context: ReplaceContext,
  plan: SectionsPlan,
  author: LlmTask['author'],
): Promise<void> => {
  const raw = await readConfigFile(context.file);
  const stored = isRecord(raw) ? raw : {};
  const sections = typeof plan === 'function' ? plan(stored) : plan;
  refusePcSections(sections);
  const changed = withSections(stored, sections);
  const parsed = validated(context.file, changed);
  const before = context.state.current;
  const next: StudioConfig = { ...before, ...liveSections(parsed), memory: parsed.memory };
  const runtime = runtimeChangeOf(before, next);
  await writeConfigFile(context.file, changed);
  context.state.current = next;
  void announceAfterFlags(
    flagsActed(context.moves, runtime, context.llmHooks),
    context.republish,
    context.log,
  );
  context.republish();
  notifyRuntimes(runtime, author, { llm: context.llmHooks, mcp: context.mcpHooks });
};
