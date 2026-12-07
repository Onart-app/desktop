<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { nextTick, ref, watch } from 'vue';

import { focusBack, isEscape, isTab, trapTab, useConfirmOpen } from '../../lib/index.ts';
import CButton from '../c-button/index.vue';

/**
 * `<c-confirm v-model:open title="Видалити назавжди 3 кадри?" confirm-label="Видалити назавжди" @confirm="…" />` —
 * the studio's one confirmation, for the one kind of action that cannot be undone (everything else
 * runs at once and offers «Скасувати» in a toast). A small panel in the middle of the screen over a dimmed page —
 * a bottom sheet on the phone — with a question and two choices: «Скасувати» (quiet; it has the focus, so a key press
 * never confirms by accident) and the destructive action (`danger`). Esc, a press outside and «Скасувати» close it
 * and do nothing; the destructive choice closes it and emits `confirm`. Tab stays inside, and focus goes back to
 * what had it (also when the host closes it through the model). The panel is `alertdialog`, so the gallery's keys stay out of it, and
 * while it is open the page and the settings window behind it are `inert` (`confirmOpen`), so focus cannot escape to them.

 * The second kind of question is the one with a choice and nothing to lose («Відновити» asks for the
 * project): `:danger="false"` makes the action the filled primary button, `initial="confirm"` puts the focus on it (Enter
 * does it at once), and the default slot holds the choice (a `c-cell-select`) under the question. Tab walks the slot's
 * controls and the two buttons and stays inside. The dialog is 360 px and grows with its content (a long name) up to
 * 540 px; the slot's `c-cell-select` is full width with its text on the title's line. `fixed` keeps it at the 540 px a pick
 * could grow it to, and the cell cuts a long name (its tooltip says it whole), so a dialog whose pick changes the choices never
 * changes size under the pointer (the keep dialog). `top` does the same for the height: the panel hangs from a fixed top
 * (the phone's sheet stays at the bottom) and grows downward, so a pick that adds or drops a choice never moves the ones above it.
 * `initial="field"` puts the focus in the slot's first text field with its
 * whole value selected (a dialog that exists to edit one value: Ctrl+V replaces it, Enter in the field is the host's).
 * `keep` makes the action leave the dialog open, for a host whose call can be refused: it closes the dialog itself (the
 * model) on success, and `busy` marks the action while the call runs (the dialog then stays: Esc, the scrim and «Скасувати»
 * do nothing; when the call ends and the dialog stays, the focus the disabled action lost goes back to the initial choice, so Tab and
 * Esc work). `focusInitial()` (exposed) puts the
 * focus back on the initial button, which a host calls after a pick in the slot so Enter confirms.
 */
const props = withDefaults(
  defineProps<{
    /** The question, said whole («Видалити назавжди 3 кадри?»). */
    title: string;
    /** The destructive choice's label: the verb of the action. */
    confirmLabel: string;
    /** The harmless choice's label. */
    cancelLabel?: string;
    /** The action cannot be undone: drawn in the danger ink and never focused first. Default true. */
    danger?: boolean;
    /** Which choice has the focus when it opens: `cancel` (default), `confirm` (a question with nothing to lose) or `field` (the slot's text field, selected). */
    initial?: 'cancel' | 'confirm' | 'field';
    /** Always the widest size (540 px or the window less a gutter); a long name in the slot is cut, not wrapped. */
    fixed?: boolean;
    /** The panel hangs from a fixed top and grows downward (a dialog whose picks add or drop choices); the phone's sheet is unchanged. */
    top?: boolean;
    /** The action does not close the dialog: the host does, when its call is done. */
    keep?: boolean;
    /** The action's call runs: its button is busy and nothing closes the dialog. */
    busy?: boolean;
    /** The action cannot be taken yet (a choice in the slot is still to make): its button is disabled and Enter does nothing. */
    disabled?: boolean;
  }>(),
  {
    danger: true,
    initial: 'cancel',
    fixed: false,
    top: false,
    keep: false,
    busy: false,
    disabled: false,
  },
);

const emit = defineEmits<{
  /** The destructive choice was made; the dialog is closed already. */
  confirm: [];
}>();

const open = defineModel<boolean>('open', { default: false });

const panel = ref<HTMLElement | null>(null);
let before: HTMLElement | null = null;

// the page behind is inert while a confirmation is open (the app root reads `confirmOpen`)
useConfirmOpen(() => open.value);

function close(restoreFocus = true): void {
  if (props.busy) {
    return;
  }
  open.value = false;
  const back = before;
  before = null;
  if (restoreFocus && back?.isConnected === true) {
    // the page is inert until the closed dialog has rendered: only then can the focus go back to it
    void nextTick(() => {
      focusBack(back);
    });
  }
}

function confirm(): void {
  if (props.busy || props.disabled) {
    return;
  }
  if (!props.keep) {
    close();
  }
  emit('confirm');
}

watch(
  open,
  async (shown) => {
    if (!shown) {
      // closed through the model (a `keep` host's success): the focus fell to the page, so it goes back to what had it,
      // unless the host put it somewhere itself
      const back = before;
      before = null;
      await nextTick();
      if (back?.isConnected === true && document.activeElement === document.body) {
        focusBack(back);
      }
      return;
    }
    before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    await nextTick();
    focusInitial();
  },
  { immediate: true },
);

// a refused call ends and the dialog stays: the disabled action dropped the focus to the page, so it goes back inside
watch(
  () => props.busy,
  async (running) => {
    if (running) {
      return;
    }
    await nextTick();
    if (open.value && panel.value?.contains(document.activeElement) === false) {
      focusInitial();
    }
  },
);

/** Puts the focus on the initial choice again (after a pick in the slot closed its menu and sent the focus to its cell). */
function focusInitial(): void {
  if (props.initial === 'field') {
    const field = panel.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input, textarea',
    );
    field?.focus({ preventScroll: true });
    field?.select();
    return;
  }
  // a disabled initial button cannot take the focus: the slot's first control does, so Esc and Tab stay in the dialog
  const initial = panel.value?.querySelector<HTMLElement>('[data-confirm-initial]:not(:disabled)');
  (initial ?? panel.value?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({
    preventScroll: true,
  });
}

defineExpose({ focusInitial });

function onKeydown(event: KeyboardEvent): void {
  if (isEscape(event)) {
    event.preventDefault();
    event.stopPropagation();
    close();
  } else if (isTab(event)) {
    // the controls of the slot (buttons, text fields, tab stops) and the two buttons, in document order: Tab walks between them and never leaves the dialog
    trapTab(event, panel.value);
  }
}
</script>

<template>
  <teleport to="body">
    <div v-if="open" class="c-confirm__scrim" data-testid="confirm-scrim" @click="close()"></div>
    <div
      v-if="open"
      ref="panel"
      class="c-confirm"
      :class="{ 'c-confirm_fixed': props.fixed, 'c-confirm_top': props.top }"
      role="alertdialog"
      aria-modal="true"
      :aria-label="props.title"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <p class="c-confirm__title">{{ props.title }}</p>
      <slot />
      <div class="c-confirm__actions">
        <c-button
          quiet
          compact
          :data-confirm-initial="props.initial === 'cancel' ? '' : undefined"
          @click="close()"
        >
          {{ props.cancelLabel ?? w().common.cancel }}
        </c-button>
        <c-button
          :danger="props.danger"
          :busy="props.busy"
          :disabled="props.busy || props.disabled"
          compact
          :data-confirm-initial="props.initial === 'confirm' ? '' : undefined"
          data-testid="confirm-action"
          @click="confirm"
        >
          {{ props.confirmLabel }}
        </c-button>
      </div>
    </div>
  </teleport>
</template>

<style lang="sass" scoped>
$grown-w: min(#{size(confirm-w) * 1.5}, calc(100vw - #{space(8)}))
// the dialog's own padding, which a full-width cell takes back
$bleed: calc(-1 * #{space(4)})
// where a `top` dialog hangs from: 15 % of the window, within 32 and 128 px
$hang: clamp(#{space(8)}, 15vh, 128px)

.c-confirm__scrim
  +sheet-scrim
  app-region: no-drag
  -webkit-app-region: no-drag

// centred without a transform (the entrance animation owns it): a fixed box with auto margins, in the area under the top bar
.c-confirm
  +menu-surface
  +below-bar
  z-index: z(menu)
  app-region: no-drag
  -webkit-app-region: no-drag
  display: flex
  flex-direction: column
  gap: space(4)
  // 360 px, and wider when its content is (a long project name in the choice), up to 540 px or the window less a gutter
  width: fit-content
  min-width: size(confirm-w)
  max-width: $grown-w
  height: fit-content
  margin: auto
  padding: space(4)
  +animate(c-menu-in)
  &:focus-visible
    outline: none
  +phone
    +sheet
    min-width: 0
    margin: 0
    padding: space(4)
    padding-bottom: safe-bottom(space(4))

// hangs from a fixed top and grows downward
.c-confirm_top
  margin: $hang auto auto
  +phone
    margin: 0

// a `c-field` cell in the slot (a path to edit) takes the padding back the same way: its label, value and trailing button
// line up with the title and the buttons
.c-confirm :deep(.c-field_cell)
  margin-inline: $bleed

// a `c-cell-select` in the slot: its 16 px padding would put the text 32 px in, so it takes the dialog's padding back
// (the hover tint then runs edge to edge and the text lines up with the title and the buttons); a long name wraps, never cut
.c-confirm :deep(.c-cell-select_cell)
  margin-inline: $bleed

.c-confirm :deep(.c-cell-select__value)
  white-space: normal
  overflow-wrap: anywhere

// the widest size from the start: a pick in the slot never resizes (and so never moves) the dialog; the cell cuts a long name
.c-confirm_fixed
  width: $grown-w
  +phone(width, auto)
  :deep(.c-cell-select__value)
    white-space: nowrap
    overflow-wrap: normal

.c-confirm__title
  +text(value)

// the choices sit at the right edge, the harmless one first; on the phone they stack in the same order (the harmless one on top)
.c-confirm__actions
  display: flex
  justify-content: flex-end
  gap: space(2)
  +phone
    flex-direction: column
    > *
      width: 100%
      height: size(touch-target)
</style>
