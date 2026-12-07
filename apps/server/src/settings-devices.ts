import { AppError, isRecord, roleVariant, TEXT_ENCODER_ROLE } from '@onart/contracts';

import type { ManifestOf, ModelsPatch } from './settings-models.ts';
import type { DevicesSettingsPatchSchema } from '@onart/contracts';
import type { z } from 'zod';

/** A validated change of the devices section: models to move, merged per model (`gpu` removes the entry). */
export type DevicesPatch = z.output<typeof DevicesSettingsPatchSchema>;

/**
 * The `devices` section of `config.json` after a change: the models the patch names are merged into the stored ones,
 * `cpu` sets a model and `gpu` removes it, so only the processor entries are ever written and the others are kept.
 */
export const devicesFile = (stored: unknown, patch: DevicesPatch): Record<string, unknown> => {
  const kept = isRecord(stored) && isRecord(stored.textEncoder) ? stored.textEncoder : {};
  const merged = { ...kept, ...patch.textEncoder };
  const onCpu = Object.entries(merged).filter(([, device]) => device !== 'gpu');
  return { ...(isRecord(stored) ? stored : {}), textEncoder: Object.fromEntries(onCpu) };
};

/** The models a change gives a text encoder variant that cannot run on the CPU (no `cpu` mark in the manifest). */
const variantsWithoutCpu = (patch: ModelsPatch | undefined, manifestOf: ManifestOf): string[] =>
  Object.entries(patch?.variants ?? {}).flatMap(([model, roles]) => {
    const variant = roles[TEXT_ENCODER_ROLE];
    const manifest = manifestOf(model);
    return typeof variant === 'string' &&
      manifest !== undefined &&
      roleVariant(manifest, TEXT_ENCODER_ROLE, variant).cpu !== true
      ? [model]
      : [];
  });

/**
 * The `devices` part of the file a change writes, or none when it leaves the section alone: the patch's own models
 * ({@link devicesFile}), and the entry of a model whose text encoder variant changes to one that cannot run on the CPU is cleared, so
 * the encoder goes back to the video card, at the place its new file's key holds (its group's when none), and a later return to a
 * variant that can does not put it on the processor unseen.
 */
export const devicesPart = (
  stored: unknown,
  patch: { devices?: DevicesPatch | undefined; models?: ModelsPatch | undefined },
  manifestOf: ManifestOf,
): { devices?: Record<string, unknown> } => {
  const file =
    patch.devices === undefined
      ? isRecord(stored)
        ? stored
        : {}
      : devicesFile(stored, patch.devices);
  const kept = isRecord(file.textEncoder) ? file.textEncoder : {};
  const lost = variantsWithoutCpu(patch.models, manifestOf).filter((model) => model in kept);
  if (patch.devices === undefined && lost.length === 0) {
    return {};
  }
  const textEncoder = Object.entries(kept).filter(([model]) => !lost.includes(model));
  return { devices: { ...file, textEncoder: Object.fromEntries(textEncoder) } };
};

/**
 * The first model a change puts on `cpu` that cannot run its text encoder there (unknown, or no text encoder variant of its
 * manifest has `cpu`), as the `INVALID_INPUT` that names the key and the model; undefined when all are fine.
 * `gpu` is always allowed: it is the default, and it lets a stale entry be cleared.
 */
export const deviceRefusal = (
  patch: DevicesPatch | undefined,
  canRunOnCpu: (model: string) => boolean,
): AppError | undefined => {
  const model = Object.entries(patch?.textEncoder ?? {}).find(
    ([id, device]) => device === 'cpu' && !canRunOnCpu(id),
  )?.[0];
  return model === undefined
    ? undefined
    : new AppError(
        'INVALID_INPUT',
        `The model "${model}" cannot run its text encoder on the CPU.`,
        {
          details: { key: 'devices.textEncoder', model },
        },
      );
};
