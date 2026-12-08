<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { useWizardStore } from '../../../entities/environment/index.ts';
import { useSettings } from '../../../entities/settings/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import {
  CButton,
  CFacts,
  CIcon,
  CModalBox,
  CToastHost,
  useToastSurface,
} from '../../../shared/ui/index.ts';
import CFirstRunAgents from './c-first-run-agents/index.vue';
import CFirstRunLocal from './c-first-run-local/index.vue';
import CFirstRunServers from './c-first-run-servers/index.vue';
import CFirstRunStrip from './c-first-run-strip/index.vue';
import CFirstRunWall from './c-first-run-wall/index.vue';
import { firstRunLine, firstRunTitle } from './first-run-view.ts';
import { footerView } from './local-install-view.ts';
import { useLocalInstall } from './use-local-install.ts';

import type { WizardStep } from '../../../entities/environment/index.ts';

/**
 * `<c-first-run />` — the window that guides the first start (the app root draws it while `useWizardStore().step` is set and the settings are closed): an open book in a
 * `c-modal-box` (its layer, backdrop, keys and focus are the box's). The left page is the studio's own wallpapers turning behind the Onart O (`c-first-run-wall`); the phone folds the book to
 * the right page alone, no wallpapers. The right page holds three screens — «На цьому ПК» (the two engines and the two first models, one press installs what is missing), «Сервери» (an image service and the
 * assistant's server, each with its own key), «Агенти» (the way an agent connects) — under the strip of the steps, a heading with one line under it and, on the first screen, the card and its memory. What the screen holds
 * scrolls; the footer stays: «Не показувати» at the left (closes it for good, from any screen) and at the right «Назад» (from the second screen), then the way on — «Встановити · <GB>» with
 * «Пропустити крок» while the first screen is not started; «Далі» once it has started or holds a connection («Пропустити крок» while the servers screen holds none); «Готово» on the last. A card that does
 * not fit shows its alert word and the install stands quiet beside «Далі»; a drive short of room disables it. Esc and a press on the backdrop close it for now: the next start opens it on the screen it was on.
 * Every download it started goes on whichever screen he is on (the composables live with the window).
 */
const wizard = useWizardStore();
const install = useLocalInstall();
const settings = useSettings();
const phone = useMediaQuery(PHONE_QUERY);
const step = computed<WizardStep>(() => wizard.step ?? 'local');
const at = computed<1 | 2 | 3>(() =>
  step.value === 'local' ? 1 : step.value === 'servers' ? 2 : 3,
);
const words = () => w().web.pages.pSettings.firstRun;

/** The servers screen holds a connection: an image service whose key is stored, or a server of the assistant. */
const connected = computed(
  () =>
    (settings.data.value?.cloud?.providers ?? []).some((one) => one.keySet) ||
    (settings.data.value?.llm.servers?.length ?? 0) > 0,
);
/** An assistant of the studio's own is installed or on its way: the assistant's server does not take its source. */
const localAssistant = computed(() =>
  ['installed', 'queued', 'running'].includes(
    install.view.value.parts.find((part) => part.id === 'assistant')?.state ?? 'missing',
  ),
);
const footer = computed(() => footerView(at.value, install.view.value, connected.value));

/** One button of the footer's right end. */
interface Way {
  id: string;
  label: string;
  quiet: boolean;
  disabled: boolean;
  press: () => void;
}

/** The way back, the quiet install, the skip and the primary, in the order they stand; the last one is the way on. */
const ways = computed(() => {
  const view = footer.value;
  const list: Way[] = [];
  if (view.back) {
    list.push({
      id: 'back',
      label: w().common.back,
      quiet: true,
      disabled: false,
      press: () => {
        wizard.back();
      },
    });
  }
  if (view.quietInstall !== null) {
    list.push({
      id: 'install',
      label: view.quietInstall,
      quiet: true,
      disabled: false,
      press: () => {
        void install.install();
      },
    });
  }
  if (view.skip) {
    list.push({
      id: 'skip',
      label: words().skip,
      quiet: true,
      disabled: false,
      press: () => {
        wizard.next();
      },
    });
  }
  if (view.primary !== null) {
    const { kind, label, disabled } = view.primary;
    list.push({
      id: kind,
      label,
      quiet: false,
      disabled,
      press: () => {
        if (kind === 'install') {
          void install.install();
        } else {
          wizard.next();
        }
      },
    });
  }
  // the last stands first on a phone's footer and a quiet one bleeds out of the right line; the one before a quiet last closes the phone's second line
  return list.map((way, index) => ({
    ...way,
    last: index === list.length - 1,
    before: index === list.length - 2,
  }));
});

const modal = ref<InstanceType<typeof CModalBox> | null>(null);
const page = ref<HTMLElement | null>(null);
// the toasts stand on the right page, centred between the footer's two ends
useToastSurface(page);

/** Focus goes to the screen's one thing to press: the primary button of the footer. */
async function focusEntry(): Promise<void> {
  await nextTick();
  modal.value?.box?.querySelector<HTMLElement>('[data-first-run-primary]:not(:disabled)')?.focus({
    preventScroll: true,
  });
}

watch(() => wizard.step, focusEntry);
onMounted(() => {
  void focusEntry();
});
</script>

<template>
  <c-modal-box
    v-if="wizard.step !== null"
    ref="modal"
    :label="firstRunTitle(step)"
    size="book"
    backdrop-testid="first-run-backdrop"
    data-testid="first-run-box"
    @close="wizard.later()"
  >
    <div class="c-first-run">
      <div v-if="!phone" class="c-first-run__card" aria-hidden="true">
        <c-first-run-wall />
      </div>

      <div ref="page" class="c-first-run__page">
        <div class="c-first-run__scroll">
          <c-first-run-strip :step="step" />

          <header class="c-first-run__head">
            <h2 class="c-first-run__title" data-testid="first-run-title">
              {{ firstRunTitle(step) }}
            </h2>
            <p class="c-first-run__line" data-testid="first-run-line">{{ firstRunLine(step) }}</p>
            <div
              v-if="
                step === 'local' &&
                (install.view.value.gpu !== null || install.view.value.warning !== null)
              "
              class="c-first-run__facts"
              data-testid="first-run-facts"
            >
              <c-icon
                :name="install.view.value.warning === null ? 'gpu' : 'alert'"
                class="c-first-run__facts-icon"
                :class="{ 'c-first-run__facts-icon_warn': install.view.value.warning !== null }"
              />
              <c-facts v-if="install.view.value.gpu !== null" :parts="install.view.value.gpu" />
              <span v-else class="c-first-run__warn" role="alert" data-testid="first-run-warning">{{
                install.view.value.warning
              }}</span>
            </div>
          </header>

          <c-first-run-local
            v-if="step === 'local'"
            :view="install.view.value"
            :refusal="install.refusal.value"
            @retry="(id) => void install.retry(id)"
            @pick-folder="() => void install.changeFolder()"
          />
          <c-first-run-servers v-else-if="step === 'servers'" :local-assistant="localAssistant" />
          <c-first-run-agents v-else />
        </div>

        <footer class="c-first-run__footer">
          <c-button
            compact
            quiet
            class="c-first-run__flush"
            data-testid="first-run-dismiss"
            @click="wizard.dismiss()"
          >
            {{ words().dismiss }}
          </c-button>
          <span class="c-first-run__ways">
            <c-button
              v-for="way in ways"
              :key="way.id"
              compact
              :quiet="way.quiet"
              :disabled="way.disabled"
              :class="{
                'c-first-run__way_last': way.last,
                'c-first-run__way_bleed': way.quiet && way.last,
                'c-first-run__way_before': way.quiet && way.before,
              }"
              :data-first-run-primary="way.quiet ? undefined : ''"
              :data-testid="way.quiet ? `first-run-${way.id}` : 'first-run-primary'"
              :data-kind="way.id"
              @click="way.press"
            >
              {{ way.label }}
            </c-button>
          </span>
        </footer>
      </div>
    </div>
    <c-toast-host />
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the book: the left page the wallpapers', the right page the steps'
.c-first-run
  display: flex
  flex: 1
  min-height: 0

// the left page: the wallpapers fill it (it keeps the dark look in either theme); the phone has the steps alone
.c-first-run__card
  display: flex
  flex: none
  width: size(about-w)

// the right page: what the screen holds scrolls under a still footer, so the way on never leaves the window
.c-first-run__page
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0
  min-height: 0

// one left line for the strip, the head, the rows and the footer: 32 (16 on a phone); the right edge is the footer's, whether or not the page scrolls
.c-first-run__scroll
  flex: 1
  min-height: 0
  overflow-y: auto
  padding: space(8) 0 0 space(8)
  +scroll-gutter(space(8))
  +phone
    padding: space(4) 0 0 space(4)
    +scroll-gutter(space(4))

// the heading and its line 4 apart, the card's facts 4 below them, 24 under the whole head
.c-first-run__head
  display: flex
  flex-direction: column
  gap: space(1)
  margin-bottom: space(6)

.c-first-run__title
  margin: 0
  +text(figure)

.c-first-run__line
  margin: 0
  +text(body, 2)

.c-first-run__facts
  display: flex
  align-items: center
  gap: space(2)
  margin-top: space(1)
  color: icon-ink(2)
  +text(label)

.c-first-run__facts-icon_warn
  color: signal(warning)

.c-first-run__warn
  +text(label, 1)

.c-first-run__footer
  display: flex
  flex: none
  align-items: center
  justify-content: space-between
  gap: space(6)
  padding: space(8)
  // the phone: the primary takes the first line whole, the quiet ways share the second, «Не показувати» at its start
  +phone
    flex-wrap: wrap
    gap: space(3) space(2)
    padding: space(8) space(4) space(4)

// a quiet button's own inset bleeds outside the line, so its word stands on the window's one left line
.c-first-run__flush
  margin-inline-start: calc(-1 * #{space(3)})
  +phone
    margin-inline-end: auto

.c-first-run__ways
  display: flex
  align-items: center
  justify-content: flex-end
  gap: space(2)
  // the phone: the buttons join the footer's own line wrapping
  +phone
    display: contents

// a quiet way on at the line's end bleeds its own inset outside it
.c-first-run__way_bleed
  margin-inline-end: calc(-1 * #{space(3)})

// the phone: the way on (the primary, else «Пропустити крок») takes the first line whole; the way before it closes the second line
.c-first-run__way_last
  +phone
    flex: 1 0 100%
    order: -1
    margin-inline-end: 0

.c-first-run__way_before
  +phone
    margin-inline-end: calc(-1 * #{space(3)})
</style>
