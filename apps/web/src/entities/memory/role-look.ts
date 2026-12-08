import { w } from '../../shared/i18n/index.ts';

import type { MemoryRole } from '@onart/contracts';
import type { IconName } from '../../shared/ui/index.ts';

/** What a role looks like on a row: its icon and, for a part of a model or a helper's, the word that says what it does. */
interface RoleLook {
  readonly icon: IconName;
  /** Absent: the part is shown by its own name (the diffusion model, the language model). */
  readonly word?: () => string;
}

/** The icon of a role the table has no row of: a ControlNet, a CLIP vision … the engine brought with a new kind of loader. */
const GENERIC_ICON: IconName = 'model-other';

/**
 * The look of each role that has one, the one table of an icon and a word: a kind the catalog «Локальні моделі» names wears that
 * catalog's icon (`LOCAL_TYPE_ICONS`), the encoder and the VAE keep theirs. A role is an open string, so a role absent here is no
 * fault: it draws the generic icon and its part's own name.
 */
const ROLE_LOOKS: Readonly<Record<string, RoleLook>> = {
  diffusion: { icon: 'models' },
  textEncoder: { icon: 'model-text', word: () => w().common.textEncoder },
  vae: { icon: 'model-vae', word: () => w().web.entities.diffusion.cause.parts.vae },
  upscaler: { icon: 'upscale', word: () => w().common.upscale },
  cutout: { icon: 'cutout', word: () => w().common.cutout },
  llm: { icon: 'llm' },
};

/** The look of a role, or `undefined` for a role the table has no row of. */
const lookOf = (role: MemoryRole): RoleLook | undefined =>
  Object.hasOwn(ROLE_LOOKS, role) ? ROLE_LOOKS[role] : undefined;

/** The icon of a part's role: its row's, else the generic one. */
export const iconOfRole = (role: MemoryRole): IconName => lookOf(role)?.icon ?? GENERIC_ICON;

/** The word a role is called on a row, or `undefined` for a role the part's own name stands for. */
export const wordOfRole = (role: MemoryRole): string | undefined => lookOf(role)?.word?.();
