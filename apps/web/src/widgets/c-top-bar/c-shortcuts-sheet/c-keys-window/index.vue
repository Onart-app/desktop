<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import {
  platformKeys,
  SHORTCUT_GROUPS,
  SHORTCUT_TABS,
  shortcutKeys,
  shortcutsOfTab,
  useKeysUsed,
} from '../../../../shared/lib/index.ts';
import { CDivider, CIconButton, CKbd, CModalBox, CSegmented } from '../../../../shared/ui/index.ts';
import { passesFromKeysWindow } from '../../sheet-keys.ts';

/** The window's name: its accessible name and its tabs'. */
const TITLE = computed(() => w().web.widgets.cTopBar.keysWindow);

/** The tabs of the segmented well: where the keys apply. */
const TAB_OPTIONS = SHORTCUT_TABS.map((tab) => ({ value: tab.id, label: tab.title }));

/**
 * `<c-keys-window @close />` — the window of the studio's keys:a `c-modal-box` (the shared layer, the backdrop, Esc, Tab and
 * the focus given back are its). Tabs by the place the keys apply (anywhere, the gallery, the viewer), groups split by hairlines,
 * each row [label · keys]. A key already pressed in this browser reads in the primary tone, the others in the tertiary
 * (`useKeysUsed`). Mount it only while it is open; Esc or a press on the backdrop asks to close. Of the page's keys only those of
 * `passesFromKeysWindow` pass the box, focus inside it or outside: «?», which its owner closes on, and the keys of the whole window.
 */
defineProps<{
  /** Where focus goes back on close; by default what had it when the window opened. */
  returnTo?: Element | null | undefined;
}>();
const emit = defineEmits<{
  /** The window asks to close. */
  close: [];
}>();

const tab = ref<string>(SHORTCUT_TABS[0]?.id ?? '');
const used = useKeysUsed();
/** The groups of the chosen tab, each with its rows: the keys in the platform's words and whether they have been pressed. */
const groups = computed(() =>
  (SHORTCUT_TABS.find((one) => one.id === tab.value)?.groups ?? []).map((id) => ({
    id,
    title: SHORTCUT_GROUPS.find((group) => group.id === id)?.title ?? '',
    rows: shortcutsOfTab(tab.value, id).map((row) => ({
      id: row.id,
      label: row.label,
      keys: platformKeys(row.keys),
      used: used.value.has(row.id),
    })),
  })),
);
</script>

<template>
  <c-modal-box
    :label="TITLE"
    size="sheet"
    :pass-keys="passesFromKeysWindow"
    :return-to="returnTo"
    backdrop-testid="keys-window-backdrop"
    data-testid="shortcuts-sheet"
    @close="emit('close')"
  >
    <div class="c-keys-window">
      <div class="c-keys-window__head">
        <c-segmented
          v-model="tab"
          class="c-keys-window__tabs"
          :options="TAB_OPTIONS"
          :label="TITLE"
        />
        <c-icon-button
          class="c-keys-window__close"
          icon="close"
          :label="w().web.shared.ui.close"
          :kbd="shortcutKeys('control.back')"
          data-testid="keys-window-close"
          @click="emit('close')"
        />
      </div>
      <section
        v-for="(group, g) in groups"
        :key="group.id"
        class="c-keys-window__group"
        :aria-labelledby="`shortcuts-${group.id}`"
      >
        <c-divider v-if="g > 0" class="c-keys-window__rule" />
        <h3 :id="`shortcuts-${group.id}`" class="c-keys-window__title">
          {{ group.title }}
        </h3>
        <dl class="c-keys-window__rows">
          <div
            v-for="row in group.rows"
            :key="row.id"
            class="c-keys-window__row"
            :class="{ 'c-keys-window__row_used': row.used }"
            :data-used="row.used ? 'true' : undefined"
          >
            <dt class="c-keys-window__label">{{ row.label }}</dt>
            <dd class="c-keys-window__keys">
              <c-kbd :keys="row.keys" />
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the sheet: the tabs on top, then the groups of the chosen tab one under another
.c-keys-window
  // the window answers to its own width: a phone has no room for the tabs and the close icon in one line
  container: keys / inline-size
  display: flex
  flex-direction: column
  padding: space(4)

// the tabs' well keeps the width of its tabs; the close icon stands at the row's right end
.c-keys-window__head
  // one height for the well and the close icon (the well's)
  +row(control-md)
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(3)
  margin-bottom: space(3)

// too narrow for both in one line: the close icon takes the first line at the right and the well the whole next one, its tabs sharing the width
// with the least padding, so every tab shows its whole word and nothing scrolls sideways
+container-below(keys, keys-tabs)
  .c-keys-window__head
    justify-content: flex-end

  .c-keys-window__close
    order: -1

  .c-keys-window__tabs
    --well-item-pad: #{space(1)}
    display: flex
    flex: 1 1 100%

  .c-keys-window__tabs :deep(.c-segmented__item)
    flex: 1 1 auto

// groups are split by the inset hairline, with room on both sides
.c-keys-window__rule
  margin: space(3) 0

.c-keys-window__title
  padding: 0 0 space(1)
  +text(label, 3)

.c-keys-window__rows
  margin: 0

.c-keys-window__row
  display: grid
  grid-template-columns: minmax(0, 1fr) min-content
  align-items: center
  gap: space(3)
  min-height: space(6)

// a key already pressed is lit; the others wait in the tertiary tone. A label too long for the room wraps onto a second line (the row grows),
// so on a phone it never runs under its keycaps
.c-keys-window__label
  min-width: 0
  +text(body)
  +tone(3)

.c-keys-window__row_used .c-keys-window__label
  +tone(1)

// the keycaps are centred in a fixed box, so they sit on the label's centre in every row
.c-keys-window__keys
  display: flex
  align-items: center
  height: exception(keycap)
  margin: 0
</style>
