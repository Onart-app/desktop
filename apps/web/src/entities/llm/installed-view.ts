import { canBeAssistant, downloadedByStudio } from '@onart/contracts';

import { f, w } from '../../shared/i18n/index.ts';

import { formatFileSize } from '../../shared/lib/index.ts';
import { serverName } from '../../shared/ui/index.ts';
import { startFailureWord } from './failures.ts';
import { notAssistantWord } from './hub-view.ts';
import { contextWord, formatNeed } from './size.ts';

import type { LlmInstalled, LlmServerStatus, LlmSource } from '@onart/contracts';

/** What the installed models' list (the catalog under the toggle «Лише встановлені») says about one row; a pure function of the data, so every state is one test. */
export interface InstalledRow {
  /** The installed id. */
  id: string;
  name: string;
  /** The tertiary facts line; the first `marks` read in the secondary tone. */
  facts: string[];
  marks: number;
  /** The size column: model + projector, empty for the external server. */
  size: string;
  /** The check: this row answers the helper now. */
  active: boolean;
  /** The row cannot be picked: the file is damaged, needs a newer engine, or is no assistant. */
  broken: boolean;
  /** The active row's server state in one word («запускається», «чекає GPU», «не запустилася»), else null. */
  word: string | null;
  /** The word's hover: why a start failed. */
  hint: string | undefined;
  /** What the trailing slot does: `tune` opens the card on «Параметри»; `restart` is «Спробувати знову» on a failed start. */
  trailing: 'tune' | 'restart';
  /** The studio downloaded this file (the contract's `downloadedByStudio`): the only kind its menu offers «Видалити» for; a hand-placed one has none. */
  downloaded: boolean;
}

/** The one word of a server state that is not at rest («запускається», «чекає GPU», «не запустилася»), else null. */
function stateWord(state: LlmServerStatus['state'] | undefined): string | null {
  return state === 'failed'
    ? w().web.entities.llm.installed.state.failed
    : state === 'starting'
      ? w().web.entities.llm.installed.state.starting
      : state === 'waiting'
        ? w().web.entities.llm.installed.state.waiting
        : null;
}

/** The model and its projector, as the size column adds them. */
const totalBytes = (model: LlmInstalled): number => model.bytes + (model.projector?.bytes ?? 0);

/** The order of two installed models wherever they are listed: by name, then by size, the biggest first (two quants of one model). */
export const byNameThenSize = (a: LlmInstalled, b: LlmInstalled): number =>
  f().collator.compare(a.name, b.name) || totalBytes(b) - totalBytes(a);

/** What keeps a model from being the assistant, in words: «пошкоджено», «Потрібне оновлення рушія», «Не асистент: …». */
const unusableMarks = (model: LlmInstalled): string[] => [
  ...(model.broken === true ? [w().web.entities.llm.installed.broken] : []),
  ...(model.needsNewerEngine === true ? [w().web.shared.lib.hubWords.needsEngineMark] : []),
  ...(model.notAssistant === undefined ? [] : [notAssistantWord(model.notAssistant)]),
];

/**
 * The facts of an installed model's row: the quant, «зір», the context («8k»), «змінено» when a
 * parameter departs from the recommended (no «не перевірено»: no model is verified one by one), «покладено вручну» (no
 * origin) and «пошкоджено» (the header is unreadable; it leads, as a mark).
 */
export function installedFacts(model: LlmInstalled): { parts: string[]; marks: number } {
  const marks = unusableMarks(model);
  const parts = [
    ...marks,
    ...(model.quant === '' ? [] : [model.quant]),
    ...(model.vision ? [w().web.entities.llm.hub.vision] : []),
    contextWord(model.effective.context),
    ...(Object.keys(model.overrides).length > 0 ? [w().web.entities.llm.installed.changed] : []),
    ...(model.origin === undefined ? [w().web.shared.lib.hubWords.placedByHand] : []),
  ];
  return { parts, marks: marks.length };
}

/**
 * The installed models' rows (the toggle «Лише встановлені»): one per runnable file, the active one first (when the source is the studio's own;
 * the section freezes the resulting order across a pick so a row does not slide under the pointer), then by name, then by size, the biggest first. The active row carries the server's state as a word.
 */
export function installedRows(
  models: readonly LlmInstalled[],
  {
    source,
    active,
    server,
  }: {
    source: LlmSource;
    active: string | undefined;
    server: LlmServerStatus | undefined;
  },
): InstalledRow[] {
  const activeId = source === 'studio' ? active : undefined;
  return models
    .toSorted(
      (a, b) => Number(b.id === activeId) - Number(a.id === activeId) || byNameThenSize(a, b),
    )
    .map((model) => {
      const isActive = model.id === activeId;
      const state = isActive ? server?.state : undefined;
      const { parts, marks } = installedFacts(model);
      const failed = state === 'failed';
      return {
        id: model.id,
        name: model.name,
        facts: parts,
        marks,
        size: formatFileSize(totalBytes(model)),
        active: isActive,
        broken: !canBeAssistant(model),
        word: stateWord(state),
        hint: failed ? startFailureWord(server?.reason) : undefined,
        trailing: failed ? 'restart' : 'tune',
        downloaded: isDownloaded(model),
      };
    });
}

/**
 * The installed models of the repo `repo`, the biggest first (the order a page lists two quants of one model): those that came from it (their `origin`) and those the hub names as its quants
 * (`here`, the ids `LlmHubRepo.here` gives: a file placed by hand with a quant's hash has no origin). One answer for the card, its menu and the page, so «on this PC» is said once.
 */
export const modelsOf = (
  models: readonly LlmInstalled[],
  repo: string,
  here: readonly string[] = [],
): LlmInstalled[] =>
  models
    .filter((model) => model.origin?.repo === repo || here.includes(model.id))
    .toSorted((a, b) => totalBytes(b) - totalBytes(a));

/** The studio downloaded this model's file (the contract's `downloadedByStudio`): the only kind it deletes; a hand-placed one stays the user's. */
export const isDownloaded = (model: LlmInstalled): boolean =>
  downloadedByStudio({
    readOnly: model.readOnly,
    originRepo: model.origin?.repo,
    place: model.id,
  });

/** The status line of the installed models as `c-facts` parts, and whether it is a failure (`role="alert"`, the secondary tone). */
export interface StatusLine {
  parts: string[];
  alert: boolean;
}

/** «Не запустилася | Не вистачає VRAM»; a start that failed without a reason says «Не запустилася» once. */
function failedLine(reason: LlmServerStatus['reason']): StatusLine {
  const why = startFailureWord(reason);
  return {
    parts: why === startFailureWord('other') ? [why] : [startFailureWord('other'), why],
    alert: true,
  };
}

/** What a studio that cannot run its own server says: the one other failure that is no start's. */
const noEngine = (): StatusLine => ({
  parts: [w().web.entities.llm.installed.noEngine],
  alert: true,
});

/** No failure to say: the catalog's status line keeps to the list. */
const QUIET: StatusLine = { parts: [], alert: false };

/**
 * What the catalog's status line says of the assistant: a failure only — «Не запустилася | Не вистачає VRAM» (with «Спробувати знову» at the line's end), «Немає llama.cpp», or, with
 * another server, «Інший сервер | Немає зʼєднання». The model that is chosen, its quant and where it runs are not said here (the parameters panel's cell chooses it), nor is a start
 * that is going well: the server button's dot says the other server answers.
 */
export function statusLine({
  source,
  server,
  external,
}: {
  source: LlmSource;
  server: LlmServerStatus | undefined;
  /** Whether the connection check of the other server failed, and its words («Немає зʼєднання»). */
  external: { text: string; off: boolean };
}): StatusLine {
  if (source === 'external') {
    return external.off ? { parts: [serverName(), external.text], alert: true } : QUIET;
  }
  if (server?.state === 'failed') {
    return failedLine(server.reason);
  }
  return server?.state === 'no-engine' ? noEngine() : QUIET;
}

/**
 * What the installed card's «Огляд» says beyond its two lines (the quant, «зір», the architecture and the context are the card's tags, the size the status row's, how it runs the mark's): where the file came from, and
 * «≈ 4,4GB VRAM» for the context set now.
 */
export function overviewFacts(model: LlmInstalled): string[] {
  return [
    model.origin === undefined
      ? w().web.shared.lib.hubWords.placedByHand
      : w().web.entities.llm.installed.fromHub,
    ...(model.broken === true ? [] : [formatNeed(model.needMb)]),
  ];
}

/** The file name of an installed id (the last segment of its path under the `llm` folder). */
export const fileNameOf = (id: string): string => id.split(/[\\/]/).at(-1) ?? id;
