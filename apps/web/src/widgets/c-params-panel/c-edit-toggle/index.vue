<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import {
  editsWithBase,
  holdsOnlyBase,
  useComposer,
  useAreaActs,
  useDraftStore,
} from '../../../features/compose/index.ts';
import { useMenuAsk } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

/**
 * `<c-edit-toggle />` — «Редагування» (it stands left of «Додати референс»): shown by its icon and its
 * tone (`aria-pressed`): off, `ref-inspire` (two overlapping circles: the references inspire a new picture); on, `edit` (a picture and a pen) and the
 * pressed tone. On, the generation is an edit and the first reference is its base. The tooltip says the mode and what a press does. It can work
 * only with a reference to be the base and a model that edits from a base (`editsWithBase`); otherwise it is not drawn (a control
 * that cannot work is hidden); nor is it drawn for a model whose only use of a picture is to start from it (`holdsOnlyBase`: the picture is always the base). It stays while edit mode is on, so a model change never strands it lit and unseen.
 * A base that carries a painted area («Правити ділянку») gives it a third state: the `edit-area` icon, pressed, the tooltip «Правити ділянку…»;
 * a press still switches edit off, and the area goes with the base. Its right click, a long press and Shift+F10 (one `contextmenu`, never the
 * browser's) ask the viewer to open the base in the area mode, starting from the painted area; with no active base nothing opens.
 */
const composer = useComposer();
const draft = useDraftStore();
const areaActs = useAreaActs();
const area = computed(() => draft.base && draft.mask !== null);
const ask = useMenuAsk(() => {
  areaActs.openBaseArea();
}, 0);

// a model whose one picture is always the base has nothing to switch: the toggle is not drawn
const alone = computed(
  () => composer.info.value !== undefined && holdsOnlyBase(composer.info.value),
);
const canEdit = computed(
  () =>
    draft.refs.length > 0 &&
    !alone.value &&
    ((composer.info.value !== undefined && editsWithBase(composer.info.value)) || draft.base),
);
</script>

<template>
  <c-icon-button
    v-if="canEdit"
    :icon="area ? 'edit-area' : draft.base ? 'edit' : 'ref-inspire'"
    :label="
      area ? `${w().common.editArea}…` : draft.base ? w().common.editOff : w().common.editBase
    "
    :pressed="draft.base"
    data-testid="edit-toggle"
    quiet
    @click="areaActs.toggleEdit"
    @contextmenu="ask.onContextMenu"
    @pointerdown="ask.press.start"
    @pointermove="ask.press.move"
    @pointerup="ask.press.end"
    @pointercancel="ask.press.end"
  />
</template>
