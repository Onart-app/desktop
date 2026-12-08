import { computed, onMounted } from 'vue';

import {
  bannerOf,
  environmentView,
  llamaView,
  queueBusy,
  useEngineQueue,
  useEnvironment,
  useHardware,
} from '../../entities/environment/index.ts';
import { useRemoteRights, useSettings, useSettingSwitch } from '../../entities/settings/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useEngineLines } from './use-engine-lines.ts';
import { useEnvironmentActions } from './use-environment-actions.ts';

/**
 * What the engine's rows draw and do, for the section: the layout of the status (`environmentView`,
 * with the queue and the hardware check as context), the primary button's press and the actions. The form follows the device, not the
 * width: a device that is not this PC reads the facts, and presses the engine's acts only while the right «Налаштування» is on for it (until then the button is
 * disabled with the reason, `view.refused`). Opening the rows reads the status and the hardware afresh,
 * so an engine deleted by hand reads as absent and a new card or driver is seen, with nothing downloaded.
 * `local` is the section's switch «Локальна генерація» (`engine.local`): `shown` while no engine is installed and the PC is not one with no
 * video card, `on` follows the settings, `pick` is one `settings.set`; off, the view offers no download.
 */
export function useEngineView() {
  const env = useEnvironment();
  const hardware = useHardware();
  const actions = useEnvironmentActions();
  const { system, start } = actions;
  const remote = useRemoteRights();
  const settings = useSettings();
  const acts = useSettingActs();
  const stored = computed(() => settings.data.value?.engine?.local !== false);
  const { on: localOn, pickSwitch: pickLocal } = useSettingSwitch(stored, (next) =>
    acts.act({ engine: { local: next } }, w().web.entities.environment.localToggled(next)),
  );
  const localShown = computed(
    () => env.data.value?.state === 'not-installed' && hardware.value?.tier !== 'none',
  );
  // the engine's flags can name paths of the PC, so like the folder, the first-run step and the report they stay this PC's whatever the rights say
  const readOnly = !remote.onPc;
  const guest = !remote.onPc;

  // an install's own events carry its status: a read mid-install could only roll its steps back
  onMounted(() => {
    if (env.data.value?.state !== 'installing') {
      void env.refetch();
    }
  });

  const busy = computed(() =>
    system.data.value === undefined ? false : queueBusy(system.data.value.queue),
  );
  const view = computed(() =>
    env.data.value === undefined
      ? null
      : environmentView(env.data.value, {
          phone: guest,
          door: guest ? remote.door('settings') : undefined,
          busy: busy.value,
          local: stored.value,
          download: env.data.value.download,
          // the PC's block stands only with an act or a warning; each engine's own row holds its download
          hardware: bannerOf(hardware.value, env.data.value, {
            download: false,
            local: stored.value,
          }),
        }),
  );
  /** llama.cpp's row: the same layout in the same states, from the `llama` of the status. */
  const llama = computed(() =>
    llamaView(env.data.value?.llama, {
      phone: guest,
      door: guest ? remote.door('settings') : undefined,
      busy: busy.value,
      hardware: null,
      download: env.data.value?.download,
    }),
  );

  /** The primary button: install, retry or sync, as the layout says; a button the layout holds inactive (no update) starts nothing. */
  function press(): void {
    const action = view.value?.action;
    if (action !== null && action !== undefined && view.value?.enabled === true) {
      void start(action.kind);
    }
  }

  /** llama.cpp's button: the download, the update or the retry its row says. */
  function pressLlama(): void {
    const action = llama.value?.action;
    if (action !== null && action !== undefined && llama.value?.enabled === true) {
      void start(action.kind, 'llama');
    }
  }

  const local = { shown: localShown, on: localOn, pick: pickLocal };

  const queue = useEngineQueue();
  const waiting = computed(() => queue.waiting?.engine ?? null);
  const lines = useEngineLines({ view, llama, localOn, waiting, press, pressLlama });

  return { env, view, llama, lines, press, pressLlama, readOnly, local, ...actions };
}
