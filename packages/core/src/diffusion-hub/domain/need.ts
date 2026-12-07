import { TEXT_ENCODER_ROLE, catalogRoleKind, roleVariant } from '@onart/contracts';

import type { Manifest, RoleKind, RunPlacement } from '@onart/contracts';

// How much memory a set of model files needs: the input of the one fit judgement (`fitTier` in contracts). Pure.

/** The files a model loads: role → variant id (the shape of one model's entry in `models.variants`). */
export type RoleVariants = Readonly<Record<string, string>>;

/** The allowance for the activations of the diffusion stage when the manifest names none, in MiB. */
export const DEFAULT_ACTIVATION_MB = 1536;
/** The allowance on top of the text encoders' weights, in MiB. */
const ENCODER_EXTRA_MB = 512;
/** The allowance on top of the VAE's weights, in MiB. */
const VAE_EXTRA_MB = 1024;

const MIB = 1024 * 1024;

/**
 * What the files of `role` are for the memory judgement: the manifest's `catalog.roles`, else the role's name (`diffusion`,
 * `textEncoder`, `vae`).
 * @throws {Error} for a role with neither (a catalog manifest is refused at start for it, so this is a bug of the caller).
 */
export function roleKind(manifest: Pick<Manifest, 'catalog'>, role: string): RoleKind {
  const kind = catalogRoleKind(manifest.catalog ?? {}, role);
  if (kind === undefined) {
    throw new Error(`The role ${role} has no kind: name it in catalog.roles`);
  }
  return kind;
}

/** Bytes to MiB, rounded up. */
const mib = (bytes: number): number => Math.ceil(bytes / MIB);

/** The bytes each stage ComfyUI loads in turn holds; `undefined` for a stage no file belongs to. */
interface StageBytes {
  weights?: number;
  encoder?: number;
  vae?: number;
}

/** Which stage a kind of file loads in: a checkpoint and an add-on (a LoRA) load with the diffusion weights. */
const STAGE_OF: Readonly<Record<RoleKind, keyof StageBytes>> = {
  diffusion: 'weights',
  checkpoint: 'weights',
  addon: 'weights',
  encoder: 'encoder',
  vae: 'vae',
};

/** The chosen files' bytes by stage; a text encoder placed on the CPU is in no GPU stage. */
function stageBytes(
  manifest: Pick<Manifest, 'catalog' | 'sources'>,
  chosen: RoleVariants,
  placement: RunPlacement | undefined,
): StageBytes {
  const bytes: StageBytes = {};
  for (const role of Object.keys(manifest.sources ?? {})) {
    const kind = roleKind(manifest, role);
    if (role === TEXT_ENCODER_ROLE && placement?.textEncoder === 'cpu') {
      continue;
    }
    const stage = STAGE_OF[kind];
    bytes[stage] = (bytes[stage] ?? 0) + roleVariant(manifest, role, chosen[role]).bytes;
  }
  return bytes;
}

/** The need of one stage: its bytes in MiB rounded up plus its allowance; 0 for a stage with no file. */
const stageNeed = (bytes: number | undefined, extraMb: number): number =>
  bytes === undefined ? 0 : mib(bytes) + extraMb;

/**
 * The memory the model needs on the GPU with the files `chosen` (a role without a choice loads its default), in MiB rounded up. ComfyUI
 * loads the parts one after another, so the need is the largest stage: the diffusion weights (a checkpoint is one file of the same kind)
 * plus the activation allowance (`catalog.memory.activationMb`, default {@link DEFAULT_ACTIVATION_MB}); the text encoders together plus
 * 512; the VAE plus 1024. An encoder placed on the CPU is not in the GPU's stage; a stage with no file is no stage. A model with no
 * `sources` needs 0.
 */
export function diffusionNeedMb(
  manifest: Pick<Manifest, 'catalog' | 'sources'>,
  chosen: RoleVariants,
  placement?: RunPlacement,
): number {
  const bytes = stageBytes(manifest, chosen, placement);
  return Math.max(
    stageNeed(bytes.weights, manifest.catalog?.memory?.activationMb ?? DEFAULT_ACTIVATION_MB),
    stageNeed(bytes.encoder, ENCODER_EXTRA_MB),
    stageNeed(bytes.vae, VAE_EXTRA_MB),
  );
}
