import {
  FramesArrangedSchema,
  FramesChangedSchema,
  FramesOrderInputSchema,
  ProjectSchema,
  WorkspaceSchema,
} from '@onart/contracts';

import { invalidInput, isFailure, parseInput } from './failure.ts';
import { findProject } from './run-command.ts';
import { askChange, succeed } from './studio-call.ts';
import { findWorkspace } from './workspace-commands.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { CliFailure } from './failure.ts';
import type { ProjectId } from '@onart/contracts';

/** Where `onart frames order`, `onart project order` and `onart workspace order` put things: exactly one of the four (`--first`, `--last`, `--before`, `--after`). */
export interface OrderPlaceFlags {
  readonly first?: boolean | undefined;
  readonly last?: boolean | undefined;
  /** The frame id, or the project slug, to stand before. */
  readonly before?: string | undefined;
  /** The frame id, or the project slug, to stand after. */
  readonly after?: string | undefined;
}

/** A place with its anchor not yet resolved: the anchor is a frame id or a slug as typed. */
type TypedPlace =
  { readonly to: 'first' | 'last' } | { readonly before: string } | { readonly after: string };

/** The one place the flags name, or the failure that says there must be exactly one. */
function placeOfFlags(flags: OrderPlaceFlags): TypedPlace | CliFailure {
  const named: TypedPlace[] = [
    ...(flags.first === true ? [{ to: 'first' as const }] : []),
    ...(flags.last === true ? [{ to: 'last' as const }] : []),
    ...(flags.before === undefined ? [] : [{ before: flags.before }]),
    ...(flags.after === undefined ? [] : [{ after: flags.after }]),
  ];
  const [only] = named;
  return only !== undefined && named.length === 1
    ? only
    : invalidInput('Name exactly one place: --first, --last, --before <id> or --after <id>', {
        places: named.length,
      });
}

/**
 * `onart frames order <frm_…>… (--first | --last | --before <frm_…> | --after <frm_…>)`: puts frames of
 * one project at the start or the end of the user's own order of its gallery, or right before / after another frame of it
 * (`frames.order`); the frames keep the order they have between themselves. The answer is `{ items }`, the frames as they
 * are now. `NOT_FOUND` (exit 1) for an unknown id; frames of several projects, or a frame in the trash, are refused.
 * A new, imported or moved-in frame is first by itself, a restored one keeps its place; a reorder while you page a list can skip or repeat a frame.
 */
export async function framesOrderCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: OrderPlaceFlags,
): Promise<CliOutcome> {
  const place = placeOfFlags(flags);
  if (isFailure(place)) {
    return place;
  }
  const input = parseInput(
    FramesOrderInputSchema,
    { frameIds: ids, ...place },
    'Invalid frames order',
  );
  if (isFailure(input)) {
    return input;
  }
  const changed = await askChange(ctx, 'frames.order', FramesChangedSchema, (client, options) =>
    client.frames.order(input, options),
  );
  return succeed(changed, `${String(changed.items.length)} frame(s) placed`);
}

/** The place with its anchor slug turned into the project id the studio takes. */
async function projectPlace(
  ctx: StudioContext,
  place: TypedPlace,
): Promise<{ to: 'first' | 'last' } | { before: ProjectId } | { after: ProjectId }> {
  if ('to' in place) {
    return place;
  }
  if ('before' in place) {
    return { before: (await findProject(ctx, place.before)).id };
  }
  return { after: (await findProject(ctx, place.after)).id };
}

/** What `onart project order` takes besides the place. */
export interface ProjectOrderFlags extends OrderPlaceFlags {
  /** `--pin`: end up in Pinned. */
  readonly pin?: boolean | undefined;
  /** `--unpin`: end up among the other projects. */
  readonly unpin?: boolean | undefined;
}

/**
 * `onart project order <slug> (--first | --last | --before <slug> | --after <slug>) [--pin | --unpin]`: places a project in the user's own order of the panel, inside its section (Pinned or the rest) of its
 * workspace, and pins or unpins it when asked (`projects.order`; without either flag it keeps its section). The answer
 * is the project.
 */
export async function projectOrderCommand(
  ctx: StudioContext,
  slug: string,
  flags: ProjectOrderFlags,
): Promise<CliOutcome> {
  const place = placeOfFlags(flags);
  if (isFailure(place)) {
    return place;
  }
  if (flags.pin === true && flags.unpin === true) {
    return invalidInput('--pin and --unpin exclude each other', {});
  }
  const project = await findProject(ctx, slug);
  const pinned = flags.pin === true || (flags.unpin !== true && project.pinnedAt !== undefined);
  const where = await projectPlace(ctx, place);
  const ordered = await askChange(ctx, 'projects.order', ProjectSchema, (client, options) =>
    client.projects.order({ id: project.id, pinned, ...where }, options),
  );
  return succeed(ordered, `project ${ordered.slug} placed${pinned ? ' (pinned)' : ''}`);
}

/**
 * `onart workspace order <name> (--first | --last | --before <name> | --after <name>)`: places a workspace in the user's own
 * order of the workspace menu, or before / after another of his (`workspaces.order`). The answer is the workspace.
 */
export async function workspaceOrderCommand(
  ctx: StudioContext,
  name: string,
  flags: OrderPlaceFlags,
): Promise<CliOutcome> {
  const place = placeOfFlags(flags);
  if (isFailure(place)) {
    return place;
  }
  const workspace = await findWorkspace(ctx, name);
  const where =
    'to' in place
      ? place
      : 'before' in place
        ? { before: (await findWorkspace(ctx, place.before)).id }
        : { after: (await findWorkspace(ctx, place.after)).id };
  const ordered = await askChange(ctx, 'workspaces.order', WorkspaceSchema, (client, options) =>
    client.workspaces.order({ id: workspace.id, ...where }, options),
  );
  return succeed(ordered, `workspace ${ordered.name} placed`);
}

/**
 * `onart project time-order <slug>`: gives a project's frames the time order back, newest first, in place of the
 * user's own order of its gallery (`frames.arrange`, `by: 'time'`). The answer is `{ was }`: its frames, in the order they stood
 * in before. It replaces the user's order, so say it to him; `onart api frames.arrange` with `{ projectId, order: was }` puts them
 * back exactly. A project already in time order answers an empty `was` and changes nothing.
 */
export async function projectTimeOrderCommand(
  ctx: StudioContext,
  slug: string,
): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const arranged = await askChange(ctx, 'frames.arrange', FramesArrangedSchema, (client, options) =>
    client.frames.arrange({ projectId: project.id, by: 'time' }, options),
  );
  return succeed(
    arranged,
    arranged.was.length === 0
      ? `${project.slug} is in time order already`
      : `${project.slug} put in time order`,
  );
}
