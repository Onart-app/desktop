import { w } from '../../shared/i18n/index.ts';
import {
  modelFileKey,
  refusalData,
  refusalLine,
  refusalLineToast,
} from '../../shared/lib/index.ts';

import { KeptFileSchema, successorOf } from '@onart/contracts';

import type { RefusalWords } from '../../shared/lib/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';
import type { ActiveDownload, Deleted, KeptFile, LlmInstalled, LlmTask } from '@onart/contracts';

// The words and the pure rules of «Видалити»: why a button is disabled, what the toast says, what
// stayed, and how a refused delete or undo reads. The studio's English messages never reach the user.

/** What a delete is about: a «Моделі зображень» model (or post-processing model), an installed «Асистент» model, a «LoRA» by its catalog name, a helper model by its row id. */
export type DeleteKind = 'model' | 'llm' | 'lora' | 'helper';

/** Why the button is disabled while a queued or running job uses the model. */
const busyReason = (): string => w().web.features.modelDelete.busyReason;
/** Why the button is disabled while a file of the model is queued or downloading: the user stops it in Завантаження first. */
const downloadingReason = (): string => w().web.features.modelDelete.downloadingReason;
/** A call of the assistant that runs now: the installed «Асистент» file it runs on, and whether it reads a picture (else it writes a prompt). */
export interface HelperCall {
  readonly id: string;
  readonly reads: boolean;
}

/** What decides whether the button works now. */
export interface BlockContext {
  /** The ids of the models that a queued or running job uses. */
  busyModels: ReadonlySet<string>;
  /** The catalog names of the LoRAs that a queued or running job applies (`settled.loras`). */
  busyLoras?: ReadonlySet<string> | undefined;
  /** The ids (as the delete names them) of the models with a file queued or downloading, per kind. */
  downloading?: Readonly<Partial<Record<DeleteKind, ReadonlySet<string>>>> | undefined;
  /** The call of the assistant that runs now: the file it runs on cannot go until it ends. */
  helperCall?: HelperCall | undefined;
}

/** Whether a task of the GPU lane is a call of the assistant that holds the lane now (a waiting call, a `load` and a call that has answered are not). */
export const runsHelperCall = (task: Pick<LlmTask, 'kind' | 'state'>): boolean =>
  task.kind !== 'load' && task.state === 'running';

/**
 * The call of the assistant that holds the GPU lane now, on the file `running` the server runs; undefined with no such call or no file.
 * `tasks` is the lane's list (`system.status` `queue.llm`).
 */
export function helperCallOf(
  tasks: readonly Pick<LlmTask, 'kind' | 'state'>[],
  running: string | undefined,
): HelperCall | undefined {
  const call = tasks.find(runsHelperCall);
  return call === undefined || running === undefined
    ? undefined
    : { id: running, reads: call.kind === 'describe' };
}

/** Why the file a call of the assistant runs on cannot go: what the assistant is doing, as the panel's helper square says it. */
const helperBusyReason = (call: HelperCall): string => {
  const words = w().web.widgets.cParamsPanel.helper;
  return call.reads ? words.reads : words.writes;
};

/**
 * The reason a model's «Видалити» is disabled, as the tooltip words it, or null when it works. The studio checks again at the call (a job
 * the page has not read yet is refused there).
 */
export function deleteBlock(kind: DeleteKind, id: string, ctx: BlockContext): string | null {
  if (ctx.downloading?.[kind]?.has(id) === true) {
    return downloadingReason();
  }
  if (kind === 'llm' && ctx.helperCall?.id === id) {
    return helperBusyReason(ctx.helperCall);
  }
  if (kind === 'model' && ctx.busyModels.has(id)) {
    return busyReason();
  }
  if (kind === 'lora' && ctx.busyLoras?.has(id) === true) {
    return busyReason();
  }
  return null;
}

/**
 * What deleting a quant does to its model's choice: the quant that becomes chosen (`to`, its label), the assistant left with no model
 * (`none`), or nothing worth saying (`null`: another quant than the chosen one, or the last one of a model that is not the assistant's).
 */
export type QuantFate = { readonly to: string } | 'none' | null;

/**
 * The fate of deleting the quants `gone` of a model whose installed quants are `quants`: its chosen one (`chosen`) moves to the nearest smaller
 * that stays, else the nearest larger (the studio's own rule, `successorOf`); with none left, the assistant's model (`assistant`) leaves it
 * with none.
 */
export function quantFate(
  quants: readonly LlmInstalled[],
  chosen: LlmInstalled | undefined,
  gone: ReadonlySet<string>,
  assistant: boolean,
): QuantFate {
  if (chosen === undefined || !gone.has(chosen.id)) {
    return null;
  }
  const next = successorOf(
    chosen,
    quants.filter((one) => !gone.has(one.id)),
  );
  return next !== undefined ? { to: next.quant } : assistant ? 'none' : null;
}

/** The trash's tooltip when the press does more than delete: «Видалити · обраним стане Q4_K_M», «Видалити · асистент залишиться без моделі». */
export function fateHint(fate: QuantFate): string | undefined {
  const words = w().web.features.modelDelete;
  return fate === null
    ? undefined
    : `${w().common.delete} · ${fate === 'none' ? words.assistantLeftEmpty : words.becomesChosen(fate.to)}`;
}

/** The toast after such a delete: «Квант видалено | Обрано Q4_K_M», «Модель видалено | Асистент без моделі»; undefined: the delete's own words. */
export function fateToast(fate: QuantFate): string | undefined {
  const words = w().web.features.modelDelete;
  return fate === null
    ? undefined
    : fate === 'none'
      ? `${words.modelDeleted} | ${words.assistantEmpty}`
      : `${words.quantDeleted} | ${words.nowChosen(fate.to)}`;
}

/** What a delete's toast says: its words, or the failure's when the delete went but a choice stayed on its file (the toast then also stays in «Сповіщення»). */
export type DeleteSaid = string | { readonly failure: string };

/**
 * What the toast of the deletes `done` says: the failure when a choice stayed on a deleted file (`Deleted.choiceStuck`), the delete's own
 * words, then that the choice was not changed; else the words the caller gave (`text`, a quant's moved choice), else the delete's own with
 * what stayed (`note`, a model's only).
 */
export function deleteSaid(
  kind: DeleteKind,
  options: { readonly file?: boolean; readonly text?: string },
  done: readonly Deleted[],
  note: KeptNote | null,
): DeleteSaid {
  const own = deletedText(options.file === true ? 'file' : kind, [
    ...new Set(done.flatMap((one) => one.profiles)),
  ]);
  if (done.some((one) => one.choiceStuck === true)) {
    return { failure: `${own} | ${w().web.features.modelDelete.choiceStuck}` };
  }
  return options.text ?? withKept(own, kind === 'model' ? note : null);
}

/**
 * The reason one file's «Видалити» (a row of «Файли») is disabled: that file is queued or downloading (`files`: the keys `target/role/variant` of the model files on the chain), else
 * a job that uses its model while the file is one the job loads (`loaded`: the variant its role runs; another quant of the same role is not needed by the job). Another file of the model on the
 * chain does not block it; the studio judges the exact files again at the call.
 */
export function deleteFileBlock(
  model: string,
  key: string,
  ctx: BlockContext & { files: ReadonlySet<string> },
  loaded = true,
): string | null {
  if (ctx.files.has(key)) {
    return downloadingReason();
  }
  return loaded ? deleteBlock('model', model, { ...ctx, downloading: undefined }) : null;
}

/** The keys (`target/role/variant`) of the «Моделі зображень» files queued or downloading. */
export function downloadingFileKeys(files: readonly ActiveDownload[]): Set<string> {
  const keys = new Set<string>();
  for (const file of files) {
    if (file.catalog === 'models') {
      keys.add(modelFileKey(file.target, file.role, file.variant));
    }
  }
  return keys;
}

/** «Видалити» as the last, red row of a context menu; disabled, with its reason as the row's meta and tooltip, while `block` says so. */
export const deleteMenuEntry = (block: string | null): MenuEntry => ({
  value: 'delete',
  label: w().common.delete,
  icon: 'trash',
  danger: true,
  ...(block === null ? {} : { disabled: true, meta: block, hint: block }),
});

/** The toast of a delete: «Модель видалено», «LoRA видалено», «Файл видалено» (one file of «Файли»), and «LoRA видалено | у 2 профілях» when profiles name it. */
export function deletedText(kind: DeleteKind | 'file', profiles: readonly string[]): string {
  const words = w().web.features.modelDelete;
  const base =
    kind === 'lora' ? words.loraDeleted : kind === 'file' ? words.fileDeleted : words.modelDeleted;
  return profiles.length === 0 ? base : words.deletedFromProfiles(base, profiles.length);
}

/** The toast of a model's delete with what stayed for another model said after it: «Файл видалено | Залишено 2 спільні файли: FLUX.1 schnell». */
export const withKept = (text: string, note: KeptNote | null): string =>
  note === null ? text : `${text} | ${note.text}`;

/** The line of what stayed because another model needs it, with the whole list for its hover. */
export interface KeptNote {
  /** «Залишено 2 спільні файли: FLUX.1 schnell»: how many files stayed and the models that need them. */
  text: string;
  /** Every shared file with its users, one per line; always set, so the hover names the files the line only counts. */
  title: string;
}

/** The first of the models, with «+N» when more are named. */
const firstOf = (users: readonly string[]): string =>
  users.length > 1 ? `${users[0] ?? ''} +${String(users.length - 1)}` : (users[0] ?? '');

/**
 * What stayed because another model needs it, said once: the count of shared files and the model that holds them; the
 * files by name in the hover. A file that stayed for another reason (not the studio's, a read-only root) is not said. Null when
 * nothing shared stayed.
 */
export function keptNote(kept: readonly KeptFile[]): KeptNote | null {
  const shared = kept.filter((file) => file.why === 'shared');
  if (shared.length === 0) {
    return null;
  }
  const users = [...new Set(shared.flatMap((file) => file.by))];
  return {
    text: w().web.features.modelDelete.keptShared(shared.length, firstOf(users)),
    title: shared.map((file) => `${file.name}: ${file.by.join(', ')}`).join('\n'),
  };
}

/** What stayed over several deletes (one repo's quants): the files by name, the users of a file joined. */
export function mergeKept(deleted: readonly Pick<Deleted, 'kept'>[]): KeptFile[] {
  const byName = new Map<string, KeptFile>();
  for (const one of deleted) {
    for (const file of one.kept) {
      const seen = byName.get(file.name);
      byName.set(
        file.name,
        seen === undefined ? file : { ...file, by: [...new Set([...seen.by, ...file.by])] },
      );
    }
  }
  return [...byName.values()];
}

/** Why a delete is refused, by the `CONFLICT`'s typed reason (the `busy` of a LoRA a job names reads as the disabled button does). */
const deleteWords = (): RefusalWords => {
  const words = w().web.features.modelDelete;
  return {
    codes: { NOT_FOUND: words.modelGone },
    reasons: {
      busy: busyReason(),
      downloading: downloadingReason(),
      'nothing-to-delete': words.nothingToDelete,
      'in-use': words.fileInUse,
      'recycle-too-big': words.recycleTooBig,
      'recycle-off': words.recycleOff,
    },
  };
};

/** Why an undo is refused: the hold is over (the files are gone for good) or the place is taken again. */
const undoWords = (): RefusalWords => {
  const words = w().web.features.modelDelete;
  return {
    codes: { NOT_FOUND: words.undoExpired },
    reasons: { occupied: words.placeTaken, 'in-use': words.fileInUse },
  };
};

/** The shared files a refused delete says it kept (`nothing-to-delete` carries `kept`), or none. */
export function keptOfRefusal(error: unknown): KeptFile[] {
  const data = refusalData(error);
  const kept: unknown =
    typeof data === 'object' && data !== null && 'kept' in data ? data.kept : null;
  const parsed = KeptFileSchema.array().safeParse(kept);
  return parsed.success ? parsed.data.filter((file) => file.why === 'shared') : [];
}

/** The toast of a refused delete: «Іде генерація», «Завантажується», «Нічого видаляти», else «Бекенд не відповідає». */
export const deleteRefusalText = (error: unknown): string => refusalLine(error, deleteWords());

/** {@link deleteRefusalText} as a toast: the refusals it words only answer the press, anything else is a failure. */
const deleteRefusalToast = (error: unknown) => refusalLineToast(error, deleteWords());

/** The toast of a refused delete, with what another model keeps when that is why: a model's page has no other place to say it. */
export function refusedToast(error: unknown, note: KeptNote | null) {
  const toast = deleteRefusalToast(error);
  return { ...toast, text: withKept(toast.text, note) };
}

/** The toast of a refused undo. */
export const undoRefusalText = (error: unknown): string => refusalLine(error, undoWords());

/** The models with a file queued or downloading, named as each delete names them: a «Моделі зображень» id, an «Асистент» installed id, a LoRA catalog name, a helper model's row id. */
export function downloadingIds(
  files: readonly ActiveDownload[],
): Record<DeleteKind, ReadonlySet<string>> {
  const ids = {
    model: new Set<string>(),
    llm: new Set<string>(),
    lora: new Set<string>(),
    helper: new Set<string>(),
  };
  for (const file of files) {
    if (file.catalog === 'models') {
      ids.model.add(file.target);
    } else if (file.catalog === 'helpers') {
      ids.helper.add(file.id);
    } else {
      ids[file.catalog === 'llm' ? 'llm' : 'lora'].add(file.name);
    }
  }
  return ids;
}

/**
 * What a forced delete broke, said once like what stayed: the quants left without their vision file («Без зору: model-Q4.gguf +1», `what` `vision`) or the models
 * left without a shared file («Без файлу: FLUX.1 dev +1», `file`); null when none lost anything.
 */
export function brokenNote(
  broken: readonly string[],
  what: 'vision' | 'file' = 'vision',
): KeptNote | null {
  const models = [...new Set(broken)];
  const words = w().web.features.modelDelete;
  return models.length === 0
    ? null
    : {
        text: (what === 'vision' ? words.withoutVision : words.withoutFile)(firstOf(models)),
        title: models.join('\n'),
      };
}
