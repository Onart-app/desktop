import { w } from '../../shared/i18n/index.ts';
import {
  actsShown,
  approxSize,
  fileNeedHint,
  fitCard,
  formatFileSize,
  hubFileSlot,
  INSTALLED_SLOT,
  NO_SLOT,
  repoDownloadWord,
  repoRunSlot,
} from '../../shared/lib/index.ts';

import { fileNameOf } from './installed-view.ts';

import type { FitCard, FitReading, SlotContext, SlotView } from '../../shared/lib/index.ts';
import type { ActiveDownload, FitTier, LlmHubFile, LlmHubRepo } from '@onart/contracts';

export type { SlotContext, SlotView } from '../../shared/lib/index.ts';

/**
 * The slot of one file (`hubFileSlot`): present → the white check; downloading → «42%» and ×; queued → «у черзі» and ×; missing → the
 * download icon «Завантажити (4,2GB)», after a failure with «не вдалося» in the word slot; a split file has none (it is listed, never
 * downloaded). A phone gets the check alone.
 */
export function fileSlot(repo: string, file: LlmHubFile, ctx: SlotContext): SlotView {
  return hubFileSlot(repo, file, file.split === true, ctx);
}

/** The slot's context of the list: the shared one (failures, device, files placed by hand) and the files of the repos on the download chain now. */
export interface ListSlotContext extends SlotContext {
  /** The word of a file of each repo on the chain (`afloatWords`), whichever quant it is. */
  afloat?: ReadonlyMap<string, string> | undefined;
}

/**
 * The word of the file of each repo that is on the download chain («42%» for the one running, else «у черзі»): a row of the list is about
 * the recommended quant, but another quant of the repo may be the one in flight.
 */
export function afloatWords(downloads: readonly ActiveDownload[]): ReadonlyMap<string, string> {
  const words = new Map<string, string>();
  for (const one of downloads) {
    if (one.catalog === 'llm') {
      // every file of a repo carries the repo's one figure (`run`)
      const word = repoDownloadWord(one.run);
      if (word !== null) {
        words.set(one.repo, word);
      }
    }
  }
  return words;
}

/**
 * The slot of a row of the list: it acts on the repo's recommended quant. A repo with no recommended quant has no button (the card
 * offers every quant); it shows the white check once some quant is here. While another quant of the repo is on the download chain the
 * row says so with its word («42%», «у черзі») and no button, as a LoRA's row does.
 */
export function repoSlot(repo: LlmHubRepo, ctx: ListSlotContext): SlotView {
  // the row says the studio's figure for the repo (`download`, else the one the downloads list carries), never one file's own percent
  return repoRunSlot(
    recommendedSlot(repo, ctx),
    repoDownloadWord(repo.download) ?? ctx.afloat?.get(repo.repo),
  );
}

/**
 * The slot of the repo's recommended quant, else the check; a repo the studio has read whose quants none is its pick for this PC says
 * «Оберіть квант» in place of the button, so the row does not look broken.
 */
function recommendedSlot(repo: LlmHubRepo, ctx: SlotContext): SlotView {
  if (repo.recommended !== undefined) {
    const slot = fileSlot(repo.repo, repo.recommended, {
      ...ctx,
      needsKey: repo.needsKey,
      keyLocked: repo.keyLocked,
    });
    return slot.action === null && repo.installed && slot.word === null ? INSTALLED_SLOT : slot;
  }
  if (repo.installed) {
    return INSTALLED_SLOT;
  }
  return (repo.quantCount ?? 0) > 0 && actsShown(ctx)
    ? { ...NO_SLOT, word: w().web.shared.lib.hubWords.pickQuant }
    : NO_SLOT;
}

/**
 * The size column of a row: the recommended quant's size; with none recommended, the smallest quant's, which the memory mark beside it also judges (the
 * row says «Оберіть квант» and the least the user can fetch); empty while the studio has not read the repo.
 */
export const rowSize = (repo: LlmHubRepo): string => {
  const shown = repo.recommended ?? repo.smallest;
  return shown === undefined ? '' : formatFileSize(shown.bytes);
};

/** A file of a card (a quant or a projector) as `c-hub-files` draws it: the decisions of the entity without its types. */
export interface CardFileRow {
  /** The file's path in the repo: the key, and what the slot emits. */
  path: string;
  /** The quant label or projector type shown instead of the path. */
  name: string;
  /** The studio's pick: the crown leads the line. */
  recommended: boolean;
  /** The memory mark of the file; a quant has it, a projector has not. */
  fit?: FitTier;
  /** The figures of the card the mark's hover shows; absent when the need or the card's memory is not known (the mark keeps its words). */
  card?: FitCard | undefined;
  /** «≈ 4,4GB» beside the mark; absent for a file that is never run. */
  need?: string;
  /** The memory tag's tooltip: what the file takes and where (`fileNeedHint`). */
  needHint?: string | undefined;
  word: string | null;
  hint: string | undefined;
  size: string;
  action: SlotView['action'];
  label: string;
  /** Why the slot's button is refused on this device (`SlotView.refused`). */
  refused?: string | undefined;
  /** The download is locked for want of a token that is not stored (`SlotView.locked`): the icon is a lock. */
  locked?: true | undefined;
  /** The file is here because the user placed it. */
  placed: boolean;
  /** A projector on disk: the labels of the installed quants that pair it (what a delete takes their vision from); absent when none does. */
  usedBy?: readonly string[] | undefined;
  /** A choice's row (`projectorRows` with a `pick`): the word in the variant column. */
  variant?: string;
  /** The row is the one that runs. */
  chosen?: boolean;
  /** A press on the row picks it. */
  pickable?: boolean;
  /** The file is not here: the row reads dim. */
  dim?: boolean;
}

/** What a quant's line and a projector's line share: the file, the studio's pick, its size and the slot's act. */
function slotRow(file: LlmHubFile, slot: SlotView): Omit<CardFileRow, 'name' | 'word'> {
  return {
    path: file.path,
    recommended: file.recommended === true,
    hint: slot.title,
    size: formatFileSize(file.bytes),
    action: slot.action,
    label: slot.label,
    refused: slot.refused,
    ...(slot.locked === true ? { locked: true as const } : {}),
    placed: slot.placed === true,
    ...(file.usedBy === undefined ? {} : { usedBy: file.usedBy }),
  };
}

/**
 * The lines of «Кванти» (the studio's order: by size, the biggest first): the label, the fit mark and the memory tag «≈ 4,4GB» (its tooltip says where it loads), the size and the slot;
 * the studio's pick leads with the crown. A split file keeps the mark and has no memory. The mark's hover is the card of two bars drawn from the file's need and `reading` (what the answer's fits were judged with).
 * With a `ctx.pick` the lines are the model's choice of the quant it runs: the quant reads in the variant column (the name's place stays empty, the path on hover), the chosen one
 * stands on the accent, a file that is not here reads dim, and a press picks one of `pick.pickable`.
 */
export function quantRows(
  repo: string,
  files: readonly LlmHubFile[],
  ctx: SlotContext & { readonly pick?: QuantPick | undefined },
  reading: FitReading,
): CardFileRow[] {
  const { pick } = ctx;
  return files.map((file) => {
    const slot = fileSlot(repo, file, ctx);
    const fit = file.fit ?? 'unknown';
    const needMb = file.split === true ? undefined : file.needMb;
    const here = file.state.state === 'present';
    return {
      ...slotRow(file, slot),
      name: pick === undefined ? file.label : '',
      fit,
      card: fitCard(fit, { needMb, ...reading }),
      ...(needMb === undefined ? {} : { need: approxSize(needMb) }),
      needHint: fileNeedHint(fit, needMb),
      word: slot.word ?? (file.split === true ? w().web.entities.llm.fileState.unsupported : null),
      ...(pick === undefined
        ? {}
        : {
            variant: file.label,
            chosen: here && file.path === pick.chosen,
            pickable: here && pick.pickable.has(file.path),
            dim: !here,
          }),
    };
  });
}

/** What makes the lines of «Кванти» a choice: the path of the quant the model runs, and the paths that are a choice (the model's quants that are here, while it has two). */
export interface QuantPick {
  readonly chosen: string | undefined;
  readonly pickable: ReadonlySet<string>;
}

/** What makes the lines of «Зір» a choice: the file name of the projector that runs now, and whether a press may pick (the PC only). */
export interface ProjectorPick {
  /** The file name of the projector the page's model runs with; none for a text-only model or a repo with no model here. */
  readonly running: string | undefined;
  readonly pickable: boolean;
}

/**
 * The lines of «Зір»: the projectors, the studio's pick with the crown. With a `pick` every line is a choice: its file name
 * reads in the name's place, its type in the variant column, the line that runs stands on the control fill and a file that is not here
 * reads dim; a press picks a file that is here.
 */
export function projectorRows(
  repo: string,
  files: readonly LlmHubFile[],
  ctx: SlotContext,
  pick?: ProjectorPick,
): CardFileRow[] {
  return files.map((file) => {
    const slot = fileSlot(repo, file, ctx);
    const here = file.state.state === 'present';
    return {
      ...slotRow(file, slot),
      name: pick === undefined ? file.label : fileNameOf(file.path),
      word: slot.word,
      ...(pick === undefined
        ? {}
        : {
            variant: file.label,
            chosen: here && fileNameOf(file.path) === pick.running,
            pickable: pick.pickable && here,
            dim: !here,
          }),
    };
  });
}
