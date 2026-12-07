import { common } from './common.ts';
import { memory } from './web/entities/memory.ts';
import { cSettingsCloud } from './web/widgets/c-settings-cloud.ts';
import { cSettingsDisk } from './web/widgets/c-settings-disk.ts';

import type { installer as ukSibling } from '../uk/installer.ts';
import type { Words } from '../words.ts';

/** The English words of `installer`. */
export const installer = {
  requirements: {
    title: 'Requirements',
    text: 'Onart runs on any PC with Windows 10 or 11. Local images need an NVIDIA graphics card with driver 580 or newer; AMD graphics cards (Radeon RX 6000 and newer, Windows 11 only) and Intel Arc are not yet verified. Without a graphics card, models on other servers work. The ComfyUI engine is downloaded separately, ≈ 4GB, only when you choose it.',
  },
  folder: {
    destination: 'Install folder',
    text: 'Choose a new or empty folder, or the folder of an earlier Onart install. A folder that holds other files is refused, so an uninstall can never touch them. Your pictures, settings, models and the engine live in one data folder of their own (you choose it in the first window; by default Onart in your user folder): an uninstall takes from it only what Onart brought and you tick in the uninstall window.',
  },
  uninstall: {
    title: 'What else to remove',
    subtitle: 'The app is always removed. The rest only if you tick it.',
    groups: {
      engine: memory.engines.title,
      model: 'Models Onart downloaded',
      cache: cSettingsDisk.filters.cache,
    },
    rows: {
      engineComfy: 'ComfyUI with Python and dependencies (PyTorch, CUDA)',
      engineOld: 'Old ComfyUI build',
      engineLlama: 'llama.cpp',
      modelDiffusion: cSettingsCloud.imageModels,
      modelLora: common.lora,
      modelLlm: common.sectionAssistant,
      modelHelper: 'Helper models (upscaling, cut-out, previews)',
      cache: 'Previews, logs, downloaded updates',
    },
    files: 'files:',
    kept: 'stays: Onart Dev needs it',
    note: 'Your gallery, settings and the models you added yourself stay where they are: this list does not touch them.',
    sum: 'Will be freed',
    onlyApp: 'the app only',
    decimal: '.',
    lessThanMb: 'under 1MB',
    removing: 'Removing what you ticked...',
    removalTimedOut: 'Removing what you ticked took too long; going on with the app files.',
    runValueKept: 'Could not remove the autostart entry:',
    pathTimedOut: 'Taking the onart command off the PATH took too long; the uninstall goes on.',
    rootLineTimedOut: 'Finding where your data stays took too long; the uninstall goes on.',
    rootLine:
      'Onart is removed. Your pictures, settings and the models you added are not touched, and neither is anything you did not tick. They stay in:',
  },
} satisfies Words<typeof ukSibling>;
