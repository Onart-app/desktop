import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { recordAct, swapFlips } from '../../shared/lib/index.ts';
import { useApplyParams } from './apply-params.ts';
import { quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { fillLabel } from './fill-label.ts';
import { writeFill } from './fill-write.ts';
import { snapshotParams } from './frame-params.ts';
import { loraStem } from './loras.ts';
import { currentSize } from './size.ts';

import type { FrameParamsValues } from './apply-params.ts';
import type { Composer } from './composer.ts';
import type { DraftWrite } from './draft-store.ts';
import type { Size } from './size.ts';
import type { FrameId, UiFill, UiResult } from '@onart/contracts';

/** The fields of the panel one fill may change, and so the ones its history row puts back. */
const FILL_KEYS = [
  'modelId',
  'profileKey',
  'prompt',
  'negative',
  'negativeOn',
  'style',
  'transparent',
  'refs',
  'base',
  'baseApplied',
  'startImage',
  'strength',
  'mask',
  'loras',
  'aspect',
  'size',
  'sizeLocked',
  'sizeRatio',
  'sizeBase',
  'sizeLong',
  'ratioPicked',
  'count',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'params',
  'seed',
  'seedFixed',
] as const;

type Draft = ReturnType<typeof useDraftStore>;

/** The size the panel holds now however it was set (an exact size, a «Розмір» or a ratio tile); null for a model with no size of its own. */
function heldSize(composer: Composer, draft: Draft): Size | null {
  const limits = composer.info.value?.limits;
  return limits === undefined
    ? null
    : currentSize(draft.sizeState(), {
        limits,
        longSide: composer.choice.value?.base.longSide ?? 0,
      });
}

/** The panel in short, for an agent: what it would send now, the size included. */
export function panelSummary(composer: Composer, draft: Draft): Record<string, unknown> {
  const shown = heldSize(composer, draft);
  return {
    model: draft.modelId,
    profile: draft.profileKey,
    prompt: draft.prompt.slice(0, 300),
    ...(draft.negativeOn ? { negative: draft.negative.slice(0, 300) } : {}),
    aspect: draft.aspect,
    ...(shown === null ? {} : { width: shown.width, height: shown.height }),
    count: draft.count,
    ...(draft.seedFixed ? { seed: draft.seed } : {}),
    steps: draft.steps,
    cfg: draft.cfg,
    loras: draft.loras.map((lora) => `${lora.name}:${String(lora.strength)}`),
    refs: draft.refs.map((ref) => ref.id),
    base: draft.base,
  };
}

/** The answer of a fill that stood: the panel in short, and the LoRAs it holds that the catalog lacks. */
function filled(composer: Composer, draft: Draft, warnings: readonly string[]): UiResult {
  return {
    done: true,
    result: { panel: panelSummary(composer, draft), ...(warnings.length > 0 && { warnings }) },
  };
}

const refused = (reason: NonNullable<UiResult['reason']>, why: string): UiResult => ({
  done: false,
  reason,
  result: { why },
});

/**
 * An agent's `window fill`: puts the given fields into the open panel through the panel's own doors (see `writeFill`) and
 * records the whole fill as one row of the action history (no toast), so «Скасувати» takes it back whole. A field the model cannot take
 * refuses the fill and leaves the panel as it was. `composer` is the panel's.
 */
export function useFillPanel(composer: Composer) {
  const draft = useDraftStore();
  const { frameParamsOf } = useApplyParams(composer);
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();

  /** Reads the frame a fill takes its parameters from; a result when it cannot. */
  async function takeFrom(
    from: FrameId,
  ): Promise<{ taken: FrameParamsValues } | { failed: UiResult }> {
    try {
      const found = await frameParamsOf(from);
      if (found === null) {
        return { failed: refused('refused', 'the model list is not in yet') };
      }
      return found === undefined
        ? { failed: refused('refused', `${from} has no parameters to take`) }
        : { taken: found };
    } catch {
      // the studio refused the read (no such frame, or one an agent may not reach): the agent is told it is not there
      return { failed: refused('not-found', `no frame ${from}`) };
    }
  }

  /**
   * The LoRAs of a fill that are not in the model's catalog, as warnings: the panel keeps them (a file may arrive), a request with
   * them would fail. None when the catalog cannot be read.
   */
  async function missingLoras(input: UiFill): Promise<string[]> {
    const model = composer.info.value?.id;
    if (input.loras === undefined || input.loras.length === 0 || model === undefined) {
      return [];
    }
    try {
      const catalog = await queryClient.query(orpc.loras.list.queryOptions({ input: { model } }));
      const known = (name: string): boolean =>
        catalog.some(
          (entry) =>
            entry.name === name ||
            entry.label.toLowerCase() === name.toLowerCase() ||
            loraStem(entry.name).toLowerCase() === loraStem(name).toLowerCase(),
        );
      return input.loras
        .filter((lora) => !known(lora.name))
        .map((lora) => `no LoRA ${lora.name} for ${model}; see onart loras`);
    } catch {
      // the catalog could not be read: the fill stands without a verdict on its LoRAs
      return [];
    }
  }

  /** What `window fill` does; see {@link useFillPanel}. */
  async function fill(input: UiFill): Promise<UiResult> {
    if (Object.keys(input).length === 0) {
      return refused('refused', 'nothing to fill');
    }
    const from = input.from ?? input.refine;
    const found = from === undefined ? undefined : await takeFrom(from);
    if (found !== undefined && 'failed' in found) {
      return found.failed;
    }
    const before = snapshotParams(draft, FILL_KEYS);
    const failure = quiet(() => writeFill(composer, draft, input, found?.taken));
    if (failure !== null) {
      quiet(() => {
        draft.assign(before);
      });
      return refused('refused', failure);
    }
    recordAct({
      label: fillLabel(input),
      mark: 'prompt',
      ...swapFlips<DraftWrite>(before, {
        read: () => snapshotParams(draft, FILL_KEYS),
        write: (values) => {
          quiet(() => {
            draft.assign(values);
          });
        },
      }),
    });
    return filled(composer, draft, await missingLoras(input));
  }

  return { fill };
}
