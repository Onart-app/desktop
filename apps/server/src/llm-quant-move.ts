import {
  canBeAssistant,
  chosenQuantOf,
  llmModelKeyOf,
  quantsOfModel,
  storedQuantOf,
  successorOf,
} from '@onart/contracts';

import type { SettingsStore } from './settings.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { LlmInstalled, LlmServerStatus } from '@onart/contracts';
import type { ChoiceMove, InventoryFile } from '@onart/core';

// The delete of an «LLM» quant moves the choices that name it: the model's chosen quant goes to the nearest smaller one that stays (else
// the nearest larger), the assistant's file goes with it, and the last quant leaves both empty. Its undo puts back what nobody changed since.

/** The `llm.local` choices a delete moves: the assistant's file and the stored pick of each model it touches (absent: none). */
interface QuantChoice {
  readonly active: string | undefined;
  readonly quants: Readonly<Record<string, string | undefined>>;
}

/** Where a model's choice goes when the files `gone` leave: the quant it runs then (`undefined`: none stays) and whether it moved. */
function nextOf(
  own: readonly LlmInstalled[],
  gone: ReadonlySet<string>,
  now: QuantChoice,
  model: string,
): { next: LlmInstalled | undefined; moved: boolean } {
  const chosen = chosenQuantOf(own, now.quants[model], now.active);
  const moved = chosen !== undefined && gone.has(chosen.id);
  const stay = own.filter((one) => !gone.has(one.id));
  return { next: moved ? successorOf(chosen, stay) : chosen, moved };
}

/**
 * The choices after the installed ids `gone` leave, `installed` read before they did: for each model a gone file is a quant of, its chosen
 * quant moves on when it is gone, and the assistant's file follows its model's choice when it is gone (none when no quant that can be the
 * assistant stays). Only the keys that change are named; `undefined` when none does.
 */
function choiceAfter(
  installed: readonly LlmInstalled[],
  gone: ReadonlySet<string>,
  now: QuantChoice,
): QuantChoice | undefined {
  let active = now.active;
  const quants: Record<string, string | undefined> = {};
  const models = new Set(installed.filter((one) => gone.has(one.id)).map(llmModelKeyOf));
  for (const model of models) {
    const own = quantsOfModel(installed, model);
    const { next, moved } = nextOf(own, gone, now, model);
    if (
      now.active !== undefined &&
      gone.has(now.active) &&
      own.some((one) => one.id === now.active)
    ) {
      active = next !== undefined && canBeAssistant(next) ? next.id : undefined;
    }
    const stored =
      next === undefined
        ? undefined
        : storedQuantOf(
            own.filter((one) => !gone.has(one.id)),
            next.id,
          );
    if (moved && stored !== now.quants[model]) {
      quants[model] = stored;
    }
  }
  return active === now.active && Object.keys(quants).length === 0 ? undefined : { active, quants };
}

/** The `llm.local` patch that writes `to` over the keys it names (`''` and `null` forget). */
const localPatch = (
  to: { active?: string | undefined; quants: Record<string, string | undefined> },
  withActive: boolean,
) => ({
  llm: {
    local: {
      ...(withActive ? { active: to.active ?? '' } : {}),
      ...(Object.keys(to.quants).length === 0
        ? {}
        : {
            quants: Object.fromEntries(
              Object.entries(to.quants).map(([model, id]) => [model, id ?? null]),
            ),
          }),
    },
  },
});

/** What a choice move is built from: the settings in force and their one writer, and the runtime that lists the installed models. */
export interface QuantMoveContext {
  readonly settings: Pick<SettingsStore, 'config' | 'set'>;
  readonly llm: Pick<WiredLlm, 'runtime'>;
}

/** The choices now in force, as {@link choiceAfter} reads them. */
const choiceNow = (context: QuantMoveContext): QuantChoice => {
  const { active, quants } = context.settings.config().llm.local;
  return { active, quants };
};

/**
 * The move of the choices that name a file of `files` (an «LLM» delete): read now, before the files leave; `apply` writes it once they are
 * held, `undo` puts back each key still holding what the move wrote (one he changed since stays his). `undefined` when no choice names
 * a file that goes.
 */
export async function quantMove(
  context: QuantMoveContext,
  files: readonly InventoryFile[],
): Promise<ChoiceMove | undefined> {
  const gone = new Set(files.filter((file) => file.kind === 'llm').map((file) => file.name));
  if (gone.size === 0) {
    return undefined;
  }
  const before = choiceNow(context);
  const after = choiceAfter((await context.llm.runtime.installed()).models, gone, before);
  if (after === undefined) {
    return undefined;
  }
  const activeMoves = after.active !== before.active;
  return {
    apply: async () => {
      await context.settings.set(localPatch(after, activeMoves));
    },
    undo: async () => {
      const now = choiceNow(context);
      const quants = Object.fromEntries(
        Object.keys(after.quants)
          .filter((model) => now.quants[model] === after.quants[model])
          .map((model) => [model, before.quants[model]]),
      );
      const active = activeMoves && now.active === after.active;
      if (active || Object.keys(quants).length > 0) {
        await context.settings.set(localPatch({ active: before.active, quants }, active));
      }
    },
  };
}

/** The server states in which llama-server holds (or is about to hold) its model file open. */
const HOLDING: ReadonlySet<LlmServerStatus['state']> = new Set(['waiting', 'starting', 'ready']);

/**
 * Ends the studio's llama-server when it runs (or starts) on a file of `files`, so the delete can move it; the unload refuses `CONFLICT`
 * while a call runs on it, which the delete says as `busy`. A server on another file is left alone.
 */
export async function releaseQuant(
  llm: Pick<WiredLlm, 'runtime'>,
  files: readonly InventoryFile[],
): Promise<void> {
  const { model, state } = llm.runtime.status();
  if (
    model !== undefined &&
    HOLDING.has(state) &&
    files.some((file) => file.kind === 'llm' && file.name === model)
  ) {
    await llm.runtime.unload();
  }
}
