<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { hasParams } from '../../../entities/frame/index.ts';
import { canUpscaleFrame } from '../../../features/frame-actions/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import CPreviewActions from '../c-preview-actions/index.vue';
import CPreviewDetail from '../c-preview-detail/index.vue';
import CPreviewTitle from '../c-preview-title/index.vue';

import type { InfoNames } from '../../../entities/frame/index.ts';
import type { FrameHold } from '../../../features/frame-actions/index.ts';
import type { DetailListeners } from '../c-preview-detail/index.vue';
import type { Frame } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

// the action events (`ref`, `prompt`, `variants`, `refine`, `process`, `save`, `reveal`, `keep`, `restore`, `purge`) fall through to `c-preview-actions`
defineOptions({ inheritAttrs: false });

/**
 * The desktop preview's side panel: the title (and, from «Обране» or a collection, the frame's project under it, `project`) with «Застосувати параметри» (the head's one trailing icon; the view switch and «Назад» float over the stage), the scrolling info (the
 * parameters; or «Кадр недоступний» with a retry) and the action bar (the votes are not in it: they stand in the stage footer; the card's history is the stage's floating bar). An imported picture has no parameters to apply, so its head is the title
 * alone. It only draws and reports;
 * the listeners for the actions are put on it and reach `c-preview-actions` as they are. Its scroll area keeps its
 * wheel to itself (`overscroll-behavior: contain`): a scroll that hits its end stops there.
 */
withDefaults(
  defineProps<{
    title: string;
    /** The open frame, once loaded. */
    frame: Frame | undefined;
    /** The line that names the frame's project, when the viewer was opened from «Обране» or a collection (`projectLine`); under the title, in the secondary tone. */
    project?: string | undefined;
    names: InfoNames;
    /** What the info reports, handed on as it is; the title's copy goes the same way. */
    detailOn: DetailListeners;
    canRefine: boolean;
    /** Why «Деталізувати» is refused when `canRefine` is false; absent: the model cannot. */
    detailReason?: string | null;
    /** Why «У референси» is refused (the panel's model or stack takes no more); null: it works. */
    refReason?: string | null;
    /** What holds the open frame now (`useFrameHold`): the acts it blocks are refused with its words. */
    held?: FrameHold | null;
    /** The area mode is on: the action bar's buttons rest, refused with `WHILE_AREA`. */
    area?: boolean;
    /** The frame could not be loaded. */
    failed: boolean;
    /** The frame is in the trash: no comment field, and the action bar is the trash's. */
    trash?: boolean;
    /** This device may delete frames for good. */
    canPurge?: boolean;
    /** This device is the PC: «Показати в теці» is offered. */
    canReveal?: boolean;
    /** The panel is out of reach («На всю область» hides it): Tab passes over its controls. */
    inert?: boolean;
  }>(),
  {
    trash: false,
    canPurge: false,
    canReveal: true,
    held: null,
    detailReason: null,
    refReason: null,
    inert: false,
    area: false,
  },
);
const emit = defineEmits<{
  applyParams: [];
  copyParams: [];
}>();
</script>

<template>
  <div class="c-preview-side" :inert="inert || undefined">
    <header class="c-preview-side__head">
      <div class="c-preview-side__who">
        <c-preview-title
          class="c-preview-side__title"
          :name="title"
          :copyable="frame !== undefined"
          @copy="detailOn.copy"
        />
        <p
          v-if="project !== undefined"
          class="c-preview-side__project"
          data-testid="preview-project"
        >
          {{ project }}
        </p>
      </div>
      <c-icon-button
        v-if="frame !== undefined && hasParams(frame)"
        icon="params-apply"
        :label="t().applyParams"
        @click="emit('applyParams')"
      />
    </header>

    <div class="c-preview-side__scroll" tabindex="-1">
      <c-preview-detail
        :frame="frame"
        :names="names"
        :trash="trash"
        :failed="failed"
        v-on="detailOn"
      />
    </div>

    <c-preview-actions
      v-bind="$attrs"
      :has-request="frame === undefined || hasParams(frame)"
      :can-upscale="frame === undefined || canUpscaleFrame(frame)"
      :can-refine="canRefine"
      :detail-reason="detailReason"
      :ref-reason="refReason"
      :held="held"
      :area="area"
      :trash="trash"
      :can-purge="canPurge"
      :can-reveal="canReveal"
      @copy-params="emit('copyParams')"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-side
  display: flex
  flex-direction: column
  min-width: 0
  min-height: 0
  +hairline(left)

// the shared 52 px head, on the body's 16 px edge
.c-preview-side__head
  +panel-head
  // a wider gap than the other heads', so the name and the button do not run into each other
  gap: space(4)

// the title, and under it the project's line where the frame comes from another project («Обране», a collection); the head's height is fixed
.c-preview-side__who
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0

.c-preview-side__title
  +panel-title

.c-preview-side__project
  margin: 0
  +text(label, 2)
  +truncate

// the body's content edge stays at 16 px with or without a scrollbar, so the trailing icons never move
.c-preview-side__scroll
  flex: 1
  min-height: 0
  padding-block: space(3)
  padding-left: space(4)
  +scroll-gutter(space(4))
  overflow-y: auto
  overscroll-behavior: contain
  +custom-scroll
</style>
