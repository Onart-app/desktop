import { PresetSchema } from '@onart/contracts';

import { CliAbort, notFound } from './failure.ts';
import { findByName } from './run-profile.ts';
import { ask } from './studio-call.ts';

import type { RunFlags } from './run-flags.ts';
import type { StudioContext } from './studio-call.ts';
import type { Preset, Project } from '@onart/contracts';

/**
 * The saved style called `name` for `project` (letter case and outer spaces are forgiving): the project's own first, then a
 * global one (`presets.list`).
 * @throws {CliAbort} `NOT_FOUND` naming the styles the project has, or a failed call.
 */
async function findStylePreset(
  ctx: StudioContext,
  project: Project,
  name: string,
): Promise<Preset> {
  const styles = await ask(ctx, 'presets.list', PresetSchema.array(), (client, options) =>
    client.presets.list({ kind: 'style', projectId: project.id }, options),
  );
  const found = findByName(styles, name);
  if (found === undefined) {
    const known = styles.map((style) => `"${style.name}"`).join(', ');
    throw new CliAbort(
      notFound(
        `No style "${name}" for project "${project.slug}"; known: ${known === '' ? 'none' : known}`,
        { style: name, project: project.slug },
      ),
    );
  }
  return found;
}

/**
 * The style text a run sends as `request.style`: `--style <name>` looked up in the studio (the client resolves it, as a saved
 * profile; `--style ""` means no style), else the text a stored request brought (`--from`, `styleText`).
 * @throws {CliAbort} `NOT_FOUND` for a name the project has no style of.
 */
export async function styleTextOf(
  ctx: StudioContext,
  project: Project,
  flags: Pick<RunFlags, 'style' | 'styleText'>,
): Promise<string | undefined> {
  if (flags.style === undefined) {
    return flags.styleText;
  }
  return flags.style.trim() === ''
    ? undefined
    : (await findStylePreset(ctx, project, flags.style)).text;
}
