<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { CShareBar } from '../../../shared/ui/index.ts';
import { computed } from 'vue';

import type { SharePart } from '../../../shared/ui/index.ts';
import type { WholeDrive } from '../storage-view.ts';

/**
 * `<c-drive-bar :drive />` — one drive as a whole, the first user of `c-share-bar`: a bar to the drive's total in three parts, Onart (its read-only folders a lighter shade, named in the tooltip), the other files and the free room (the empty track),
 * and under it a line with the drive's letter and the three sizes. While a place of the drive is still counted the other files' part is not told apart yet and the line says «Рахується…» in its place;
 * a drive that gave no size draws no bar and says it did not answer next to Onart's own bytes. The parent places it.
 */
const props = defineProps<{ drive: WholeDrive }>();

const words = () => w().web.entities.storage;

/** The middle item of the legend: the other files, or what stands in their place while they are not known. */
function middleOf(drive: WholeDrive): SharePart {
  if (!drive.answered) {
    return {
      kind: 'no-answer',
      share: 0,
      word: words().noAnswer,
      plain: true,
      testid: 'drive-no-answer',
    };
  }
  if (drive.counting) {
    return {
      kind: 'counting',
      share: 0,
      word: words().counting,
      plain: true,
      testid: 'drive-counting',
    };
  }
  return {
    kind: 'other',
    share: drive.shares.other,
    word: words().otherFiles,
    size: f().gb(drive.other),
    testid: 'drive-other',
  };
}

const parts = computed<SharePart[]>(() => {
  const { drive } = props;
  return [
    {
      kind: 'onart',
      share: drive.shares.onart,
      word: words().onartPart,
      size: f().gb(drive.onart + drive.readOnly),
      tip: drive.readOnly > 0 ? words().readOnlyPart(f().gb(drive.readOnly)) : '',
      testid: 'drive-onart',
    },
    { kind: 'read-only', share: drive.shares.readOnly },
    middleOf(drive),
    ...(drive.answered
      ? [
          {
            kind: 'free',
            share: drive.shares.free,
            word: words().freePart,
            size: f().gb(drive.free),
            testid: 'drive-free',
          },
        ]
      : []),
  ];
});
</script>

<template>
  <c-share-bar :parts="parts" :lead="drive.drive" :track="drive.answered" data-testid="drive-bar" />
</template>
