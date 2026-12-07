<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { useWizardStore } from '../../../entities/environment/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CButton, CModalBox, useToastSurface } from '../../../shared/ui/index.ts';
import { CAgentStep } from '../../../widgets/c-settings-agent/index.ts';
import { CRootFolder } from '../../../widgets/c-settings-app/index.ts';
import { CEngineStep } from '../../../widgets/c-settings-environment/index.ts';
import { CSettingsFolders } from '../../../widgets/c-settings-folders/index.ts';
import CFirstRunDoors from './c-first-run-doors/index.vue';
import CFirstRunStrip from './c-first-run-strip/index.vue';
import { firstRunLine, firstRunPicture, firstRunTitle } from './first-run-view.ts';
import { useStarterAssistant } from './use-starter-assistant.ts';

/**
 * `<c-first-run />` — the window that guides the first start (the app root draws it while `useWizardStore().step` is set and the settings
 * are closed): a `c-modal-box` of one column (its layer, backdrop, keys and focus are the box's) built from the settings' own rows, no lead lines. Three steps,
 * each opening on its own picture (drawn for the app, with its own soft glow; a step change swaps it with a short fade), then the strip of the steps (`c-first-run-strip`, a bar and the name of each) above a heading (the `figure` role, 20/600) with one line under it, the body and a footer on the rows' own 16 px inset: «Не показувати» at the left (closes it for good, from any
 * step), and at the right «Назад» (quiet, from the second step: the step before) and «Далі» («Готово» on the last; plain while the engine screen holds the white download, so a screen has one primary). The body keeps one height on every step.
 * The engine (`c-engine-step`: the hardware banner when it has
 * something to say, `c-root-folder` under it, the engine's row, its folder), the models (`c-first-run-doors`: the two starter rows, the image model and the assistant, each with its size and download, then the doors to the image models, the assistant and the servers) and the agents
 * (`c-agent-step`). A door into the settings hides the window and it returns on the same step when the settings close. Esc and a press on the backdrop close it for now.
 */
const wizard = useWizardStore();
// the assistant the models screen offers lives with the window: a download it started ends in the chosen assistant on whichever step he is
const assistant = useStarterAssistant();
const step = computed(() => wizard.step ?? 'engine');
const first = computed(() => wizard.step === 'engine');
const last = computed(() => wizard.step === 'agents');
/** The engine screen holds a white primary of its own (the download): the way on is then a plain button, one primary a screen. */
const enginePrimary = ref(false);
const primaryElsewhere = computed(() => step.value === 'engine' && enginePrimary.value);

const modal = ref<InstanceType<typeof CModalBox> | null>(null);
// the toasts stand inside this window
useToastSurface(computed(() => modal.value?.box ?? null));

// the engine's folder row: the settings' own, so a pick or a change made anywhere reads from the settings query
const folders = ref<InstanceType<typeof CSettingsFolders> | null>(null);
// the shell's «Тека Onart» row, and the folder it holds while it is drawn: the folders' own Onart row yields to it when both hold one folder
const shellRoot = ref<InstanceType<typeof CRootFolder> | null>(null);
const shellPath = ref<string | null>(null);

/** Focus goes to the step's one thing to press: the download button, else the way on. */
async function focusEntry(): Promise<void> {
  await nextTick();
  const target =
    modal.value?.box?.querySelector<HTMLElement>('[data-env-primary]:not(:disabled)') ??
    modal.value?.box?.querySelector<HTMLElement>('[data-first-run-next]');
  target?.focus({ preventScroll: true });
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
    size="column"
    backdrop-testid="first-run-backdrop"
    data-testid="first-run-box"
    @close="wizard.later()"
  >
    <div class="c-first-run">
      <div class="c-first-run__art" aria-hidden="true">
        <img
          :key="step"
          class="c-first-run__picture"
          :src="firstRunPicture(step)"
          alt=""
          data-testid="first-run-picture"
          :data-step="step"
        />
      </div>
      <c-first-run-strip :step="step" />
      <div class="c-first-run__head">
        <h2 class="c-first-run__title" data-testid="first-run-title">
          {{ firstRunTitle(step) }}
        </h2>
        <p class="c-first-run__line" data-testid="first-run-line">{{ firstRunLine(step) }}</p>
      </div>
      <div class="c-first-run__body">
        <c-engine-step
          v-if="step === 'engine'"
          @change="() => void folders?.change('root')"
          @primary="(shown) => (enginePrimary = shown)"
        >
          <c-root-folder ref="shellRoot" @place="(path) => (shellPath = path)" />
          <template #place>
            <c-settings-folders
              ref="folders"
              :keys="['root', 'engine']"
              :besides="shellPath"
              @beside="() => void shellRoot?.change()"
            />
          </template>
        </c-engine-step>
        <c-first-run-doors v-else-if="step === 'models'" :assistant="assistant" />
        <c-agent-step v-else />
      </div>
      <footer class="c-first-run__footer">
        <c-button compact quiet data-testid="first-run-dismiss" @click="wizard.dismiss()">
          {{ w().web.pages.pSettings.firstRun.dismiss }}
        </c-button>
        <span class="c-first-run__way">
          <c-button v-if="!first" compact quiet data-testid="first-run-back" @click="wizard.back()">
            {{ w().common.back }}
          </c-button>
          <c-button
            compact
            :quiet="primaryElsewhere"
            data-first-run-next
            data-testid="first-run-next"
            @click="wizard.next()"
          >
            {{
              last ? w().web.pages.pSettings.firstRun.done : w().web.pages.pSettings.firstRun.next
            }}
          </c-button>
        </span>
      </footer>
    </div>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the window's content fills the box and gives it its padding and gaps; the footer rests on the box's bottom edge
.c-first-run
  display: flex
  flex: 1
  flex-direction: column
  gap: space(3)
  padding: space(8)

// the step's picture opens the window: it carries its own soft glow (inside the drawing), so the window adds none; a step change swaps it with a short fade
.c-first-run__art
  display: flex
  flex: none
  align-items: center
  justify-content: center
  height: size(first-run-art)
  pointer-events: none
  user-select: none
  +phone
    height: size(first-run-art-phone)

.c-first-run__picture
  display: block
  height: 100%
  width: auto
  max-width: 100%
  +animate(c-fade-in, slow)

// the heading and the line under it stand on the rows' own 16 px inset, so the column has one text edge
.c-first-run__head
  display: flex
  flex-direction: column
  gap: space(1)
  padding: 0 space(4)

.c-first-run__title
  +text(figure)

.c-first-run__line
  margin: 0
  +text(body)
  color: text-ink(2)

.c-first-run__body
  display: flex
  flex-direction: column

.c-first-run__footer
  display: flex
  align-items: center
  justify-content: space-between
  // the footer rests on the box's bottom edge whatever the screen's height
  margin-top: auto
  // the rows' own inset (16 px), so the buttons end on the line the rows' content does
  padding: space(3) space(4) 0

// the way on and the way back stand together on the right edge
.c-first-run__way
  display: flex
  align-items: center
  gap: space(2)
</style>
