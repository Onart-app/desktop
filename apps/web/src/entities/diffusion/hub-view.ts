import { w } from '../../shared/i18n/index.ts';
import {
  approxSize,
  compactCount,
  fileNeedHint,
  fitCard,
  fitReading,
  formatGb,
} from '../../shared/lib/index.ts';
import { fitMark } from '../../shared/ui/index.ts';
import { causeWord } from './cause-words.ts';
import { ownerFacts } from './facts.ts';
import { GENERIC, genericName } from './local-view.ts';
import { ADULT_MARK, lockedMark, refusalMark } from './marks.ts';

import type {
  DiffusionDetail,
  DiffusionEntry,
  DiffusionHub,
  DiffusionHubFile,
} from '@onart/contracts';
import type { FitCard } from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogStats, HeadMark, HubFileRow } from '../../shared/ui/index.ts';

// How a row of a Hugging Face repo and its page read: the marks, the tags, the slot and the file lines. The words of the verdict itself
// (the reasons) come from the studio; here is only what a card draws of them.

/** The name of the family a repo's file runs on: its entry's, «типовий граф» on the generic graph, nothing while the file is not read as a model. */
export function hubFamilyName(hub: DiffusionHub): string | undefined {
  if (hub.family !== undefined) {
    return hub.family === GENERIC ? genericName() : (hub.labels?.[hub.family] ?? hub.family);
  }
  return hub.state === 'runs' ? genericName() : undefined;
}

/** The likes and downloads of a repo's first line. */
export const hubStats = (hub: DiffusionHub): CatalogStats => ({
  likes: compactCount(hub.likes),
  downloads: compactCount(hub.downloads),
});

/**
 * The marks of a repo's row: why it cannot run (its reason is the tooltip; a family to choose is the orange question, an engine to update its own
 * mark), or how it fits this PC (no «не перевірено»: that mark is on his own files only); a repo that waits for a token says so; 18+ closes the line.
 */
export function hubMarks(
  entry: DiffusionEntry,
  hub: DiffusionHub,
  fit: { text: string | undefined; card: FitCard | undefined },
): HeadMark[] {
  const adult = hub.adult === true ? [ADULT_MARK] : [];
  if (hub.state === 'gated') {
    return [lockedMark(), ...adult];
  }
  if (entry.unbuilt !== undefined) {
    const kind = hub.refusal === 'engine' ? 'engine' : hub.state === 'choose' ? 'unread' : 'quiet';
    return [refusalMark(kind, causeWord(entry.cause)), ...adult];
  }
  return hub.state === 'runs' ? [...fitMark(entry.fit, fit.text, fit.card), ...adult] : adult;
}

/**
 * The tags of a repo's row, in the slots of the list: the family its file runs on, the owner, the licence its card names, the release date and the modes of
 * the family's graph. A repo that cannot run has its owner, licence and date alone.
 */
export function hubFacts(
  entry: DiffusionEntry,
  hub: DiffusionHub,
  modes: readonly CatalogFact[],
): CatalogFact[] {
  const family = hubFamilyName(hub);
  return [
    ...(family === undefined || hub.state !== 'runs'
      ? []
      : [
          {
            icon: 'model-diffusion',
            text: family,
            hint: w().web.entities.diffusion.row.family(family, undefined),
            slot: 1,
          } as const,
        ]),
    ...ownerFacts(entry),
    ...modes,
  ];
}

/** What a file line's word and tooltip say: the reason a file does not run (its family is not read, a part of a model, a format), or that its header is not read yet. */
function wordOf(file: DiffusionHubFile): { word: string | null; hint: string | undefined } {
  const t = w().web.entities.diffusion.hub;
  if (file.reason !== undefined) {
    const reason = causeWord(file.cause);
    return { word: reason, hint: reason };
  }
  return file.state === 'pending'
    ? { word: t.unread, hint: t.unreadHint }
    : { word: null, hint: undefined };
}

/**
 * The file lines of a repo's page: each model file with its size and, when it runs, how it fits this PC and what it takes (the set's own: its parts included);
 * a file that does not run says why. The file the row's size and memory are judged by is marked when
 * another runs too.
 */
export function hubFileRows(detail: DiffusionDetail): HubFileRow[] {
  const t = w().web.entities.diffusion.hub;
  const files = detail.hubFiles ?? [];
  const reading = fitReading(detail);
  const several = files.filter((file) => file.state === 'runs').length > 1;
  return files.map((file) => {
    const { word, hint } = wordOf(file);
    const card =
      file.fit === undefined ? undefined : fitCard(file.fit, { needMb: file.needMb, ...reading });
    return {
      path: file.path,
      word: several && file.chosen === true ? t.forCard : word,
      hint: several && file.chosen === true ? t.forCardHint : hint,
      size: formatGb(file.bytes),
      action: null,
      label: '',
      title: file.path,
      ...(file.fit === undefined ? {} : { fit: file.fit }),
      ...(card === undefined ? {} : { card }),
      ...(file.needMb === undefined ? {} : { need: approxSize(file.needMb) }),
      ...(file.needMb === undefined || file.fit === undefined
        ? {}
        : { needHint: fileNeedHint(file.fit, file.needMb) }),
    };
  });
}
