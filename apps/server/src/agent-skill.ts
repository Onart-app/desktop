import { readFile } from 'node:fs/promises';

import { AppError } from '@onart/contracts';

import type { RuntimeLayout } from './runtime-layout.ts';
import type { CommandState } from '@onart/core';
import type { AgentPaths, AgentSkill, AgentStatus } from '@onart/contracts';

/** The skill's folder name: what an agent saves it under (`.claude/skills/onart/SKILL.md`). */
const SKILL_NAME = 'onart';

/** A path as a command line takes it: in quotes when it holds a space. */
const quoted = (path: string): string => (/\s/.test(path) ? `"${path}"` : path);

/** What the paths are built from: the layout's CLI, Node and skill. */
type PathsLayout = Pick<RuntimeLayout, 'cliMain' | 'nodeExe' | 'skillFile'>;

/**
 * Where this studio's own CLI and skill are (`agent.status`'s `paths`): the real files of the running build, so an agent is told a
 * command that exists. `cli` is Node on the CLI's entry (what stands in for `onart` until the command is on the PATH), `command`
 * where the registration stands; absent when the build carries no CLI.
 */
export const agentPathsOf = (
  layout: PathsLayout,
  command: CommandState,
): AgentPaths | undefined => {
  const { cliMain, skillFile } = layout;
  if (cliMain === undefined) {
    return undefined;
  }
  return {
    cli: `${quoted(layout.nodeExe)} ${quoted(cliMain)}`,
    command,
    ...(skillFile === undefined ? {} : { skill: skillFile }),
  };
};

/** `status` with the paths of the build's CLI and skill: what `agent.status` answers and the `agent.mcp` event carries. */
export const withAgentPaths = (
  status: AgentStatus,
  layout: PathsLayout,
  command: CommandState,
): AgentStatus => {
  const paths = agentPathsOf(layout, command);
  return paths === undefined ? status : { ...status, paths };
};

/**
 * `agent.skill`: the text of the `onart` skill for agents of other projects, read from the layout's `skillFile`
 * on every call, so an edit of the repo's file shows at once. A build that carries no skill file (the installed app, until it
 * carries the CLI) answers `NOT_FOUND`.
 */
export const makeReadAgentSkill =
  (layout: Pick<RuntimeLayout, 'skillFile'>) => async (): Promise<AgentSkill> => {
    const file = layout.skillFile;
    if (file === undefined) {
      throw new AppError('NOT_FOUND', 'This build carries no agent skill file');
    }
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      throw new AppError('NOT_FOUND', 'The agent skill file cannot be read', {
        details: { file },
        cause: error,
      });
    }
    return { name: SKILL_NAME, text };
  };
