import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { ensureSource } from './archive.ts';
import { requirementNames } from './helpers.ts';
import { SKIPPED_REQUIREMENTS } from './pins.ts';
import { lockSha256, recordNames } from './record.ts';

import type { InstallContext } from './context.ts';

/** Whether the install record, as it was when the run began, names `commit` for ComfyUI. */
const comfyRecorded = (record: Record<string, unknown> | undefined, commit: string): boolean => {
  const comfyui = record?.comfyui;
  return (
    typeof comfyui === 'object' &&
    comfyui !== null &&
    'commit' in comfyui &&
    comfyui.commit === commit
  );
};

/** Whether the record names the pack `name` at `commit`. */
const packRecorded = (
  record: Record<string, unknown> | undefined,
  name: string,
  commit: string,
): boolean => {
  const packs = record?.packs;
  return (
    Array.isArray(packs) &&
    packs.some(
      (pack: unknown) =>
        typeof pack === 'object' &&
        pack !== null &&
        'name' in pack &&
        'commit' in pack &&
        pack.name === name &&
        pack.commit === commit,
    )
  );
};

/** Fails when the checkout's requirements.txt names a package requirements.in does not list. */
const checkRequirements = async (ctx: InstallContext): Promise<void> => {
  const upstream = join(ctx.layout.comfyDir, 'requirements.txt');
  const ours = ctx.file('requirements.in');
  if (!existsSync(upstream) || !existsSync(ours)) {
    ctx.note('checkout', 'requirements check: after the fetch');
    return;
  }
  const known = requirementNames(await readFile(ours, 'utf8'));
  const theirs = [...requirementNames(await readFile(upstream, 'utf8'))];
  const missing = theirs.filter((name) => !known.has(name) && !SKIPPED_REQUIREMENTS.includes(name));
  if (missing.length > 0) {
    throw new AppError(
      'INVALID_INPUT',
      `requirements.in lacks ${missing.join(', ')}; re-locking is a plan task`,
    );
  }
  ctx.note('checkout', 'requirements.in covers the checkout requirements.txt');
};

/**
 * ComfyUI at the pinned commit, then each pinned node pack under `custom_nodes`, every one fetched as an archive of its commit
 * and checked file by file ({@link ensureSource}); no git is used. An existing tree is read, never changed: a git checkout the
 * record names at the pinned commit counts as in place.
 * @returns `skipped` when everything was in place already
 */
export const ensureCheckout = async (ctx: InstallContext): Promise<'done' | 'skipped'> => {
  const pins = ctx.pinned();
  const { record } = ctx.state;
  const stray = join(ctx.layout.comfyDir, 'extra_model_paths.yaml');
  if (existsSync(stray)) {
    throw new AppError('INVALID_INPUT', `${stray} exists: ComfyUI would load it; move it`, {
      details: { why: 'foreign-folder' },
    });
  }
  const states = [
    await ensureSource(ctx, {
      label: 'ComfyUI',
      source: pins.comfyui,
      dest: ctx.layout.comfyDir,
      recorded: comfyRecorded(record, pins.comfyui.commit),
    }),
  ];
  await checkRequirements(ctx);
  // an engine whose ComfyUI, lock and build the record names keeps its record while a pack it lacks is fetched
  const holdRecord =
    !ctx.state.changed &&
    existsSync(ctx.layout.venvPython) &&
    recordNames(record, {
      build: ctx.build,
      commit: pins.comfyui.commit,
      lock: await lockSha256(ctx.file(ctx.torch.lock)),
    });
  for (const pack of pins.packs) {
    states.push(
      await ensureSource(ctx, {
        label: pack.name,
        source: pack,
        dest: join(ctx.home, 'custom_nodes', pack.name),
        recorded: packRecorded(record, pack.name, pack.commit),
        holdRecord,
      }),
    );
  }
  return states.every((state) => state === 'skipped') ? 'skipped' : 'done';
};
