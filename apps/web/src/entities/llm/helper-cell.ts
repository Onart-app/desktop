import { canBeAssistant, chosenQuantOf, llmModelKeyOf, quantsOfModel } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { byNameThenSize, installedRows } from './installed-view.ts';
import { modelChoices } from './model-choices.ts';

import type { CheckLine } from './check-line.ts';
import type { LlmInstalled, LlmServerStatus, LlmSource } from '@onart/contracts';

/** One pickable row of the helper cell's list: an installed model, once whatever quants of it are here, or, with the switch on, a model the other server lists. */
export interface HelperChoice {
  /** The model (`llmModelKeyOf`: its repo, or the file's id for one placed by hand), or the other server's model id. */
  id: string;
  name: string;
  /** The quant the model runs (the row's meta), '' for the other server's models and for a file without one. */
  quant: string;
  /** The installed id a press makes the assistant's: the model's chosen quant; absent for the other server's models. */
  file?: string | undefined;
}

/** What the «Асистент» cell of the parameters panel says; a pure function of the data, so every state is one test. */
export interface HelperCell {
  /** The menu's switch «Інший сервер»: the helper's source is the other server. */
  external: boolean;
  /** The rows of the list, none of them the switch: the models that can run on this PC (switch off), or the models the server listed (switch on). */
  choices: HelperChoice[];
  /** The id that answers the helper now (an installed id, or the server's model); null when none is set. */
  value: string | null;
  /**
   * Why the helper cannot answer yet, whole («Асистент запускається», «Немає зʼєднання з сервером»): the tooltip of the cell and of ✦, which carry the state
   * with no line of their own; null at rest. */
  reason: string | null;
  /** With nothing to pick, the list's place says why in one short state; null while there are rows. */
  empty: string | null;
  /**
   * The switch is on and there is nothing to pick from the server (it does not answer, or it answered with no model): the list's place gets an
   * action row that opens the server's connection page; for a server that answered, under the note. */
  connect: boolean;
  /** The other server is the source with no model picked and nothing answering: the assistant was never set up (its words say so, not a lost connection). */
  notSetUp: boolean;
}

/** Why the active model's server is not ready, from its row's state: «Асистент запускається», «Асистент не запустився: не вистачає VRAM»; null at rest. */
function startReasonOf(
  row: { word: string | null; hint: string | undefined } | undefined,
  server: LlmServerStatus | undefined,
): string | null {
  if (row?.word === undefined || row.word === null) {
    return null;
  }
  if (server?.state !== 'failed') {
    return `${w().common.assistant} ${row.word}`;
  }
  const why = server.reason === undefined || server.reason === 'other' ? undefined : row.hint;
  return why === undefined
    ? w().web.entities.llm.helperCell.failed(w().common.assistant)
    : w().web.entities.llm.helperCell.failedWhy(
        w().common.assistant,
        `${why.charAt(0).toLowerCase()}${why.slice(1)}`,
      );
}

/** The models on this PC that can be the assistant, once each, in the list's order: the name of the first of its quants, its chosen quant as the meta and the file a press picks. */
function modelChoicesOf(
  models: readonly LlmInstalled[],
  active: string | undefined,
  quants: Readonly<Record<string, string>>,
): HelperChoice[] {
  const usable = models.filter(canBeAssistant).toSorted(byNameThenSize);
  const keys = [...new Set(usable.map(llmModelKeyOf))];
  return keys.flatMap((key) => {
    const own = quantsOfModel(usable, key);
    const chosen = chosenQuantOf(own, quants[key], active);
    return chosen === undefined
      ? []
      : [{ id: key, name: own[0]?.name ?? chosen.name, quant: chosen.quant, file: chosen.id }];
  });
}

/** The one short state of the other server's empty list: not set up, no connection, still checking, or answered with no model. */
function externalEmpty(check: CheckLine, notSetUp: boolean): string {
  if (notSetUp) {
    return w().web.entities.llm.helperCell.notSetUp;
  }
  if (check.kind === 'off') {
    return w().web.entities.llm.checkLine.noConnection;
  }
  return check.kind === 'none'
    ? w().web.entities.llm.helperCell.checking
    : w().web.entities.llm.helperCell.serverListsNone;
}

/** The `external` cell: the models the server listed (the stored one first), or the one state that says why there are none. */
function externalCell({
  check,
  listed,
  model,
}: {
  check: CheckLine;
  listed: readonly string[];
  model: string | undefined;
}): HelperCell {
  const down = check.kind === 'off';
  const choices =
    check.kind === 'ok'
      ? modelChoices(model, listed).map((id) => ({ id, name: id, quant: '' }))
      : [];
  const listsNone = check.kind === 'ok' && choices.length === 0;
  // no model picked and no server answering: the assistant was never set up, which is not a lost connection
  const notSetUp = down && model === undefined;
  return {
    external: true,
    choices,
    value: model ?? null,
    reason: notSetUp
      ? w().web.entities.llm.helperCell.notSetUp
      : down
        ? w().web.entities.llm.helperCell.noServerConnection
        : null,
    connect: down || listsNone,
    notSetUp,
    empty: choices.length > 0 ? null : externalEmpty(check, notSetUp),
  };
}

/**
 * The helper cell: the one place the helper's model is chosen. The switch «Інший сервер» is the source. Off, the list is the models on this PC, each once whatever quants of it are here
 * (its chosen quant, `chosenQuantOf` over `quants`, is the row's meta and what a press makes the assistant's), in the order of `byNameThenSize`, without sliding the active one to the top, so the menu does not move
 * under the pointer; a file that is broken, newer than the engine or no assistant cannot be picked; the value is the active file's model. On, the list is what the last connection check listed (the stored model first when the server no longer
 * lists it: `modelChoices`) and the value is the server's model; with no connection (`check` is `off`) or no answer yet the place says so and nothing can be picked, and the reason is
 * «Немає зʼєднання з сервером» for the first.
 */
export function helperCell(
  models: readonly LlmInstalled[],
  {
    source,
    active,
    server,
    check,
    listed,
    model,
    quants = {},
  }: {
    source: LlmSource;
    active: string | undefined;
    /** The quant each model runs when it departs from the studio's own pick (`llm.local.quants`). */
    quants?: Readonly<Record<string, string>> | undefined;
    server: LlmServerStatus | undefined;
    /** The connection check of the other server. */
    check: CheckLine;
    /** The model ids the last check listed. */
    listed: readonly string[];
    /** The server's model the settings store. */
    model: string | undefined;
  },
): HelperCell {
  if (source === 'external') {
    return externalCell({ check, listed, model });
  }
  const choices = modelChoicesOf(models, active, quants);
  const running = models.find((one) => one.id === active);
  return {
    external: false,
    choices,
    value: running === undefined ? (active ?? null) : llmModelKeyOf(running),
    reason: startReasonOf(
      installedRows(models, { source, active, server }).find((row) => row.active),
      server,
    ),
    empty: choices.length > 0 ? null : w().web.entities.llm.helperCell.noModels,
    connect: false,
    notSetUp: false,
  };
}
