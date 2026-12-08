<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue';
import { RouterView, useRoute } from 'vue-router';

import { useSettingsKeys, useSettingsNav } from '../../features/settings-nav/index.ts';
import { useWizardStore } from '../../entities/environment/index.ts';
import { CLOUD_SECTION } from '../../entities/local-models/index.ts';
import { useCaptureGuard } from '../../entities/workspace/index.ts';
import { CFirstRun, PSettings } from '../../pages/p-settings/index.ts';
import { confirmOpen, underModal, useEngineStepAsk, useShiftHeld } from '../../shared/lib/index.ts';
import { CAgentStrip, CConfirm, CDragBadgeHost, CToastHost } from '../../shared/ui/index.ts';
import { CUpdateModal } from '../../widgets/c-update-modal/index.ts';
import CTextMenu from '../c-text-menu/index.vue';
import { useEnvironmentWatch } from '../environment-watch.ts';
import { useFollowStudioPort } from '../follow-port.ts';
import { useGalleryWatch } from '../gallery-watch.ts';
import { useLlmWatch } from '../llm-watch.ts';
import { useStarterAssistantWatch } from '../starter-assistant-watch.ts';
import { useDismissedWatch } from '../dismissed-watch.ts';
import { useLorasWatch } from '../loras-watch.ts';
import { useModelsWatch } from '../models-watch.ts';
import { useNativeMenuGuard } from '../native-menu.ts';
import { useNotesWatch } from '../notes-watch.ts';
import { useVersionsWatch } from '../versions-watch.ts';
import { useActDepth } from '../act-depth.ts';
import { useSingleLetterKeys } from '../single-letter-keys.ts';
import { useActKeys } from '../act-keys.ts';
import { useWindowDoorWiring } from '../window-door.ts';
import { useReloadKeys } from '../reload-keys.ts';
import { pageHasTopBar } from '../router.ts';
import { useShellQuestion } from '../shell-question.ts';
import { START_SPLASH, START_SPLASH_STILL } from '../start-splash.ts';
import CStartSplash from '../c-start-splash/index.vue';

// Ctrl+, opens the settings modal over whichever page is open
useSettingsKeys();
const settings = useSettingsNav();
// the first-run window stands aside while the settings are open, and returns when they close
const wizard = useWizardStore();
// «Завантажити рушій» on a door's toast asks for the engine step: the window shows only over the page, so an open settings window closes first;
// «Підключити сервер» (a PC with no video card) asks for the servers' section instead, whether or not the first run is on screen or was ended for good
const engineStep = useEngineStepAsk();
watch(
  () => engineStep.seq,
  () => {
    if (engineStep.serve() === 'connect-server') {
      settings.open('other', CLOUD_SECTION);
      return;
    }
    if (settings.isOpen.value) {
      settings.close();
    }
    wizard.show('local');
  },
);
// the first-run wizard and the «Рушій встановлено» toast
useEnvironmentWatch();
// the page follows the studio when its port moves live
useFollowStudioPort();
// the «Моделі завантажено» toast
useModelsWatch();
// a failure dismissed in the downloads window leaves every catalog's row
useDismissedWatch();
// the «LoRA завантажено» toast
useLorasWatch();
// the «Модель завантажено» toast
useLlmWatch();
// the first run's assistant becomes the chosen one when its file lands, the window open or not
useStarterAssistantWatch();
// the «Галерею перенесено» toast
useGalleryWatch();
// the «Claude залишив нотатку» toast
useNotesWatch();
// the «2 нові версії» toast of an edit (the card's tile only counts them)
useVersionsWatch();
useNativeMenuGuard();
// a window that loads shows no workspace until the studio page mounts and says otherwise: the shell is told «not shown» first (a reload on another page never keeps the window hidden)
useCaptureGuard();
// Ctrl+R and F5 reload the page: the app window has no menu to do it
useReloadKeys();
// Ctrl+Z and Ctrl+Shift+Z / Ctrl+Y: the action history
useActKeys();
// the depth of that history is a setting
useActDepth();
// whether keys of one letter or digit act is a setting too
useSingleLetterKeys();
// an agent acts in this window: its commands, and the front's errors sent to the studio
useWindowDoorWiring();
// the one Shift of the SPA listens from the first moment, so a menu that opens with Shift already down knows it
useShiftHeld();
// the Electron shell asks its warnings (work a stop would lose) with this page's own confirm, and takes the answer back
const { open: questionOpen, words: questionWords, confirm: confirmQuestion } = useShellQuestion();
// the Onart intro over the app on the first load in a window: provided by `createStudioApp({ splash: true })`
const splashReady = inject(START_SPLASH, undefined);
const splashOn = ref(splashReady !== undefined);
// the shell's start page already played the intro in this window (`intro=played`): the splash holds the still wordmark
const splashStill = inject(START_SPLASH_STILL, false);
// a page that owns a top bar makes what lies under it inert itself (`underModal`); any other page is inert as a whole under a modal
// (the first-run window is one), and every page is under the intro
const route = useRoute();
const pageInert = computed(() => splashOn.value || (underModal.value && !pageHasTopBar(route)));
</script>

<template>
  <!-- the page stays mounted under a modal or a confirmation (the first-run window is one): inert as a whole, or below its top bar
       when it owns one; the intro makes it all inert. The settings window turns inert under a confirmation that stands over it -->
  <div class="c-app-root__page" :inert="pageInert ? true : undefined">
    <RouterView />
  </div>
  <p-settings
    v-if="settings.isOpen.value && settings.available.value"
    :inert="confirmOpen ? true : undefined"
  />
  <c-first-run v-else-if="wizard.open && !splashOn" />
  <!-- the notice of a newer release stands aside from the intro, the first run and the settings, and opens once they are gone -->
  <c-update-modal v-if="!splashOn && !wizard.open && !settings.isOpen.value" />
  <c-toast-host />
  <c-drag-badge-host />
  <c-agent-strip />
  <c-text-menu />
  <c-confirm
    v-model:open="questionOpen"
    :title="questionWords.title"
    :confirm-label="questionWords.confirmLabel"
    :cancel-label="questionWords.cancelLabel"
    @confirm="confirmQuestion()"
  />
  <c-start-splash
    v-if="splashOn && splashReady"
    :ready="splashReady"
    :still="splashStill"
    @done="splashOn = false"
  />
</template>

<style lang="sass" scoped>
// the wrapper only carries `inert`: it adds no box of its own
.c-app-root__page
  display: contents
</style>
