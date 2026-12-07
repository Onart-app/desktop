import { ENGINE_FLAG_REASONS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { refusalData } from '../../shared/lib/index.ts';

import type { EngineFlagReason } from '@onart/contracts';

const t = () => w().web.widgets.cSettingsEnvironment.flags;

/** The label of the row. */
export const engineFlagsLabel = (): string => t().label;

/** The words typed into the field as the list `engine.flags` takes: split on blanks, nothing empty. */
export const flagWords = (text: string): string[] =>
  text.split(/\s+/).filter((word) => word !== '');

/** The field's text for a stored list: the words as the user typed them. */
export const flagsText = (words: readonly string[]): string => words.join(' ');

/** One line per reason the studio refuses a word, with the word. */
const REFUSAL_LINES: Readonly<Record<EngineFlagReason, (flag: string, other: unknown) => string>> =
  {
    managed: (flag) => t().refusal.managed(flag),
    studio: (flag) => t().refusal.studio(flag),
    'not-a-flag': (flag) => t().refusal.notAFlag(flag),
    unknown: (flag) => t().refusal.unknown(flag),
    conflict: (flag, other) =>
      typeof other === 'string'
        ? t().refusal.conflict(flag, other)
        : t().refusal.conflictAlone(flag),
    'bad-value': (flag) => t().refusal.badValue(flag),
  };

/** The line under the field for a refused change (never the studio's English): the reason and the word, else the plain «Не збережено». */
export function flagsRefusal(error: unknown): string {
  const data = refusalData(error);
  if (typeof data !== 'object' || data === null || !('reason' in data) || !('flag' in data)) {
    return t().notSaved;
  }
  const reason = ENGINE_FLAG_REASONS.find((one) => one === data.reason);
  return reason === undefined || typeof data.flag !== 'string'
    ? t().notSaved
    : REFUSAL_LINES[reason](data.flag, 'with' in data ? data.with : undefined);
}

/** What the row's label line says, one state at a time (no note, no room). */
export type FlagsNote =
  { kind: 'none' } | { kind: 'facts'; text: string } | { kind: 'refusal'; text: string };

/** What {@link flagsNote} reads. */
export interface FlagsNoteInput {
  /** The line of a refused commit (the typed text is kept), or null. */
  refusal: string | null;
  /** `engine.pending`: the engine runs on other flags. */
  pending: boolean;
  /** `engine.dropped`: stored words the installed engine's parser would stop on. */
  dropped: readonly string[];
}

/**
 * The note on the label line: a refusal first; then the engine that goes on with its old flags (it holds a model, so the studio did not
 * stop it); then the stored words the installed engine cannot take (they are left out of its start).
 */
export function flagsNote(input: FlagsNoteInput, waiting = t().waitingComfy): FlagsNote {
  if (input.refusal !== null) {
    return { kind: 'refusal', text: input.refusal };
  }
  if (input.pending) {
    return { kind: 'facts', text: waiting };
  }
  if (input.dropped.length > 0) {
    return { kind: 'facts', text: t().dropped(input.dropped.join(' ')) };
  }
  return { kind: 'none' };
}
