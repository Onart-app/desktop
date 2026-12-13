import { common } from './common.ts';
import { tray } from './shell/tray.ts';
import { memory } from './web/entities/memory.ts';

/** The uninstaller's name for what it does: its window's caption and its progress page's title. */
const uninstallOnart = 'Видалення Onart';
/** The decimal separator of the sizes, on the folder page and on the uninstaller's. */
const sizeDecimal = ',';

/** The Ukrainian words of `installer`: the pages the installer shows (`scripts/build-installer` writes them into its NSIS include). */
export const installer = {
  /** The installer's one page of fixed text before the folder page: no detection, nothing to choose. */
  requirements: {
    title: 'Вимоги',
    /** Repeats the hardware banner's facts (`web/entities/environment` `hardware.*`): the driver, Windows 11 for AMD, the engine's size. */
    text: 'Onart працює на будь-якому ПК з Windows 10 або 11. Для локальних зображень потрібна відеокарта NVIDIA з драйвером 580 або новішим; відеокарти AMD (Radeon RX 6000 і новіші, лише Windows 11) та Intel Arc ще не перевірені. Без відеокарти працюють моделі на інших серверах. Рушій ComfyUI завантажується окремо, ≈ 4GB, лише коли ти його обереш.',
  },
  /**
   * The installer's folder page: the Onart folder (the program in `app`, the data and the projects beside it) and the folder for
   * engines and models, which follows the first until it is edited. Each field has a line under it: what is needed and the room
   * free on its drive, or why the folder is refused.
   */
  folders: {
    title: 'Куди встановити Onart',
    subtitle: 'Моделі й рушії великі: їх можна покласти на інший диск.',
    /** The label of the first field. */
    onart: 'Тека Onart: програма, налаштування і твої проєкти',
    /** The label of the second field. */
    heavy: 'Моделі й рушії',
    /** Before the program's size on the first field's line. */
    needs: 'Потрібно',
    /** The start of the second field's line: what the first engine and models take. */
    heavyFirst: 'Перші займуть близько 25GB',
    /** After what is needed, before the drive's letter and its free room (`Потрібно 0,6GB · вільно на C: 77,3GB`). */
    freeOn: '· вільно на',
    /** The decimal separator of the sizes. */
    decimal: sizeDecimal,
    /** The line under both fields. */
    later: 'Теку для моделей і рушіїв можна змінити пізніше в налаштуваннях Onart.',
    /** Why a field's folder is refused, shown on the line under it (the Install button is off meanwhile). */
    refusals: {
      path: 'Вкажи повний шлях до теки на диску цього ПК',
      long: 'Шлях до цієї теки задовгий для Windows: обери коротший',
      top: 'Обери теку, а не весь диск',
      drive: 'Такого диска немає на цьому ПК: обери теку на наявному диску',
      system: 'Це системна тека Windows: обери іншу',
      inside: 'Ця тека лежить у програмі, налаштуваннях чи проєктах Onart: обери іншу',
      room: 'На цьому диску замало вільного місця: обери інший диск або звільни місце',
      full: 'У цій теці вже є інші файли: обери порожню або нову теку',
    },
  },
  /** The uninstaller's words: its first page (the five places of Onart, each with a tick, all ticked at first), the progress page and the finish page. */
  uninstall: {
    /** The title of the page the uninstaller opens on. */
    title: 'Що видалити',
    subtitle: 'Позначене буде видалено назавжди. Без позначки — залишиться.',
    rows: {
      program: 'Програма Onart',
      gallery: 'Твої картинки і проєкти',
      data: 'Налаштування, журнали й кеш',
      /** The engines row; the names of what is there follow after a colon (ComfyUI, llama.cpp). */
      engines: memory.engines.title,
      models: common.models,
    },
    /** Before the folder of a row another installed copy of Onart still uses: the row has no tick. */
    kept: 'Потрібні іншій копії Onart ·',
    /** After the folder of a row whose folder Onart did not make: only what Onart's own records name goes from it. */
    onlyCreated: '· лише файли Onart, твої залишаться',
    /** Before the sum of the ticked rows under the list. */
    frees: 'Буде звільнено',
    /** The decimal separator of the sizes. */
    decimal: sizeDecimal,
    lessThanMb: 'менше 1MB',
    /** Before a size that is a lower bound: the count of a very large folder stops after a few seconds. */
    moreThan: 'понад',
    /** Shown on the page while the list is being made: the page is on screen at once, the sizes follow. */
    counting: 'Рахую розміри…',
    /** The header of the removal's progress page: its title and the line under it. */
    progressTitle: uninstallOnart,
    progressSubtitle: 'Моделі великі, тож це може тривати кілька хвилин.',
    /** The window's caption, the whole of it. */
    caption: uninstallOnart,
    /** Shown in the details while the studio is stopped before anything is removed. */
    stopping: 'Закриваю Onart…',
    /** The box when the studio did not stop: nothing is removed; Retry stops it again, Cancel quits the uninstall. */
    notStopped: `Onart не вдалося закрити, тому нічого не видалено.\n\nЗакрий його: значок Onart біля годинника → «${tray.quit}». Потім спробуй ще раз.`,
    removing: 'Видаляю позначене…',
    /** Shown in the details when the removal outlasted its time: the uninstall goes on with the app's own files. */
    removalTimedOut: 'Прибирання позначеного забрало надто довго; видаляю файли програми далі.',
    /** Shown in the details before the name of an autostart entry of this Onart that could not be removed. */
    runValueKept: 'Не вдалося прибрати запис автозапуску:',
    /** Shown in the details when taking the onart command off the PATH outlasted its time: the uninstall goes on. */
    pathTimedOut: 'Прибирання команди onart зі змінної PATH забрало надто довго; видалення триває.',
    /** The one line under the program's row when the rest of the list could not be made: the rest of Onart is not offered and stays. */
    unlisted: 'Решту не вдалося перелічити, вона залишиться на місці.',
    /** The title of the uninstaller's finish page. */
    finishTitle: 'Onart видалено',
    /** The finish page's forward button. */
    done: common.done,
    /** The first line of the finish page, before the size the ticked rows held and a full stop. */
    freed: 'Звільнено',
    /** The line before the folders that stayed, when something did. */
    left: 'Залишилось:',
    /** After the name of a row that stayed on the finish page because another copy of Onart needs it. */
    sharedWhy: '— потрібні іншій копії Onart',
    /** After the folder of a place whose own files were taken but others lie in it. */
    leftOthers: 'лишились файли, яких Onart не створював',
    /** After the folder where a file would not go (a lock): the rest is the user's to remove. */
    leftFailed: 'не все вдалося видалити, решту видали вручну',
  },
};
