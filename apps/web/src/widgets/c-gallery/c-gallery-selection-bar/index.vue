<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { COMPARED_FRAMES } from '../../../entities/frame/index.ts';
import {
  compareLabel,
  MOVE_WORDS,
  canSheet,
  favoriteLabel,
  fitsCount,
  isHeld,
  frameActionWords,
} from '../../../features/frame-actions/index.ts';
import { keyTable, useShiftHeld } from '../../../shared/lib/index.ts';
import { CDivider, CIconButton } from '../../../shared/ui/index.ts';

import type { FrameActionId, FrameHold } from '../../../features/frame-actions/index.ts';
import type { PressPoint, Keycaps } from '../../../shared/lib/index.ts';
import type { IconName } from '../../../shared/ui/index.ts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;
/** The frame menu's rows, which the bar's buttons share. */
const rows = () => w().web.features.frameActions.rows;

/**
 * `<c-gallery-selection-bar :count :all-liked :all-disliked :all-favorite />` — the bar of a selection:«N виділено»
 * and the actions that work on several frames, in the order of the right-click menu — «Порівняти» (only with exactly two selected: the comparison, the menu's «Відкрити» over two; on a finger it is in «⋯»), references, «Згенерувати ще раз» (only while a selected frame has a request, `canRerun`), save, «Контактний аркуш» (two or more frames, on the PC, not in the session),
 * «Подобається» and «Не подобається» (each a toggle, pressed when all carry that vote), «Додати в обране» (the same, pressed when all are in «Обране»), «До добірки…», «Перемістити…» (the dialog where the frames go, `move`; on a finger it is in «⋯»), trash — then clear. In the trash view (`trash`) it is the
 * same subset of the trash menu in the same order: save, «Відновити» and, last, «Видалити назавжди» (only while
 * `canPurge`: the PC alone may delete for good; the can with a cross, in the danger ink). In the anonymous session (`session`) there are no votes, no «Обране» and no «У кошик»: «Зберегти в колекцію…» follows «Зберегти як…» and the red «Видалити» (any device) ends the row. On a touch screen (`touch`) the
 * buttons are 44 px and few: the votes, «У кошик» (in the trash «Відновити») and «⋯», which asks for the whole frame menu on the
 * selection (`more`, at the button's corner) where the rest of the actions (also «Зберегти в колекцію…») and «Виділити все» are. It floats over the gallery's pictures on the shared bar surface (`+float-bar`, `float-bar-h` tall) at the bottom centre, the one floating control while frames are selected (the add door steps aside); the parent places it.
 */
const props = withDefaults(
  defineProps<{
    count: number;
    allLiked: boolean;
    allDisliked: boolean;
    allFavorite: boolean;
    /** A collection's own view is open: «Прибрати з добірки» follows «До добірки…». */
    inCollection?: boolean;
    /** At least one selected frame has a request to run again: «Згенерувати ще раз» is drawn. */
    canRerun?: boolean;
    /** The selected pictures can join the references now (`refsRefusalOf` is null): «У референси» is drawn. */
    canRef?: boolean;
    /** The trash view: the actions are the trash menu's. */
    trash?: boolean;
    /** The anonymous session: no votes, no «Обране», no «У кошик»; «Зберегти в колекцію…» after «Зберегти як…» and «Видалити». */
    session?: boolean;
    /** This device may delete frames for good (the trash view's last button; the session's «Видалити»). */
    canPurge?: boolean;
    /** What holds the selected frames now (`useFrameHold`): the buttons of the acts it blocks (trash, move, delete) are left out. */
    held?: FrameHold | null;
    /** The screen has no hover (a finger): 44 px buttons, the votes and the trash, the rest behind «⋯». */
    touch?: boolean;
  }>(),
  {
    trash: false,
    canPurge: false,
    canRerun: true,
    canRef: true,
    session: false,
    held: null,
    touch: false,
    inCollection: false,
  },
);

/** The keycaps of the actions (the shortcuts list), kept out of the template. */
const KEYS = keyTable({
  open: 'gallery.open',
  ref: 'frame.ref',
  variants: 'frame.variants',
  save: 'frame.save',
  move: 'frame.move',
  like: 'frame.like',
  dislike: 'frame.dislike',
  favorite: 'frame.favorite',
  trash: 'frame.trash',
  purge: 'frame.purge',
  restore: 'frame.restore',
  clear: 'gallery.clear',
});

/** The words and icon of «Контактний аркуш», the menu's (one owner). */
const sheet = () => frameActionWords('sheet');
const purgeLabel = (): string => frameActionWords('purge').label;

const emit = defineEmits<{
  /** «Відкрити» with exactly two frames selected: the comparison. */
  open: [];
  ref: [];
  variants: [];
  save: [];
  /** «Контактний аркуш» over the chosen frames (two or more). */
  sheet: [];
  /** «Перемістити…» was pressed, or in the anonymous session «Зберегти в колекцію…»: the dialog where the frames go opens. */
  move: [point: PressPoint];
  like: [];
  dislike: [];
  favorite: [];
  /** «До добірки…» was pressed: the list opens at this point (the button's corner). */
  collect: [point: PressPoint];
  /** «Прибрати з добірки» was pressed (inside a collection's view). */
  uncollect: [];
  trash: [];
  restore: [];
  purge: [];
  clear: [];
  /** «⋯»: the frame menu on the selection, from this point of the screen. */
  more: [point: { x: number; y: number }];
}>();

/** The corner of the pressed button a menu hangs from. */
function cornerOf(event: MouseEvent): { x: number; y: number } {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: box.right, y: box.top };
}

/** Where a list opened from a button of the bar hangs: at the button, clear of the bar's own band, so it never covers the bar's buttons. */
function pickerPoint(event: MouseEvent): PressPoint {
  const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const bar = (event.currentTarget as HTMLElement)
    .closest('[role="toolbar"]')
    ?.getBoundingClientRect();
  return {
    x: button.right,
    y: button.top,
    ...(bar === undefined ? {} : { clear: { top: bar.top, bottom: bar.bottom } }),
  };
}

function onMore(event: MouseEvent): void {
  emit('more', cornerOf(event));
}

/** One button of the bar: a row of data, drawn by the one `v-for` below. */
interface BarButton {
  /** Its place in the row, for a button whose icon changes: the same button stays, with the focus and the pointer's hover. Default its icon. */
  key?: string;
  /** The frame act it does, for `held`: a hold leaves out the buttons of the acts it blocks. */
  act?: FrameActionId;
  icon: IconName;
  label: string;
  /** The keycaps of its shortcut; absent for an action with no key. */
  kbd?: Keycaps;
  pressed?: boolean;
  danger?: boolean;
  click: (event: MouseEvent) => void;
}

/** The two selected frames are compared: «Порівняти» leads the row, as the menu's first row does; with any other count there is nothing to open here. */
const openButtons = computed<BarButton[]>(() =>
  props.count === COMPARED_FRAMES && !props.touch
    ? [{ icon: 'preview', label: compareLabel(), kbd: KEYS.open, click: () => emit('open') }]
    : [],
);

/** The trash view's buttons (the trash menu's subset): save (not on a finger), «Відновити», «Видалити назавжди» for the PC alone. */
const trashButtons = computed<BarButton[]>(() => [
  ...openButtons.value,
  ...(props.touch
    ? []
    : [{ icon: 'save', label: rows().save, kbd: KEYS.save, click: () => emit('save') } as const]),
  { icon: 'restore', label: w().common.restore, kbd: KEYS.restore, click: () => emit('restore') },
  ...(props.canPurge
    ? [
        {
          icon: 'delete-forever',
          act: 'purge',
          label: purgeLabel(),
          kbd: KEYS.trash,
          danger: true,
          click: () => emit('purge'),
        } as const,
      ]
    : []),
]);

/** The sheet where the menu offers it (`canSheet`), over two frames or more and a count one sheet takes. */
const sheetShown = computed(
  () => canSheet({ anonymous: props.session }) && fitsCount('sheet', props.count),
);

/** The actions of the menu's order that a finger leaves to «⋯»: references, «Згенерувати ще раз», save, «Контактний аркуш», «Зберегти в колекцію…». */
const pointerButtons = computed<BarButton[]>(() => [
  ...openButtons.value,
  ...(props.canRef
    ? [
        {
          icon: 'ref-add',
          label: rows().ref,
          kbd: KEYS.ref,
          click: () => emit('ref'),
        } as const,
      ]
    : []),
  ...(props.canRerun
    ? [
        {
          icon: 'variants',
          label: rows().variants,
          kbd: KEYS.variants,
          click: () => emit('variants'),
        } as const,
      ]
    : []),
  { icon: 'save', label: rows().save, kbd: KEYS.save, click: () => emit('save') },
  ...(sheetShown.value
    ? [
        {
          icon: sheet().icon,
          label: sheet().label,
          click: () => emit('sheet'),
        } as const,
      ]
    : []),
  ...(props.session
    ? [
        {
          icon: 'project-move',
          act: 'move',
          label: rows().keepInCollection,
          kbd: KEYS.move,
          click: (event: MouseEvent) => emit('move', pickerPoint(event)),
        } as const,
      ]
    : []),
]);

/** The session's buttons: the pointer's actions and the red «Видалити» (on any device); a finger keeps «Видалити» and leaves the rest to «⋯». */
const sessionButtons = computed<BarButton[]>(() => [
  ...(props.touch ? [] : pointerButtons.value),
  {
    icon: 'delete-forever',
    act: 'trash',
    label: w().common.delete,
    kbd: KEYS.trash,
    danger: true,
    click: () => emit('trash'),
  },
]);

const shift = useShiftHeld();

/** «У кошик», which Shift turns into the red «Видалити назавжди» [Shift+Del] where the PC may delete: a click then asks the one question. */
const trashButton = computed<BarButton>(() =>
  props.canPurge && shift.value
    ? {
        key: 'trash',
        icon: 'delete-forever',
        act: 'purge',
        label: purgeLabel(),
        kbd: KEYS.purge,
        danger: true,
        click: () => emit('purge'),
      }
    : {
        key: 'trash',
        icon: 'trash',
        act: 'trash',
        label: rows().trash,
        kbd: KEYS.trash,
        click: () => emit('trash'),
      },
);

/** The buttons of the selection view: the pointer's actions (off a finger), the votes, «Додати в обране» (off a finger: behind «⋯» there) and «У кошик» (Shift: «Видалити назавжди»). */
const mainButtons = computed<BarButton[]>(() => [
  ...(props.touch ? [] : pointerButtons.value),
  {
    icon: 'thumb-up',
    label: rows().like,
    kbd: KEYS.like,
    pressed: props.allLiked,
    click: () => emit('like'),
  },
  {
    icon: 'thumb-down',
    label: rows().dislike,
    kbd: KEYS.dislike,
    pressed: props.allDisliked,
    click: () => emit('dislike'),
  },
  ...(props.touch
    ? []
    : [
        {
          icon: 'favorite',
          label: favoriteLabel(props.allFavorite),
          kbd: KEYS.favorite,
          pressed: props.allFavorite,
          click: () => emit('favorite'),
        } as const,
      ]),
  ...(props.touch
    ? []
    : [
        {
          icon: 'collection',
          label: rows().collect,
          click: (event: MouseEvent) => emit('collect', pickerPoint(event)),
        } as const,
        ...(props.inCollection
          ? [
              {
                icon: 'subtract',
                label: rows().uncollect,
                click: () => emit('uncollect'),
              } as const,
            ]
          : []),
        {
          icon: MOVE_WORDS.icon,
          act: 'move',
          label: MOVE_WORDS.label,
          kbd: KEYS.move,
          click: (event: MouseEvent) => emit('move', pickerPoint(event)),
        } as const,
      ]),
  trashButton.value,
]);

/** The buttons drawn: the view's, without those of the acts a hold on the selected frames blocks (the studio would refuse them). */
const buttons = computed(() =>
  (props.trash
    ? trashButtons.value
    : props.session
      ? sessionButtons.value
      : mainButtons.value
  ).filter((button) => button.act === undefined || !isHeld(button.act, props.held)),
);
</script>

<template>
  <div class="c-gallery-selection-bar" role="toolbar" :aria-label="t().selection.label">
    <span class="c-gallery-selection-bar__count">{{ t().selection.count(count) }}</span>
    <c-icon-button
      v-for="button in buttons"
      :key="button.key ?? button.icon"
      :icon="button.icon"
      :label="button.label"
      :kbd="button.kbd"
      :pressed="button.pressed"
      :danger="button.danger === true"
      @click="button.click"
    />
    <c-icon-button v-if="touch" icon="more" :label="t().tile.menu" @click="onMore" />
    <c-divider variant="vertical" />
    <c-icon-button
      icon="close"
      :label="t().selection.clear"
      :kbd="KEYS.clear"
      @click="emit('clear')"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-gallery-selection-bar
  display: flex
  align-items: center
  gap: space(1)
  // the floating bars' one height (`float-bar-h`, the room the gallery keeps after its last row): the 32 px buttons and the count stand 12 px
  // from every edge
  height: size(float-bar-h)
  --bar-pad: #{space(3)}
  padding: var(--bar-pad)
  white-space: nowrap
  +float-bar
  +animate(c-menu-in)
  // a finger: the buttons are the touch target, side by side (the 36 px pitch of the PC's bar made two taps one), 4 px from every edge
  +touch
    gap: 0
    --bar-pad: #{space(1)}
    :deep(.c-icon-button)
      width: size(touch-target)
      height: size(touch-target)

.c-gallery-selection-bar__count
  margin-right: space(2)
  font-variant-numeric: tabular-nums
  +text(value)
</style>
