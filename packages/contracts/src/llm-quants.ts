// A model's quants: which installed files are one model, the quant each model runs, and where the choice goes when its file is deleted.
// Pure rules the studio (its settings and its delete) and the window (the «Асистент» menu, the model's page) both follow.

import type { LlmInstalled } from './llm-hub.ts';

/** What the rules read of one installed quant. */
export type QuantFile = Pick<LlmInstalled, 'id' | 'bytes' | 'fit' | 'origin'>;

/** The model an installed file is a quant of: the repo it came from (`owner/name`); a file with no origin is a model of its own (its id). */
export const llmModelKeyOf = (file: Pick<LlmInstalled, 'id' | 'origin'>): string =>
  file.origin?.repo ?? file.id;

/** The installed quants of the model `key`, in the order given. */
export const quantsOfModel = <T extends Pick<LlmInstalled, 'id' | 'origin'>>(
  files: readonly T[],
  key: string,
): T[] => files.filter((file) => llmModelKeyOf(file) === key);

/** The quant the studio picks for a model with no stored pick: the largest whose fit is full on this PC, else the smallest. */
const defaultQuantOf = <T extends QuantFile>(quants: readonly T[]): T | undefined => {
  const bySize = quants.toSorted((a, b) => a.bytes - b.bytes);
  return bySize.findLast((one) => one.fit === 'full') ?? bySize[0];
};

/**
 * The quant a model runs, among its installed `quants`: the assistant's file (`active`) when it is one of them, because that file is what
 * runs, whichever door set it (the page, the command line, an agent) and whatever pick was stored before; else the stored pick when it
 * names one of them; else the largest whose fit is full on this PC; else the smallest. `undefined` with none installed.
 * A pick made on the page for the assistant's model moves `active` with it, so the page loses nothing by reading `active` first.
 */
export function chosenQuantOf<T extends QuantFile>(
  quants: readonly T[],
  stored: string | undefined,
  active: string | undefined,
): T | undefined {
  return (
    quants.find((one) => one.id === active) ??
    quants.find((one) => one.id === stored) ??
    defaultQuantOf(quants)
  );
}

/**
 * The pick to store for `chosen` among `quants`: none when it is the studio's own pick for the model (only a departure is stored). The
 * assistant's file is no baseline: a pick that equals it is still kept, so it stands when the assistant moves to another model.
 */
export const storedQuantOf = (quants: readonly QuantFile[], chosen: string): string | undefined =>
  defaultQuantOf(quants)?.id === chosen ? undefined : chosen;

/**
 * Where a model's choice goes when its chosen quant leaves: the nearest smaller of the quants that stay (by bytes), else the nearest
 * larger; `undefined` when none stays.
 */
export function successorOf<T extends Pick<LlmInstalled, 'id' | 'bytes'>>(
  chosen: Pick<LlmInstalled, 'id' | 'bytes'>,
  stay: readonly T[],
): T | undefined {
  const others = stay.filter((one) => one.id !== chosen.id);
  const smaller = others.filter((one) => one.bytes <= chosen.bytes);
  const larger = others.filter((one) => one.bytes > chosen.bytes);
  return (
    smaller.toSorted((a, b) => b.bytes - a.bytes)[0] ??
    larger.toSorted((a, b) => a.bytes - b.bytes)[0]
  );
}
