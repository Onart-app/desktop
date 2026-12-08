<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import {
  baseOn,
  dropSides,
  editsWithBase,
  holdsOnlyBase,
  modelNeedsPicture,
  needsPicture,
  refChipLabel,
  refLimit,
  refsZoneOf,
  refsFull,
  takesReferences,
  useAreaActs,
  useComposer,
  usesMask,
  useDraftStore,
  useIntake,
  pickedFiles,
} from '../../../features/compose/index.ts';
import {
  IMAGE_ACCEPT,
  carriedFrames,
  useMediaQuery,
  pastedFile,
  pastedPictures,
  TOUCH_QUERY,
} from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CDropZone, CIconButton, CMenu, CRefCircles } from '../../../shared/ui/index.ts';
import { madeMaskUrl, MASK_CIRCLE, useFrameStore } from '../../../entities/frame/index.ts';
import { useProjectScope } from '../../../entities/project/index.ts';
import CEditToggle from '../c-edit-toggle/index.vue';
import { useRefMenu } from './use-ref-menu.ts';

import type { DropTarget, RefCircleItem } from '../../../shared/ui/index.ts';
import type { FrameId } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * «Референси»: a label row with the add button, and the pictures as the shared overlapping circles
 * (`c-ref-circles`) in two stacks, no label beside them: the name («База», «Зобр. N») and the action are the tooltip's. While edit mode is on
 * (the «Редагування» toggle left of the add button owns that) the base stack comes first: the base and, when it carries a painted
 * area («Правити ділянку»), the area as a black-and-white circle over which the base lies (the mask's own picture when this page painted it, else a
 * half-white, half-black glyph; dim while the model has no mode for the area). A gap, then the references' stack, up to what the picked mode takes. A press
 * on a circle opens its frame in the viewer (an imported file has nothing to open) and the mask's opens the base in the area mode; only the red badge on a
 * circle's edge, or Delete on a focused one, removes it («Скасувати» in the toast; the mask goes with «Прибрано: Ділянка»). A drag moves a reference
 * along its stack; one dragged left over the base stack, while the model edits from a base, aims at the base (the dragged circle wears the base's outline) and
 * makes it the base with edit mode on; the base dragged right among the references goes back to them with edit mode off (`useAreaActs`). The mask is never
 * dragged. A right click or a long press on a circle opens its menu: the frame menu of its picture, the base's with «Прибрати ділянку» on top, the mask's
 * (`useRefMenu`). The zone is a drop target: frames from the gallery and image files from the disk, uploaded as bytes (`assets.upload`; the
 * button picks files too). Ctrl+V of a picture with the pointer over the zone, or from the prompt field when the clipboard holds no text, adds it too
 * (`onPaste`). While a drag the zone accepts is on, the head, the need and the circles are hidden (they keep their room, so the areas keep the zone's height and `edgeOf`
 * still reads them): only the areas show. While one picture is carried over it and the model edits from a base (`editsWithBase`), the zone offers two areas, «База»
 * over the base stack (at least one circle wide) and «Референс» over the rest (`c-drop-zone` `sides`, `edgeOf`): a drop on the first
 * makes it the base (edit mode on), on the second it joins the row; several pictures, or a model with no base, are one area and all join the row. A
 * stack that holds all the mode takes refuses a new reference (the «Референс» area, a paste, the file picker, the gallery's «У референси») with «Модель більше не бере», while «База» still takes a picture and the old base joins the row; circles past the mode's limit are dimmed. A model that takes no
 * references takes no drop and has no add button (the panel draws the zone only while circles are still in the draft). Empty, it is only the label row, and the label steps down a tone
 * once there is something in the zone. The circles stand `space(2)` under the head, as the prompt's chips.
 */
const composer = useComposer();
const draft = useDraftStore();
const intake = useIntake(composer);
const areaActs = useAreaActs();

const picker = ref<HTMLInputElement | null>(null);
/** The zone holds only the base: the model's one use of a picture is to start a frame from it, so a new one replaces it and the zone is named after it. */
const alone = computed(
  () => composer.info.value !== undefined && holdsOnlyBase(composer.info.value),
);
/** The picked mode holds all the pictures it takes: a new drop is refused (never by a zone that holds only the base: it replaces). */
const full = computed(() => {
  const limit = refLimit(composer.mode.value);
  return !alone.value && limit !== null && draft.refs.length >= limit;
});
/** The zone's second line: which image a drop would add («Зображення 3»); none while the zone is full or holds only the base. */
const zoneSub = computed(() =>
  full.value || alone.value
    ? undefined
    : w().web.features.compose.chip.image(draft.refs.length + 1),
);
/** A reference may be dragged to the base, and a drop may make one: the model edits from a base. */
const aimable = computed(
  () => composer.info.value !== undefined && editsWithBase(composer.info.value),
);
const sides = computed(() =>
  aimable.value
    ? dropSides().map((side) =>
        side.key === 'ref' && full.value ? { ...side, label: refsFull() } : side,
      )
    : undefined,
);

/**
 * Where the second drop area begins, px from the zone's left edge: at the references' stack, or, with no base stack drawn, one circle in (the base
 * area is at least one circle wide), or, with the base stack alone, where the references' stack would begin (the row's gap after it). Undefined with no
 * circles: the areas share the zone equally.
 */
function edgeOf(zone: HTMLElement): number | undefined {
  const left = zone.getBoundingClientRect().left;
  const refs = zone.querySelector('[data-stack="refs"]');
  const base = zone.querySelector('[data-stack="base"]');
  if (refs !== null) {
    const own = refs.getBoundingClientRect().left - left;
    return base === null
      ? own + (refs.querySelector('[data-testid="ref-circle"]')?.getBoundingClientRect().width ?? 0)
      : own;
  }
  if (base === null || base.parentElement === null) {
    return undefined;
  }
  const gap = Number.parseFloat(getComputedStyle(base.parentElement).columnGap);
  return base.getBoundingClientRect().right - left + (Number.isFinite(gap) ? gap : 0);
}
const used = computed(() => composer.mode.value?.used ?? 0);
/** A text-only model ignores references: the zone says so, offers no add and takes no drop; the circles already there stay until the model changes. */
const takes = computed(
  () => composer.info.value === undefined || takesReferences(composer.info.value),
);

/** An edit-only model with no picture yet has no mode: the zone says what it needs, in the slot the circles take. */
const needsOne = computed(
  () => composer.info.value !== undefined && needsPicture(composer.info.value, draft.refs.length),
);

/** The drags the zone lights for and why its add button is refused: a drop it would turn down is not offered. */
const scope = useProjectScope();
const doors = computed(() =>
  refsZoneOf({
    takes: takes.value,
    full: full.value,
    aimable: aimable.value,
    hasProject: scope.projectId.value !== null,
    carried: carriedFrames.value,
    held: draft.refs.map((entry) => entry.id),
  }),
);

/** A screen with no hover (a phone): a long press on a circle asks for its menu, as a right click does. */
const touch = useMediaQuery(TOUCH_QUERY);

/** What a press on a circle says it does: it opens its frame in the viewer (an imported file has nothing to open). */
const actionOf = (item: { kind: 'frame' | 'asset' }): string | undefined =>
  item.kind === 'frame' ? w().web.features.frameActions.rows.open : undefined;

/** The mask circle: the painted area of the base, in the base stack while edit mode is on. */
const maskItem = computed<RefCircleItem[]>(() =>
  draft.base && draft.refs.length > 0 && draft.mask !== null
    ? [
        {
          key: MASK_CIRCLE,
          mask: true,
          src: madeMaskUrl(draft.mask.id),
          hint: [w().common.area, w().common.editArea].join('\n'),
          muted: !usesMask(composer.mode.value),
        },
      ]
    : [],
);

/** The first picture is the base: the user made it so, or the model has no other use for a picture. */
const based = computed(() => baseOn(composer.info.value, draft.base));

const items = computed<RefCircleItem[]>(() => [
  ...draft.refs.map((item, index) => {
    const over = index >= used.value;
    const action = actionOf(item);
    return {
      key: item.id,
      src: item.thumb,
      hint: [
        refChipLabel(index, based.value),
        ...(over ? [t().refs.overLimit] : []),
        ...(action === undefined ? [] : [action]),
      ].join('\n'),
      base: index === 0 && based.value,
      muted: over,
      plain: action === undefined,
    };
  }),
  ...maskItem.value,
]);

const frames = useFrameStore();
const menu = useRefMenu(composer, (key) => {
  onRemove(key);
});

/**
 * A press on a circle (`pick`) opens the reference's frame in the viewer (the same `open` intent as the gallery's); an imported file does
 * nothing, and only the badge or Delete removes. The mask's opens the base in the area mode, starting from the painted area.
 */
function onPick(key: string): void {
  if (key === MASK_CIRCLE) {
    areaActs.openBaseArea();
    return;
  }
  const item = draft.refs.find((one) => one.id === key);
  if (item?.kind === 'frame') {
    frames.emit({ kind: 'open', id: item.id as FrameId });
  }
}

/** The badge or Delete on a circle: the mask takes the area off the base, any other circle leaves the references. */
function onRemove(key: string): void {
  if (key === MASK_CIRCLE) {
    areaActs.removeMask();
  } else {
    intake.removeRef(key);
  }
}

/** Frames dropped on one of the two areas: «База» makes the picture the base, «Референс» joins it to the row. */
function framesOn(key: string, ids: FrameId[]): void {
  if (key === 'base') {
    intake.addFramesAsBase(ids);
  } else {
    intake.addFrames(ids);
  }
}

/** Files dropped on one of the two areas. */
function filesOn(key: string, files: File[]): void {
  void (key === 'base' ? intake.addFilesAsBase(files) : intake.addFiles(files));
}

/** Whether the pointer is over the zone: a paste there is the zone's. */
const pointerOver = ref(false);

/**
 * Ctrl+V of a picture, heard before the gallery's (capture phase): with the pointer over the zone, or from the prompt field
 * when the clipboard holds a picture and no text (`pasteGoesToRefs`), it joins the references and the paste is taken (`preventDefault`,
 * which the gallery respects). Anything else is left to its field or to the gallery.
 */
function onPaste(event: ClipboardEvent): void {
  const files = pastedPictures(event, pointerOver.value);
  if (files === null) {
    return;
  }
  event.preventDefault();
  void intake.addFiles(files.map(pastedFile));
}

onMounted(() => {
  window.addEventListener('paste', onPaste, true);
});
onBeforeUnmount(() => {
  window.removeEventListener('paste', onPaste, true);
});

function onPicked(event: Event): void {
  const files = pickedFiles(event);
  if (files.length > 0) {
    void intake.addFiles(files);
  }
}
</script>

<template>
  <c-drop-zone
    class="c-refs-zone"
    :data-empty="draft.refs.length === 0 && !needsOne ? '' : undefined"
    :accepts="doors.accepts"
    :label="alone ? w().common.startWords.image : full ? refsFull() : t().refs.addZone"
    :sub="zoneSub"
    :sides="sides"
    :edge-of="edgeOf"
    v-slot="{ active }"
    @pointerenter="pointerOver = true"
    @pointerleave="pointerOver = false"
    @frames="intake.addFrames"
    @files="(files) => void intake.addFiles(files)"
    @frames-on="framesOn"
    @files-on="filesOn"
  >
    <div class="c-refs-zone__head" :inert="active">
      <span
        class="c-refs-zone__label"
        :class="{ 'c-refs-zone__label_filled': draft.refs.length > 0 }"
      >
        {{ alone ? w().common.startWords.image : t().refs.title }}
      </span>
      <span class="c-refs-zone__slot" data-testid="refs-slot-edit">
        <c-edit-toggle />
      </span>
      <span class="c-refs-zone__slot" data-testid="refs-slot-add">
        <c-icon-button
          v-if="takes"
          icon="ref-add"
          :label="t().refs.add"
          :reason="doors.addReason ?? undefined"
          @click="picker?.click()"
        />
      </span>
    </div>
    <p v-if="needsOne" class="c-refs-zone__need" :inert="active">{{ modelNeedsPicture() }}</p>
    <c-ref-circles
      v-if="draft.refs.length > 0"
      class="c-refs-zone__circles"
      :items="items"
      removable
      reorderable
      :aimable="aimable"
      :inert="active"
      @pick="onPick"
      @remove="onRemove"
      @move="(key: string, to: DropTarget) => areaActs.moveCircle(key, to)"
      @menu="(key, at) => menu.ask(key, at, touch)"
    />
    <c-menu
      v-model:open="menu.open.value"
      mode="action"
      :anchor="menu.point.value"
      :by-touch="menu.byTouch.value"
      :entries="menu.entries.value"
      @action="menu.onAction"
    />
    <input ref="picker" type="file" :accept="IMAGE_ACCEPT" multiple hidden @change="onPicked" />
  </c-drop-zone>
</template>

<style lang="sass" scoped>
.c-refs-zone__head
  display: flex
  align-items: center
  height: size(icon-btn)

// an empty zone is one row of the panel's row height: the label and the add button centred in it (the hairlines beside it hug it, `c-params-panel`)
.c-refs-zone[data-empty] .c-refs-zone__head
  height: size(control-md)

// two fixed trailing slots, [edit | add]: «Редагування» stands immediately left of «Додати референс», and a slot keeps its width while its button is not drawn
.c-refs-zone__slot
  display: inline-flex
  flex: none
  width: size(icon-btn)
  height: size(icon-btn)

.c-refs-zone__label
  flex: 1
  min-width: 0
  +text(label)

.c-refs-zone__label_filled
  +tone(3)

// the need stands where the circles come, so nothing moves when the first picture is added
.c-refs-zone__need
  +text(label)
  +tone(2)
  margin-top: space(2)

// one space(2) gap below the head, as the prompt's chips; the circles wrap onto a new line when the panel is too narrow for them
// the rings and the remove badges are the colour of the surface under the stacks: the panel's
.c-refs-zone__circles
  --stack-ring: #{surface(panel)}
  margin-top: space(2)

// while a drag the zone accepts is on (inert), what lies under the drop areas keeps its room but shows nowhere: only the areas do
.c-refs-zone__head[inert],
.c-refs-zone__need[inert],
.c-refs-zone__circles[inert]
  visibility: hidden
</style>
