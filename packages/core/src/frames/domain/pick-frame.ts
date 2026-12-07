import type { Frame, PickFrame } from '@onart/contracts';

/** The file name of a Windows path without its folders and extension. */
const baseName = (path: string): string => (path.split('\\').at(-1) ?? '').replace(/\.[^.]+$/, '');

/**
 * A frame as an agent reads it (`onart picks`, `onart post`): its file name, turn, vote, comment
 * and the image path in both forms. An absent vote stays absent, an absent comment reads `null`.
 */
export const toPickFrame = (frame: Frame): PickFrame => ({
  id: frame.id,
  name: baseName(frame.files.image.win),
  turnId: frame.turnId,
  ...(frame.vote === undefined ? {} : { vote: frame.vote }),
  status: frame.status,
  comment: frame.comment ?? null,
  path: frame.files.image,
});
