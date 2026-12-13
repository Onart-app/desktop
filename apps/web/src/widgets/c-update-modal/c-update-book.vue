<script setup lang="ts">
import { computed } from 'vue';

import { notesDoc, notesFor } from '../../entities/update/index.ts';
import { language, w } from '../../shared/i18n/index.ts';
import {
  CBook,
  CButton,
  CDoc,
  CFacts,
  CIcon,
  CModalBox,
  CProgress,
} from '../../shared/ui/index.ts';
import { bookView } from './book-view.ts';

import type { NoticeRelease } from '../../entities/update/index.ts';
import type { UpdateStatus } from '@onart/contracts';

/**
 * `<c-update-book :status :release :on-pc :queued />` — the update window as an open book in a `c-modal-box` (its layer, backdrop, Esc, Tab and focus are
 * the box's): the left page the book's cover (`c-book`), the right page the head (the title and the release's facts), the release's news in the device's
 * language drawn as a document, in a scroll that fills the page between head and foot and never grows the window, and the foot (`bookView`): «Пізніше» and,
 * on the PC, «Оновити»; once pressed, the act's true step and its bar take the buttons' place, with «Скасувати» while the act may be ended; a failure says its
 * reason and offers «Спробувати знову»; the new version running says «Готово». Another device sees the same facts and the progress, and no act.
 * `install` is «Оновити» and «Спробувати знову», `cancel` «Скасувати», `close` every way out. Test ids: `update-modal`, `update-modal-notes`, `update-modal-later`,
 * `update-modal-install`, `update-modal-act`, `update-modal-cancel`, `update-modal-retry`, `update-modal-done`.
 */
const props = defineProps<{
  status: UpdateStatus;
  /** The release the news are of (the status holds none once the new version runs). */
  release: NoticeRelease;
  /** The PC acts; another device only sees. */
  onPc: boolean;
  /** How many frames the studio holds (the waiting line counts them). */
  queued: number;
}>();
const emit = defineEmits<{ install: []; cancel: []; close: [] }>();

const view = computed(() => bookView(props.status, props.release, props.onPc, props.queued));
const foot = computed(() => view.value.foot);
const blocks = computed(() => notesDoc(notesFor(props.release.notes, language.value)));
</script>

<template>
  <c-modal-box
    :label="view.title"
    size="book"
    backdrop-testid="update-modal-backdrop"
    data-testid="update-modal"
    @close="emit('close')"
  >
    <c-book>
      <template #head>
        <div class="c-update-book__head">
          <h2 class="c-update-book__title">{{ view.title }}</h2>
          <c-facts class="c-update-book__facts" :parts="view.facts" />
        </div>
      </template>

      <template #body>
        <div data-testid="update-modal-notes">
          <c-doc :blocks="blocks" />
        </div>
      </template>

      <template #foot>
        <template v-if="foot.kind === 'failed'">
          <span class="c-update-book__failed" role="alert">
            <c-icon name="alert" class="c-update-book__alert" />
            <span>{{ foot.reason }}</span>
          </span>
          <c-button
            v-if="foot.retry"
            compact
            class="c-update-book__retry"
            data-testid="update-modal-retry"
            @click="emit('install')"
          >
            {{ w().common.retry }}
          </c-button>
        </template>

        <template v-else-if="foot.kind === 'act'">
          <span class="c-update-book__act" data-testid="update-modal-act">
            <span class="c-update-book__step">
              <span>{{ foot.line.text }}</span>
              <span v-if="foot.line.percent !== null" class="c-update-book__percent">{{
                foot.line.percent
              }}</span>
            </span>
            <c-progress :value="foot.line.value" :label="foot.line.text" />
          </span>
          <c-button
            v-if="foot.cancel"
            compact
            quiet
            class="c-update-book__bleed"
            data-testid="update-modal-cancel"
            @click="emit('cancel')"
          >
            {{ w().web.widgets.cSettingsUpdate.cancel }}
          </c-button>
        </template>

        <span v-else-if="foot.kind === 'done'" class="c-update-book__end">
          <c-button
            compact
            class="c-update-book__way"
            data-testid="update-modal-done"
            @click="emit('close')"
          >
            {{ w().common.done }}
          </c-button>
        </span>

        <template v-else>
          <c-button
            compact
            quiet
            class="c-update-book__flush"
            data-testid="update-modal-later"
            @click="emit('close')"
          >
            {{ w().web.widgets.cUpdateModal.later }}
          </c-button>
          <c-button
            v-if="foot.install"
            compact
            :disabled="!foot.enabled"
            class="c-update-book__way"
            data-testid="update-modal-install"
            @click="emit('install')"
          >
            {{ w().web.widgets.cSettingsUpdate.update }}
          </c-button>
        </template>
      </template>
    </c-book>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the title and its facts 4 apart
.c-update-book__head
  display: flex
  flex-direction: column
  gap: space(1)

.c-update-book__title
  margin: 0
  +text(figure)

.c-update-book__facts
  +text(body, 2)

// a quiet button at the left line hangs its own inset out of it, so its word stands on the window's one left line
.c-update-book__flush
  +words-on-line(space(3), left)

// a quiet button at the right line hangs its own inset out of it; on the phone it stands at the line's end
.c-update-book__bleed
  +words-on-line(space(3), right)
  +phone(margin-inline-start, auto)

// the phone: the primary takes the first line whole
.c-update-book__way
  +phone
    flex: 1 0 100%
    order: -1

// «Готово» alone stands at the line's end
.c-update-book__end
  display: flex
  flex: 1
  justify-content: flex-end

// the phone: the failure's reason first, the way to try again under it, the line whole
.c-update-book__retry
  +phone
    flex: 1 0 100%

// the act: its step over its bar, 8 apart, as wide as the foot leaves
.c-update-book__act
  display: flex
  flex: 1
  flex-direction: column
  gap: space(2)
  min-width: 0
  +phone
    flex: 1 0 100%

.c-update-book__step
  display: flex
  align-items: baseline
  justify-content: space-between
  gap: space(3)
  +text(label, 2)

.c-update-book__percent
  flex: none
  font-variant-numeric: tabular-nums
  color: text-ink(1)

.c-update-book__failed
  display: flex
  flex: 1
  align-items: center
  gap: space(2)
  min-width: 0
  +text(label, 1)
  +phone
    flex: 1 0 100%

.c-update-book__alert
  flex: none
  color: signal(danger)
</style>
