import { PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { ActDownloadKind, ActiveDownload } from '@onart/contracts';

/** An act's file on the list (the app's update, the engine's install, llama.cpp's install). */
type ActFile = Extract<ActiveDownload, { label: unknown }>;

/**
 * The name of an act's file in the user's words, made from the label the studio sends (it sends codes, the SPA words them):
 * «Оновлення Onart 0.8.5», «Інсталятор поточної версії», «Рушій ComfyUI», «Вузли <назва>», «llama.cpp», «CUDA runtime». The switch is
 * exhaustive over the contract's labels, so a new label cannot go unworded.
 */
export function actFileName({ label }: Pick<ActFile, 'label'>): string {
  const words = w().web.entities.downloads;
  switch (label.what) {
    case 'installer':
      return words.updateInstaller({ product: PRODUCT_NAME, version: label.version });
    case 'kept-installer':
      return words.keptInstaller;
    case 'comfy':
      return words.engineComfy;
    case 'nodes':
      return words.engineNodes(label.name);
    case 'python':
      return words.enginePython(label.version);
    case 'packages':
      return words.enginePackages(label.build);
    case 'llama':
      return words.llamaBuild;
    case 'cudart':
      return words.llamaCuda;
  }
}

/**
 * Why an act's file failed, in the words its act says its own failure with: the update's («на диску немає місця», «інсталятор не збігається
 * з контрольною сумою випуску», «інсталятор не вдалося завантажити»), the engine's and llama.cpp's («Закінчилось місце на диску»,
 * «Завантаження обірвалось», «Не вдалося отримати файли рушія»). The downloader's `reason` slug picks the word.
 */
export function actFailureLine(kind: ActDownloadKind, reason: string): string {
  if (kind === 'update') {
    const why = w().web.widgets.cSettingsUpdate.failures;
    return reason === 'low-disk'
      ? why['no-room']
      : reason === 'integrity'
        ? why['hash-differs']
        : why['download-failed'];
  }
  const why = w().web.entities.environment.failure;
  return reason === 'low-disk' ? why.diskFull : reason === 'network' ? why.network : why.supply;
}
