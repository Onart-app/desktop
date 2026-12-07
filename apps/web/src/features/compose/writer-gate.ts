import { w } from '../../shared/i18n/index.ts';

/** What the toast and the tooltip say when the assistant has nothing to read. */
export const nothingWritten = (): string => w().web.features.compose.helper.nothingWritten;

/** What {@link writerGateOf} reads: plain facts of the foot, gathered by the caller. */
export interface WriterGateFacts {
  /** Why the assistant cannot answer at all (the «Асистент» cell's cause: no model, no connection), or null. */
  missing: string | null;
  /** This device is the PC: only there the «Асистент» section is reached. */
  onPc: boolean;
  /** The language model has a job (`draft.helperBusy`). */
  busy: boolean;
  /** Neither the «Задум» nor the prompt holds a word. */
  empty: boolean;
  /** The tooltip a press that can start has (the memory's and the phase's words, else the verb). */
  label: string;
}

/** The ✦ button: whether it refuses a press and what its tooltip says. */
export interface WriterGate {
  refused: boolean;
  tip: string;
}

/**
 * Whether ✦ takes a press now, and its tooltip. A missing assistant keeps its press on the PC (the door to «Асистент»; the tooltip says
 * the cause first) and is refused off it («Лише з ПК»). A busy assistant and an empty foot refuse with the reason; a helper out of memory is not here:
 * its tooltip is the label, and the press offers «У памʼять». Keys keep their toasts for the same causes.
 */
export function writerGateOf({ missing, onPc, busy, empty, label }: WriterGateFacts): WriterGate {
  if (missing !== null) {
    return onPc
      ? { refused: false, tip: missing }
      : { refused: true, tip: w().common.withPcOnly(missing) };
  }
  if (busy) {
    return { refused: true, tip: label };
  }
  return empty ? { refused: true, tip: nothingWritten() } : { refused: false, tip: label };
}
