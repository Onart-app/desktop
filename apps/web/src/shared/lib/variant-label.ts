import { w } from '../i18n/index.ts';

import type { ModelFileInfo } from '@onart/contracts';

/** A variant's name as a row says it: the file of his own reads the tree's word, any other variant the manifest's label. */
export function variantLabel(variant: NonNullable<ModelFileInfo['variant']>): string {
  return variant.origin === 'local' ? w().web.entities.modelFiles.ownVariant : variant.label;
}
