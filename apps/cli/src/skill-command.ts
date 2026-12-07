import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AgentSkillSchema, EXIT_CODES } from '@onart/contracts';

import { notFound } from './failure.ts';
import { IN_REPO } from './install-place.ts';
import { windowsFolder } from './path-input.ts';
import { ask, succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** The guide's file, beside the CLI (`apps/cli/skill/onart/SKILL.md`; `SKILL.md` next to `cli.mjs` when installed): `onart skill` needs no studio. */
const SKILL_FILE = new URL(IN_REPO ? '../skill/onart/SKILL.md' : './SKILL.md', import.meta.url);

/** Where `onart skill --install` puts it, under the target folder. */
const INSTALLED_AT = join('.claude', 'skills', 'onart', 'SKILL.md');

/**
 * `onart skill`: the guide as plain text, from the file beside the CLI, so it works with the studio closed. The studio's own
 * `agent.skill` (for Agent) reads the same file. The text, or the failure that says the file is missing.
 */
export async function readSkill(file: URL = SKILL_FILE): Promise<string | CliFailure> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    return notFound(
      `The guide is missing beside the CLI (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

/**
 * `onart skill --install [folder]`: writes the guide to `<folder>/.claude/skills/onart/SKILL.md` (the current folder by default),
 * over an older copy, and answers `{ installed }`: `true`, or with `full` the path it wrote.
 */
export async function installSkill(
  io: CliEnvironment,
  folder: string | undefined,
  full: boolean,
  file: URL = SKILL_FILE,
): Promise<CliOutcome> {
  const text = await readSkill(file);
  if (typeof text !== 'string') {
    return text;
  }
  const target = folder === undefined ? io.cwd : windowsFolder(io, folder, 'folder');
  if (typeof target !== 'string') {
    return target;
  }
  const path = join(target, INSTALLED_AT);
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, text, 'utf8');
  return {
    exitCode: EXIT_CODES.ok,
    result: { installed: full ? path : true },
    note: full ? `skill installed: ${path}` : 'skill installed',
  };
}

/**
 * The MCP `studio` tool's `skill` action: the running studio's skill (`agent.skill`) followed by `reference`, which the caller builds from
 * the contract. Prints `{ name, text }`, the shape of `agent.skill`, so an agent reads the guide that matches the studio it
 * talks to.
 */
export async function skillCommand(ctx: StudioContext, reference: string): Promise<CliOutcome> {
  const skill = await ask(ctx, 'agent.skill', AgentSkillSchema, (client, options) =>
    client.agent.skill(undefined, options),
  );
  return succeed(
    {
      name: skill.name,
      text: `${skill.text.trimEnd()}

${reference}
`,
    },
    `skill ${skill.name}: the studio's guide and this CLI's reference`,
  );
}
