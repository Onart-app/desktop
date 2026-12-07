<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, ref, watch } from 'vue';

import { PHONE_QUERY, useMediaQuery, useSettle } from '../../lib/index.ts';
import CButton from '../c-button/index.vue';
import CHubWord from '../c-hub-word/index.vue';
import CMoreMenu from '../c-more-menu/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import { pressedIcon } from '../icons/registry.ts';

import type { StatusRowView } from '../../lib/index.ts';
import type { MenuEntry } from '../c-menu/menu-model.ts';

/**
 * `<c-hub-installed test-prefix="lora" :row="statusRow(…)" :busy="false" @install @cancel @folder @remove @configure />` — the status row of a model's page, under the card, in every state and at the same place, so a state change fills what was there and nothing below moves. `row` (`statusRow`) decides
 * the state: `absent` «Не встановлено · 16,9GB» … «Встановити» (the one primary, white, with the `install` icon before the word; `busy` while its call is on its way); `running` «Завантаження · 42%» … «Зупинити»;
 * `installed` ✓ «Встановлено · 4,2GB», the `hand` icon «покладено вручну» (`placed`), the toggle «Налаштувати» (`configurable`, pressed while `configuring`; it emits `configure`) … «Відкрити теку» «Видалити» (a text button; a press deletes at once, the toast offers «Скасувати»). `row.blocked` is the reason
 * «Видалити» cannot work now («Іде генерація», «Модель асистента»): the button stays, reads in the tertiary tone, takes no press, and its tooltip is the reason. On the phone the row stays one line: «Відкрити теку» and «Видалити» (last, with the danger backing) move into one «⋯» at its end (`-more`; a blocked «Видалити» is a disabled row with the reason).
 * A button never breaks. When the button that holds focus gives way to the next state's, focus goes to the page (the nearest `tabindex="-1"` ancestor),
 * so the keys (Esc) keep working in the section. For about 400 ms (`useSettle`) after the state changes the row's buttons take no press: the next state's button stands under the cursor
 * of the one just pressed, and a second click of the same gesture must not undo it (a deleted model installed again). The page places it (`c-hub-detail`, `c-llm-card`). Test ids: `<test-prefix>-installed-row` (with `data-state`),
 * `-install`, `-cancel`, `-folder`, `-delete`, `-placed`, `-configure`, `-more`.
 */
const props = defineProps<{
  testPrefix: string;
  row: StatusRowView;
  /** The call behind «Встановити» is on its way. */
  busy?: boolean | undefined;
  /** The model is a file the user placed by hand: an icon after «Встановлено» says it. */
  placed?: boolean | undefined;
  /** The model has settings of its own: while it is installed the toggle «Налаштувати» opens them. */
  configurable?: boolean | undefined;
  /** The settings sub-page is open: the toggle stands pressed. */
  configuring?: boolean | undefined;
}>();
const emit = defineEmits<{
  install: [];
  cancel: [];
  folder: [];
  remove: [];
  configure: [];
}>();

const root = ref<HTMLElement | null>(null);
const host = ref<HTMLElement | null>(null);
const reason = computed(() => props.row.blocked);
const handMark = ref<HTMLElement | null>(null);
// a refused «Скасувати» or «Встановити» keeps its place; the tooltip says why
const cancelButton = ref<{ $el: HTMLElement } | null>(null);
const installButton = ref<{ $el: HTMLElement } | null>(null);

// the phone's row is short of room: «Відкрити теку» and «Видалити» go into one «⋯» at its end, «Видалити» last
const phone = useMediaQuery(PHONE_QUERY);
const folded = computed(() => phone.value && (props.row.folder || props.row.remove));
const moreEntries = computed<MenuEntry[]>(() => [
  ...(props.row.folder
    ? [{ value: 'folder', label: w().common.openFolder, icon: 'folder' as const }]
    : []),
  ...(props.row.remove
    ? [
        {
          value: 'remove',
          label: w().common.delete,
          icon: 'trash' as const,
          danger: true,
          ...(reason.value === null ? {} : { disabled: true, hint: reason.value }),
        },
      ]
    : []),
]);

/** A press right after a state change is the tail of the gesture that changed it. */
const { settled } = useSettle(() => props.row.state);

/** A press goes through once the row has settled. */
function press(button: 'install' | 'cancel' | 'folder'): void {
  if (!settled() || (button !== 'folder' && props.row.refused !== null)) {
    return;
  }
  if (button === 'install') {
    emit('install');
  } else if (button === 'cancel') {
    emit('cancel');
  } else {
    emit('folder');
  }
}

/** A press deletes at once (the toast undoes it); a button that cannot work now, or one pressed as the state changed, takes none. */
function remove(): void {
  if (reason.value === null && settled()) {
    emit('remove');
  }
}

/** A row of «⋯» does what its button would. */
function onMore(value: string): void {
  if (value === 'folder') {
    press('folder');
  } else {
    remove();
  }
}

// the buttons the row carries swap with the state (and a model partly here keeps «Видалити» in a state that stays `absent`): the one that held focus is gone after it, so the page takes the focus back
watch(
  () => [props.row.install, props.row.cancel, props.row.folder, props.row.remove].join(),
  async () => {
    const held = root.value?.contains(document.activeElement) === true;
    await nextTick();
    if (held && !root.value?.contains(document.activeElement)) {
      root.value?.closest<HTMLElement>('[tabindex="-1"]')?.focus();
    }
  },
  { flush: 'sync' },
);
</script>

<template>
  <div
    ref="root"
    class="c-hub-installed"
    :class="{ 'c-hub-installed_folded': folded }"
    :data-state="row.state"
    :data-testid="`${testPrefix}-installed-row`"
  >
    <span class="c-hub-installed__facts">
      <span class="c-hub-installed__state">
        <c-icon v-if="row.state === 'installed'" class="c-hub-installed__check" name="check" />
        {{ row.lead }}
      </span>
      <span v-if="row.size !== ''" class="c-hub-installed__size">{{ row.size }}</span>
      <c-hub-word
        v-if="row.word !== null"
        class="c-hub-installed__word"
        :word="row.word"
        :hint="row.hint"
      />
      <span
        v-if="placed === true && row.state === 'installed'"
        ref="handMark"
        class="c-hub-installed__placed"
        role="img"
        :aria-label="w().web.shared.lib.hubWords.placedByHand"
        :data-testid="`${testPrefix}-placed`"
      >
        <c-icon class="c-hub-installed__hand" name="hand" />
        <c-tooltip :target="handMark" :text="w().web.shared.lib.hubWords.placedByHand" />
      </span>
      <c-button
        v-if="configurable === true && row.state === 'installed'"
        compact
        quiet
        class="c-hub-installed__configure"
        :class="{ 'c-hub-installed__configure_on': configuring === true }"
        :aria-pressed="configuring === true"
        :data-testid="`${testPrefix}-configure`"
        @click="emit('configure')"
      >
        <c-icon :name="configuring === true ? pressedIcon('tune') : 'tune'" />
        {{ w().common.configure }}
      </c-button>
    </span>
    <span class="c-hub-installed__end">
      <c-button
        v-if="row.folder && !folded"
        compact
        quiet
        :data-testid="`${testPrefix}-folder`"
        @click="press('folder')"
      >
        {{ w().common.openFolder }}
      </c-button>
      <c-button
        v-if="row.cancel"
        ref="cancelButton"
        compact
        quiet
        :idle="row.refused !== null"
        :data-testid="`${testPrefix}-cancel`"
        @click="press('cancel')"
      >
        {{ w().common.stop }}
        <c-tooltip
          v-if="row.refused !== null"
          :target="cancelButton?.$el ?? null"
          :text="row.refused"
        />
      </c-button>
      <c-button
        v-if="row.install"
        ref="installButton"
        compact
        :busy="busy === true"
        :idle="row.refused !== null"
        :data-testid="`${testPrefix}-install`"
        @click="press('install')"
      >
        <c-icon :name="row.locked ? 'lock' : 'install'" />
        {{ w().common.install }}
        <c-tooltip
          v-if="row.refused !== null"
          :target="installButton?.$el ?? null"
          :text="row.refused"
        />
      </c-button>
      <span v-if="row.remove && !folded" ref="host" class="c-hub-installed__remove-host">
        <c-button
          compact
          danger
          class="c-hub-installed__remove"
          :aria-disabled="reason === null ? undefined : 'true'"
          :aria-label="reason === null ? undefined : `${w().common.delete}: ${reason}`"
          :data-testid="`${testPrefix}-delete`"
          @click="remove"
        >
          {{ w().common.delete }}
        </c-button>
        <c-tooltip :target="host" :text="reason ?? ''" />
      </span>
      <c-more-menu
        v-if="folded"
        :entries="moreEntries"
        :testid="`${testPrefix}-more`"
        by-touch
        @pick="onMore"
      />
    </span>
  </div>
</template>

<style lang="sass" scoped>
// the state, the size, the progress and the folder button stand in a line that wraps; the row's buttons keep its end (their own line when the others fill this one). The row is as high as a
// button in every state, so it never jumps when the state changes
.c-hub-installed
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) space(3)
  box-sizing: content-box
  min-height: size(control-sm)
  padding: space(2) space(4)
  +text(label, 2)

// the state, the size and the progress read as one run; it takes no box of its own until a narrow section gives the buttons their own line
.c-hub-installed__facts
  display: contents

.c-hub-installed__state
  display: inline-flex
  align-items: center
  gap: space(1)
  white-space: nowrap
  +tone(1)

.c-hub-installed__placed
  display: inline-flex
  flex: none
  align-items: center
  +tone(2, icon)

.c-hub-installed__hand
  width: size(icon-sm)
  height: size(icon-sm)

// the toggle of the settings sub-page: the quiet button; pressed it is a lit item (the control fill lifted)
.c-hub-installed .c-hub-installed__configure_on
  +lit
  +tone(1)

.c-hub-installed__check
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)

.c-hub-installed__size,
.c-hub-installed__word
  white-space: nowrap
  font-variant-numeric: tabular-nums

.c-hub-installed__end
  display: inline-flex
  align-items: center
  gap: space(2)
  margin-inline-start: auto

// the phone's row keeps «⋯» at its end on the first line: the folder and the delete are in it, and what does not fit beside it (the toggle «Налаштувати») wraps under the facts
.c-hub-installed_folded
  flex-wrap: nowrap
  align-items: flex-start

// every fact of the first line is as high as «⋯», so the line is one height whether or not the toggle wraps under it
.c-hub-installed_folded .c-hub-installed__state,
.c-hub-installed_folded .c-hub-installed__size,
.c-hub-installed_folded .c-hub-installed__placed,
.c-hub-installed_folded .c-hub-installed__word
  display: inline-flex
  align-items: center
  min-height: size(control-sm)

.c-hub-installed_folded .c-hub-installed__facts
  display: flex
  flex: 1 1 0
  flex-wrap: wrap
  align-items: center
  min-width: 0
  gap: space(1) space(3)

// a button never breaks
.c-hub-installed :deep(.c-button)
  flex: none
  white-space: nowrap

// a delete that cannot work now: the tertiary tone, no hover fill; the tooltip says why
.c-hub-installed__remove[aria-disabled='true']
  +still
  +tone(3)
</style>
