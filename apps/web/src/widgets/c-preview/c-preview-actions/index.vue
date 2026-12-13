<script setup lang="ts">
import { computed, ref } from 'vue';

import { VERSION_WORDS } from '../../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../../entities/project/index.ts';
import {
  catalogKindOf,
  frameActionWords,
  refusedItem,
} from '../../../features/frame-actions/index.ts';
import { canCopyText, useShiftHeld } from '../../../shared/lib/index.ts';
import { CIconButton, CMenu, CMoreMenu } from '../../../shared/ui/index.ts';
import { actionRow, refPlaceEntries } from '../preview-actions.ts';

import type { ActionSpec } from '../preview-actions.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { ActRefusals, FrameHold } from '../../../features/frame-actions/index.ts';
import type { HelperKind, PostProcessKind } from '@onart/contracts';

/**
 * The preview's actions on the open frame as icon buttons with tooltips, in the order of `actionRow`
 * (preview-actions.ts, which also holds the words and the reasons): every icon stands in its place always; one that cannot work now
 * (the prompt of an imported picture, «Деталізувати» of a model that cannot, «Збільшити до 2048» of a big frame, the PC-only «Показати в теці»)
 * is drawn refused, its reason the tooltip's second line, and its click never reaches this row (`c-icon-button`) — no hidden icon, no empty slot.
 * «Копіювати параметри», «Зберегти як…» and «Показати в теці» (in the session «Зберегти в колекцію…») are rows of the «⋯» menu at the row's end; their keys stay.
 * The votes are not here: they stand at the stage footer's left edge (`c-preview-votes`). A frame in the trash (`trash`) has the same row with a quiet
 * caption above it: what makes a new frame is refused, «Відновити» stands where «У кошик» does and «Видалити назавжди» ends «⋯». Shift on «У кошик» is «Видалити назавжди»,
 * where the device may. There is no button for «Копіювати зображення»: the menu row and Ctrl+C do it. The buttons only say what was asked; the parent does it.
 * The phone has its own bar (`c-preview-phone`). In the area mode (`area`) every button stays and is refused with `WHILE_AREA`: nothing replaces the row.
 */
const props = withDefaults(
  defineProps<{
    canRefine: boolean;
    /** The open frame is in the trash. */
    trash?: boolean;
    /** This device may delete frames for good. */
    canPurge?: boolean;
    /** The open frame carries a request (not imported, not made by a procedure). */
    hasRequest?: boolean;
    /** The frame's long side is below 2048: «Збільшити до 2048» has something to do. */
    canUpscale?: boolean;
    /** The area mode is on: every action rests, refused with `WHILE_AREA`. */
    area?: boolean;
    /** The stage shows a version still being drawn: every action rests, refused with «Кадр ще створюється». */
    making?: boolean;
    /** This device is the PC (`isLoopbackHost`): «Показати в теці» works there only. */
    canReveal?: boolean;
    /** What holds the open frame now (`useFrameHold`): the acts it blocks are refused with its words. */
    held?: FrameHold | null;
    /** Why «У референси» is refused (the panel's model or stack takes no more); null: it works. */
    refReason?: string | null;
    /** Why «Деталізувати» is refused when `canRefine` is false; absent: the model cannot. */
    detailReason?: string | null;
    /** The panel's model edits from a base: «У референси» opens the two places of the panel's drop («База», «Референс») instead of adding at once. */
    editsBase?: boolean;
    /** The acts that apply to the open frame but cannot act now (no model of their kind): refused with their line; «⋯» draws them in the menu's one form. */
    refusals?: ActRefusals;
  }>(),
  {
    trash: false,
    canPurge: false,
    hasRequest: true,
    canUpscale: true,
    canReveal: true,
    held: null,
    detailReason: null,
    refReason: null,
    area: false,
    making: false,
    editsBase: false,
  },
);
const emit = defineEmits<{
  ref: [];
  /** «База» of the menu «У референси»: the frame becomes the base, as «Правити» does. */
  edit: [];
  prompt: [];
  variants: [];
  refine: [];
  process: [kind: PostProcessKind];
  /** «Збільшити…» was asked: its second menu opens under the «⋯» that held the row (`anchor`; null while it is not drawn). */
  upscaleTo: [anchor: HTMLElement | null];
  /** «Знайти в каталозі» of a disabled act was pressed: the helper catalog opens at `kind`. */
  catalog: [kind: HelperKind];
  copyParams: [];
  save: [];
  reveal: [];
  /** «Зберегти в колекцію…» was asked (the dialog opens). */
  keep: [];
  trash: [];
  restore: [];
  purge: [];
}>();

// the anonymous session: «Зберегти в колекцію…» takes the place of «Показати в теці» (Explorer would keep thumbnails)
// the «⋯» button: the second menu of «Збільшити…» hangs under it
const moreMenu = ref<InstanceType<typeof CMoreMenu> | null>(null);
const anonymous = useScopeAnonymous();
const shift = useShiftHeld();
// a page with no clipboard cannot copy the parameters: the row stays, refused
const canCopy = canCopyText();
/** The row: «У кошик» reads «Видалити назавжди» while Shift is held, where the device may delete for good. */
const actions = computed(() =>
  actionRow({ ...props, anonymous: anonymous.value, canCopy }).map((action) =>
    action.id === 'trash' && shift.value && props.canPurge
      ? { ...action, ...frameActionWords('purge') }
      : action,
  ),
);

/** What each action reports (an id with no entry reports nothing). A refused button (`reason`) never clicks. */
const REPORTS: Partial<Record<ActionSpec['id'], () => void>> = {
  upscale: () => emit('process', 'upscale-2048'),
  'upscale-to': () => emit('upscaleTo', moreMenu.value?.anchor ?? null),
  cutout: () => emit('process', 'cutout'),
  'copy-params': () => emit('copyParams'),
  move: () => emit('keep'),
  ref: () => emit('ref'),
  prompt: () => emit('prompt'),
  variants: () => emit('variants'),
  detail: () => emit('refine'),
  save: () => emit('save'),
  reveal: () => emit('reveal'),
  trash: () => {
    if (shift.value && props.canPurge) {
      emit('purge');
    } else {
      emit('trash');
    }
  },
  restore: () => emit('restore'),
  purge: () => emit('purge'),
};

/** The «У референси» button, which the menu of its two places hangs from. */
const refAnchor = ref<HTMLElement | null>(null);
/** Keeps the element of the button that offers the two places (a function ref: the buttons are drawn in a loop). */
function holdRef(action: ActionSpec, el: unknown): void {
  if (action.places !== undefined) {
    refAnchor.value =
      ((el as InstanceType<typeof CIconButton> | null)?.$el as HTMLElement | undefined) ?? null;
  }
}
const refOpen = ref(false);
const refEntries = computed(() => {
  const places = actions.value.find((action) => action.id === 'ref')?.places;
  return places === undefined ? [] : refPlaceEntries(places);
});
/** A place of the menu reports what its direct key does: «База» is «Правити», «Референс» is «У референси». */
function onPlace(value: string): void {
  if (value === 'base') {
    emit('edit');
  } else {
    emit('ref');
  }
}

function run(action: ActionSpec): void {
  if (action.places === undefined) {
    REPORTS[action.id]?.();
  } else {
    refOpen.value = true;
  }
}

const buttons = computed(() => actions.value.filter((action) => action.more !== true));

/** The rows of «⋯», in the row's order: a refused one is drawn refused with its reason. */
const moreEntries = computed<MenuEntry[]>(() =>
  actions.value
    .filter((action) => action.more === true)
    .map((action) => ({
      value: action.id,
      label: action.label,
      icon: action.icon,
      ...(action.kbd === undefined ? {} : { kbd: action.kbd }),
      ...(action.danger === true ? { danger: true } : {}),
      ...(action.refusal === undefined
        ? action.reason === null
          ? {}
          : { disabled: true, hint: action.reason }
        : refusedItem(action.refusal)),
    })),
);
/** A row of «⋯» reports what its button would. */
function onMore(value: string): void {
  const catalog = catalogKindOf(value);
  if (catalog !== null) {
    emit('catalog', catalog);
    return;
  }
  REPORTS[value as ActionSpec['id']]?.();
}
</script>

<template>
  <footer class="c-preview-actions" :data-testid="trash ? 'preview-trash-actions' : undefined">
    <span v-if="trash" class="c-preview-actions__caption">{{ VERSION_WORDS.trashed }}</span>
    <c-icon-button
      v-for="action in buttons"
      :key="action.id"
      :ref="(el) => holdRef(action, el)"
      :icon="action.icon"
      :label="action.label"
      :kbd="action.kbd"
      :reason="action.reason ?? undefined"
      :danger="action.danger === true"
      @click="run(action)"
    />
    <c-menu
      v-model:open="refOpen"
      mode="action"
      :anchor="refAnchor"
      :entries="refEntries"
      @action="onPlace"
    />
    <c-more-menu
      ref="moreMenu"
      class="c-preview-actions__more"
      testid="preview-more"
      :entries="moreEntries"
      @pick="onMore"
    />
  </footer>
</template>

<style lang="sass" scoped>
.c-preview-actions
  display: flex
  flex-wrap: wrap
  align-content: center
  gap: space(1)
  // as tall as the stage's foot beside it, so their top lines and icon rows meet
  min-height: stage-foot()
  padding: space(3) space(4)
  padding-bottom: safe-bottom(space(3))
  +hairline(top)

// «⋯» ends the row, at the same x in a live frame and a trashed one
.c-preview-actions__more
  margin-left: auto

// a trashed frame says so on a line of its own above the buttons, which stay where they are
.c-preview-actions__caption
  flex-basis: 100%
  +text(small-value, 3)
</style>
