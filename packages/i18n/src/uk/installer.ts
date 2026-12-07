import { common } from './common.ts';
import { memory } from './web/entities/memory.ts';
import { cSettingsCloud } from './web/widgets/c-settings-cloud.ts';
import { cSettingsDisk } from './web/widgets/c-settings-disk.ts';

/** The Ukrainian words of `installer`: the pages the installer shows (`scripts/build-installer` writes them into its NSIS include). */
export const installer = {
  /** The installer's one page of fixed text before the folder page: no detection, nothing to choose. */
  requirements: {
    title: 'Вимоги',
    /** Repeats the hardware banner's facts (`web/entities/environment` `hardware.*`): the driver, Windows 11 for AMD, the engine's size. */
    text: 'Onart працює на будь-якому ПК з Windows 10 або 11. Для локальних зображень потрібна відеокарта NVIDIA з драйвером 580 або новішим; відеокарти AMD (Radeon RX 6000 і новіші, лише Windows 11) та Intel Arc ще не перевірені. Без відеокарти працюють моделі на інших серверах. Рушій ComfyUI завантажується окремо, ≈ 4GB, лише коли ви його оберете.',
  },
  /** The paragraph above the folder field of the installer's folder page. */
  folder: {
    /** The label of the folder field on the folder page (NSIS's stock «Destination Folder»). */
    destination: 'Тека встановлення',
    text: 'Оберіть нову або порожню теку чи теку попереднього встановлення Onart. Тека, де лежать інші файли, не підійде: так видалення програми ніколи їх не зачепить. Ваші зображення, налаштування, моделі та рушій лежать в окремій теці даних (її ви обираєте у першому вікні; типово це Onart у вашій теці користувача): видалення програми прибирає з неї лише те, що привіз сам Onart і що ви позначите у вікні видалення.',
  },
  /** The page the uninstaller shows after its welcome: what Onart brought onto the PC, each with a tick; nothing is ticked at first. */
  uninstall: {
    title: 'Що ще прибрати',
    subtitle: 'Програма видаляється завжди. Решту — лише те, що ви позначите.',
    groups: {
      engine: memory.engines.title,
      model: 'Моделі, які завантажив Onart',
      cache: cSettingsDisk.filters.cache,
    },
    rows: {
      engineComfy: 'ComfyUI з Python і залежностями (PyTorch, CUDA)',
      engineOld: 'Стара збірка ComfyUI',
      engineLlama: 'llama.cpp',
      modelDiffusion: cSettingsCloud.imageModels,
      modelLora: common.lora,
      modelLlm: common.sectionAssistant,
      modelHelper: 'Допоміжні моделі (збільшення, вирізання, превʼю)',
      cache: 'Превʼю, журнали, завантажені оновлення',
    },
    /** Before the number of files of a models row (no plural form to pick). */
    files: 'файлів:',
    /** The row another installed copy of Onart still uses: it has no tick. */
    kept: 'лишається: потрібен Onart Dev',
    note: 'Ваша галерея, налаштування й моделі, які ви додали самі, лишаються на місці: цей список їх не торкається.',
    sum: 'Звільниться',
    onlyApp: 'лише програма',
    /** The decimal separator of the sizes. */
    decimal: ',',
    lessThanMb: 'менше 1MB',
    removing: 'Прибираю позначене…',
  },
};
