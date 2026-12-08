<script setup lang="ts">
import { PRODUCT_NAME } from '@onart/contracts';
import { computed, ref, watch } from 'vue';

import {
  notesDoc,
  notesFor,
  updateView,
  useQueuedFrames,
  useUpdateAct,
  useUpdateCheck,
  useUpdateInstalling,
  useUpdateRowAsk,
  useUpdateStatus,
} from '../../entities/update/index.ts';
import { useSettingsNav } from '../../features/settings-nav/index.ts';
import { f, language, w } from '../../shared/i18n/index.ts';
import { isLoopbackHost } from '../../shared/lib/index.ts';
import {
  CButton,
  CDoc,
  CEngineRow,
  COnartMark,
  CSettingsGate,
  CTooltip,
  CTopBlock,
} from '../../shared/ui/index.ts';
import { actLine } from './act-line.ts';

/**
 * The Onart block of «Застосунок», the page's main block (`c-top-block`) in the form of the engine rows of «Локальний рушій» (`c-engine-row`): the ring «O» at the engine logos' size, «Onart» with the running version,
 * one line under them that says what the last check found («Встановлено останню версію» with the check's time in its tooltip, «Доступна версія 0.2.0», «не вдалося перевірити», «оновлення не знайдено»), and at the right edge
 * «Подяки» (opens that section, as its row of the list does) and the one act, on the PC only: «Перевірити» while nothing newer stands, the white «Оновити» while a newer version stands (another device sees the facts and no act). While a newer version
 * stands its notes stand under the row, inside the block. A press starts the studio's act, and the line follows it: what it waits for, the download's percent, the check of the installer, the copies, the hand-over to the installer, or why it failed
 * before anything was changed; «Скасувати» ends it until the studio is stopped. An unreachable repository is a line, never a toast. The studio checks by itself at start and every 24 hours and tells the state in `update.status` events. The releases
 * are public: nothing here asks for a key. The top bar's «Оновити» opens the section and this block scrolls into view. The block is a free block of the section's `c-page`. Test ids: `settings-update`, `update-line`, `update-check`, `update-install`, `update-cancel`, `update-credits`, `update-notes`.
 */
const status = useUpdateStatus();
const check = useUpdateCheck();
const act = useUpdateAct();
const nav = useSettingsNav();
const view = computed(() =>
  status.data.value === undefined ? undefined : updateView(status.data.value),
);
const running = computed(() => status.data.value?.running ?? '');
// the notes as the update modal draws them: the reader's section of the release's text, as a document
const blocks = computed(() =>
  view.value?.available === undefined || view.value.available === null
    ? []
    : notesDoc(notesFor(view.value.available.notes, language.value)),
);
const text = () => w().web.widgets.cSettingsUpdate;
// another device draws the facts and no action: updating stops the studio and runs an installer on the PC
const onPc = isLoopbackHost(window.location.hostname);

// one flag, read by every entry to the update (the top bar's button too): while it stands nothing starts or checks another
const installing = useUpdateInstalling();
const frames = useQueuedFrames();
const reason = computed(() => (installing.value ? text().installing : ''));
const checkWrap = ref<HTMLElement | null>(null);
const installWrap = ref<HTMLElement | null>(null);
const lineEl = ref<HTMLElement | null>(null);

/** What the last check found, as the state line. */
const found = computed(() => {
  const current = view.value;
  if (current === undefined) {
    return '';
  }
  const at = current.checkedAt === null ? null : f().dayClock(current.checkedAt);
  if (current.checking) {
    return text().checking;
  }
  switch (current.kind) {
    case 'current':
      return text().latest;
    case 'available':
      return text().available(current.available?.version ?? '');
    case 'offline':
      return text().offline(at);
    case 'not-found':
      return text().notFound;
    default:
      return text().unchecked;
  }
});

/** The line while an update is under way, else what the last check found. */
const line = computed(() =>
  view.value === undefined
    ? ''
    : (actLine(view.value, running.value, frames.value, text()) ?? found.value),
);

/** The time of the last good check, said under the line while it says «latest»: the clock today, the day with it before. */
const checked = computed(() => {
  const at = view.value?.checkedAt ?? null;
  if (at === null || view.value?.kind !== 'current' || view.value.checking) {
    return '';
  }
  return new Date(at).toDateString() === new Date().toDateString()
    ? text().checkedAt(f().clock(at))
    : text().checkedOn(f().dayClock(at));
});

async function runCheck(): Promise<void> {
  try {
    await check();
  } catch {
    // the studio did not answer at all: the block keeps its last line, and a toast would only repeat what the connection banner says
  }
}

/** An act the studio refuses (none runs to begin with, or one already does) shows in the block's own line: the call needs no toast. */
async function runAct(call: () => Promise<void>): Promise<void> {
  try {
    await call();
  } catch {
    // the studio did not answer, or refused: the block keeps the state the status events tell
  }
}

// the top bar's update button asks for this block: once it is drawn it scrolls into view (the section's rows are longer than the window)
const rowAsk = useUpdateRowAsk();
const block = ref<{ $el: HTMLElement } | null>(null);
watch(
  [block, () => rowAsk.pending],
  ([drawn, asked]) => {
    if (drawn !== null && asked) {
      rowAsk.take();
      drawn.$el.scrollIntoView({ block: 'start' });
    }
  },
  { flush: 'post', immediate: true },
);
</script>

<template>
  <c-settings-gate :pending="status.isPending.value" :failed="false">
    <c-top-block v-if="view" ref="block" data-testid="settings-update">
      <c-engine-row engine="onart" :name="PRODUCT_NAME" :version="`v${running}`" wrap>
        <template #logo><c-onart-mark variant="o" size="logo" /></template>
        <template #sub>
          <span ref="lineEl" class="c-settings-update__line" data-testid="update-line">{{
            line
          }}</span>
          <c-tooltip :target="lineEl" :text="checked" />
        </template>
        <template #end>
          <c-button quiet compact data-testid="update-credits" @click="nav.choose('credits')">
            {{ text().credits }}
          </c-button>
          <template v-if="onPc">
            <c-button
              v-if="view.canCancel"
              quiet
              compact
              data-testid="update-cancel"
              @click="() => void runAct(act.cancel)"
            >
              {{ text().cancel }}
            </c-button>
            <span v-else-if="view.available" ref="installWrap" class="c-settings-update__act">
              <c-button
                compact
                :disabled="!view.canApply"
                data-testid="update-install"
                @click="() => void runAct(act.apply)"
              >
                {{ text().update }}
              </c-button>
              <c-tooltip :target="installWrap" :text="reason" />
            </span>
            <span v-else ref="checkWrap" class="c-settings-update__act">
              <c-button
                quiet
                compact
                :busy="view.checking"
                :disabled="view.checking || installing"
                data-testid="update-check"
                @click="() => void runCheck()"
              >
                {{ text().check }}
              </c-button>
              <c-tooltip :target="checkWrap" :text="reason" />
            </span>
          </template>
        </template>
      </c-engine-row>
      <div v-if="view.available" class="c-settings-update__notes" data-testid="update-notes">
        <span class="c-settings-update__heading">{{ text().notes(view.available.version) }}</span>
        <div class="c-settings-update__body" data-testid="update-notes-body">
          <c-doc :blocks="blocks" />
        </div>
      </div>
    </c-top-block>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
// the state line right under the name, in the label role
.c-settings-update__line
  +text(label)

// the wrapper holds the tooltip of a disabled button (a disabled button hears no hover of its own)
.c-settings-update__act
  display: flex
  align-items: center

// the notes: a heading and the author's text, wrapped, scrolling past a few lines, on the block's own inset
.c-settings-update__notes
  display: flex
  +page-padding
  padding-block: 0
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-settings-update__heading
  +text(label)

.c-settings-update__body
  max-height: size(field-max-h)
  overflow-y: auto
  overflow-wrap: anywhere
  +custom-scroll
</style>
