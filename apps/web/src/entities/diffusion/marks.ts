import { w } from '../../shared/i18n/index.ts';

import type { HeadMark } from '../../shared/ui/index.ts';

// The icons after a row's name that say why a model cannot run yet or how far it can be trusted: one table of words and tones for a template
// the studio could not build, a file of his own and a Hugging Face repo.

/** The mark of a model that runs but has never drawn here: its tooltip says it is not from the index. */
export const unverifiedMark = (): HeadMark => ({
  icon: 'unverified',
  label: w().web.entities.diffusion.marks.unverified,
  tone: 'warn',
});

/** The mark of a Hugging Face repo the community marked 18+ (the one «LoRA» draws). */
export const ADULT_MARK: HeadMark = { icon: 'adults', label: '18+', tone: 'bad' };

/** The mark of a repo that waits for a token the studio has not stored: its files are not read. */
export const lockedMark = (): HeadMark => ({
  icon: 'lock',
  label: w().web.entities.diffusion.marks.locked,
  tone: 'warn',
});

/**
 * The mark of a model that cannot run, by the kind of its reason: a family the engine waits for its update mark, a part, a format or a layout a quiet note;
 * `unread` (no kind, a family to choose) the orange question.
 */
export function refusalMark(kind: 'engine' | 'unread' | 'quiet', reason: string): HeadMark {
  if (kind === 'engine') {
    return { icon: 'engine-update', label: reason, tone: 'warn' };
  }
  return kind === 'unread'
    ? { icon: 'unread', label: reason, tone: 'warn' }
    : { icon: 'unbuilt', label: reason, tone: 'quiet' };
}
