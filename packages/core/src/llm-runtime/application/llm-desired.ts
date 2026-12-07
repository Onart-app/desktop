import { AppError, canBeAssistant } from '@onart/contracts';

import { gpuLayersOf } from './llm-installed.ts';
import { targetKey } from './llm-target.ts';

import type { LlmCatalog, LlmResolved } from './llm-catalog.ts';
import type { LlmLeaseNeed, LlmRoomCheck, LlmRuntimeConfig } from './llm-runtime-types.ts';
import type { LlmSupervisor } from './llm-supervisor.ts';
import type { LlmTarget } from './llm-target.ts';

/** What the settings ask the server to be right now. */
export type Desired =
  | { readonly kind: 'external' }
  | { readonly kind: 'no-model' }
  | { readonly kind: 'no-engine' }
  | { readonly kind: 'studio'; readonly resolved: LlmResolved; readonly target: LlmTarget };

/** What a call needs nothing from the GPU for. */
export const NO_VRAM: LlmLeaseNeed = { needMb: 0, cooldown: false };

/** What identifies a desired state: a settings change that leaves it alone queues no load. */
export const keyOf = (desired: Desired): string =>
  desired.kind === 'studio' ? targetKey(desired.target) : desired.kind;

/**
 * The target a resolved installed model is started as: its effective context, never past the model's own length (a stored value
 * can then never break the start), on the GPU unless the memory places it on the CPU (`ram`), with the layers «Частково» names
 * (never more than the model has).
 */
const targetOf = (resolved: LlmResolved, forceCpu: boolean): LlmTarget => {
  const { installed } = resolved;
  return {
    id: installed.id,
    modelPath: resolved.modelPath,
    projectorPath: resolved.projectorPath,
    context: Math.min(
      installed.effective.context,
      installed.contextMax ?? installed.effective.context,
    ),
    device: forceCpu ? 'cpu' : 'gpu',
    fit: installed.fit,
    layers: forceCpu ? undefined : gpuLayersOf(installed.overrides.gpuLayers, installed.layers),
    loadBytes: installed.bytes + (installed.projector?.bytes ?? 0),
  };
};

/** What {@link resolveDesired} reads. */
export interface DesiredDeps {
  readonly catalog: LlmCatalog;
  readonly config: () => LlmRuntimeConfig;
  readonly exeExists: () => Promise<boolean>;
}

/**
 * Reads the settings and the disk: `external` for an external source; `no-model` when nothing is picked or the picked
 * file is gone or broken; `no-engine` when `llama-server.exe` is missing; else the target to run.
 */
export async function resolveDesired(deps: DesiredDeps, forceCpu = false): Promise<Desired> {
  const cfg = deps.config();
  if (cfg.source === 'external') {
    return { kind: 'external' };
  }
  const resolved = cfg.active === undefined ? undefined : await deps.catalog.resolve(cfg.active);
  if (resolved === undefined || !canBeAssistant(resolved.installed)) {
    return { kind: 'no-model' };
  }
  return (await deps.exeExists())
    ? { kind: 'studio', resolved, target: targetOf(resolved, forceCpu) }
    : { kind: 'no-engine' };
}

/**
 * What a call to this desired state asks of the GPU lane: nothing special for an external server (the queue's default),
 * no VRAM for a model on the CPU or one that will be refused (so nothing is unloaded and nothing cools down for memory
 * nobody takes), else the model's memory estimate. A `forced` start (a restart) ignores a sticky failure, as the
 * supervisor does, so it still makes room for the model it will start.
 */
export function needOf(desired: Desired, supervisor: LlmSupervisor, forced = false): LlmLeaseNeed {
  if (desired.kind === 'external') {
    return {};
  }
  if (
    desired.kind !== 'studio' ||
    desired.target.device === 'cpu' ||
    (!forced && supervisor.failedFor(desired.target))
  ) {
    return NO_VRAM;
  }
  return { needMb: desired.resolved.installed.needMb };
}

const REFUSAL: Readonly<Record<'no-model' | 'no-engine', string>> = {
  'no-model': 'The helper has no model: pick one in the LLM settings',
  'no-engine': 'The helper cannot start: llama-server.exe is missing',
};

/** The `LLM_UNAVAILABLE` of a call that has nothing to run. */
export const refusal = (reason: 'no-model' | 'no-engine'): AppError =>
  new AppError('LLM_UNAVAILABLE', REFUSAL[reason], { details: { reason } });

/** A 5xx answer or a connection that dropped: the studio's llama-server died or wedged during a call. */
export const serverGone = (error: unknown): boolean => {
  if (!(error instanceof AppError) || error.code !== 'LLM_UNAVAILABLE') {
    return false;
  }
  const { kind, status } = error.details ?? {};
  return kind === 'unreachable' || (typeof status === 'number' && status >= 500);
};

/**
 * A GPU load's room, judged at its turn from a fresh reading: a load that does not fit is refused and starts
 * nothing. The caller ends the server it replaces first, so the reading is what is free without it.
 * @throws {AppError} `GPU_BUSY` with `details.reason` `no-room` when `needMb` does not fit now.
 */
export const judgeRoom = async (
  checkRoom: (needMb: number) => Promise<LlmRoomCheck>,
  desired: Desired,
  supervisor: LlmSupervisor,
  force: boolean,
): Promise<void> => {
  const needMb = needOf(desired, supervisor, force).needMb ?? 0;
  const room = await checkRoom(needMb);
  if (!room.fits) {
    throw new AppError('GPU_BUSY', 'There is no room in the GPU memory for the helper', {
      details: { reason: 'no-room', needMb, freeMb: room.freeMb },
    });
  }
};
