import { w } from '../../i18n/index.ts';
import { isLoopbackHost, useEngineAct, useEngineStepAsk } from '../../lib/index.ts';
import { showToast } from './toasts.ts';

/**
 * The toast of a door that needs the engine and found it missing (the panel's «Згенерувати», «Деталізувати», a procedure, a load in the
 * memory window): the fact, and on the PC the act that fits it (`useEngineAct`): «Завантажити рушій», which asks the page to open the first run's
 * engine step, or, for a PC with no video card, «Підключити сервер», which asks it to open «Хмарні моделі»; another device says the download is
 * the PC's. Shown once at a time (`showToast` keeps one toast per text).
 */
export function toastEngineMissing(): void {
  const onPc = isLoopbackHost(window.location.hostname);
  if (!onPc) {
    showToast({ text: w().common.withPcOnly(w().web.shared.lib.engineWords.engineMissing) });
    return;
  }
  const act = useEngineAct().act;
  showToast({
    text: w().web.shared.lib.engineWords.engineMissing,
    action: {
      label: act === 'download' ? w().common.engineDownload : w().common.connectServer,
      run: () => {
        const step = useEngineStepAsk();
        step.ask(act);
      },
    },
  });
}
