<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import {
  draftZones,
  useComposer,
  useDraftStore,
  useNamedIntake,
} from '../../../features/compose/index.ts';
import { IMAGE_ACCEPT, pastedFile, pastedPictures } from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CDivider, CDropZone, CIconButton, CRefCircles } from '../../../shared/ui/index.ts';
import { useFrameStore } from '../../../entities/frame/index.ts';
import { useProjectScope } from '../../../entities/project/index.ts';

import type { RefCircleItem } from '../../../shared/ui/index.ts';
import type { FrameId } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * One zone per named picture input of the model («Контроль», «Референс стилю»), under the references, drawn while some mode
 * of the model takes the name. Each is a label row with one add button and the pictures as `c-ref-circles`: a drop target of frames from the
 * gallery and of image files (uploaded as bytes, as the references' are), a file picker, and a paste of a picture with the pointer over it.
 * A press on a frame's circle opens it in the viewer; its red badge, or Delete, takes it away. A circle dims while the picked mode does not
 * use its input. The frame menu's «Як …» rows arrive as the `image` intent. The references zone's own base, mask and edit toggle stay its own.
 */
const composer = useComposer();
const draft = useDraftStore();
const intake = useNamedIntake(composer);
const scope = useProjectScope();
const frames = useFrameStore();

const zones = computed(() => draftZones(composer.info.value?.modes ?? [], draft.images));
const hasProject = computed(() => scope.projectId.value !== null);
const accepts = computed(() =>
  hasProject.value ? (['frame', 'file'] as const) : (['frame'] as const),
);

/** Whether the picked mode uses the pictures of input `name`: it declares it. A mode that does not leaves them dim. */
const used = (name: string): boolean =>
  composer.mode.value?.mode.inputs.images?.some((input) => input.name === name) === true;

/** The circles of input `name`. */
const itemsOf = (name: string, label: string): RefCircleItem[] =>
  (draft.images[name] ?? []).map((item, index) => ({
    key: item.id,
    src: item.thumb,
    hint: [
      `${label} ${String(index + 1)}`,
      ...(item.kind === 'frame' ? [w().web.features.frameActions.rows.open] : []),
    ].join('\n'),
    muted: !used(name),
    plain: item.kind !== 'frame',
  }));

function onPick(name: string, key: string): void {
  const item = draft.images[name]?.find((one) => one.id === key);
  if (item?.kind === 'frame') {
    frames.emit({ kind: 'open', id: item.id as FrameId });
  }
}

const picker = ref<HTMLInputElement | null>(null);
/** The input the file dialog was opened for. */
let pickFor = '';

function add(name: string): void {
  pickFor = name;
  picker.value?.click();
}

const onPicked = (event: Event): void => {
  intake.addPicked(pickFor, event);
};

/** The input whose zone the pointer is over: a paste there is its own. */
const hovered = ref<string | null>(null);

/** Ctrl+V of a picture with the pointer over a zone joins that input; a paste a field or another zone already took is left. */
function onPaste(event: ClipboardEvent): void {
  const files = hovered.value === null ? null : pastedPictures(event, true, false);
  if (files === null || hovered.value === null) {
    return;
  }
  event.preventDefault();
  void intake.addFiles(hovered.value, files.map(pastedFile));
}

let stopIntents: (() => void) | undefined;
onMounted(() => {
  window.addEventListener('paste', onPaste, true);
  stopIntents = frames.onIntent((intent) => {
    if (intent.kind === 'image') {
      intake.addFrames(intent.name, intent.ids);
    }
  });
});
onBeforeUnmount(() => {
  window.removeEventListener('paste', onPaste, true);
  stopIntents?.();
});
</script>

<template>
  <template v-for="zone in zones" :key="zone.name">
    <c-drop-zone
      class="c-image-input"
      :data-input="zone.name"
      :data-empty="(draft.images[zone.name]?.length ?? 0) === 0 ? '' : undefined"
      :accepts="accepts"
      :label="t().addTo(zone.label)"
      @pointerenter="hovered = zone.name"
      @pointerleave="hovered = null"
      @frames="(ids) => intake.addFrames(zone.name, ids)"
      @files="(files) => void intake.addFiles(zone.name, files)"
    >
      <div class="c-image-input__head">
        <span
          class="c-image-input__label"
          :class="{ 'c-image-input__label_filled': (draft.images[zone.name]?.length ?? 0) > 0 }"
        >
          {{ zone.label }}
        </span>
        <c-icon-button
          v-if="zone.max > 0"
          icon="ref-add"
          :label="t().addTo(zone.label)"
          :reason="hasProject ? undefined : w().web.shared.lib.engineWords.noProject"
          @click="add(zone.name)"
        />
      </div>
      <c-ref-circles
        v-if="(draft.images[zone.name]?.length ?? 0) > 0"
        class="c-image-input__circles"
        :items="itemsOf(zone.name, zone.label)"
        removable
        @pick="(key: string) => onPick(zone.name, key)"
        @remove="(key: string) => intake.remove(zone.name, key)"
      />
    </c-drop-zone>
    <c-divider />
  </template>
  <input ref="picker" type="file" :accept="IMAGE_ACCEPT" multiple hidden @change="onPicked" />
</template>

<style lang="sass" scoped>
.c-image-input__head
  display: flex
  align-items: center
  justify-content: space-between
  height: size(icon-btn)

// an empty zone is one row of the panel's row height, as the references' zone
.c-image-input[data-empty] .c-image-input__head
  height: size(control-md)

.c-image-input__label
  +text(label)

.c-image-input__label_filled
  +tone(3)

// the rings and the remove badges are the colour of the surface under the stacks: the panel's
.c-image-input__circles
  --stack-ring: #{surface(panel)}
  margin-top: space(2)
</style>
