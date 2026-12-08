import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { memory } from './memory.ts';
import { cSettingsDisk } from '../widgets/c-settings-disk.ts';
import { project } from './project.ts';

/** The Ukrainian words of `web/entities/storage`: what takes the disk, as the section «Дисковий простір» and the top bar's disk window both say it. */
export const storage = {
  /** The section's name, the pill's window and the phone sheet's row that opens the section. */
  title: 'Дисковий простір',
  /** The kinds of what takes the disk: the bar's legend and the first part of a row's second line. */
  kinds: {
    diffusion: common.sectionImageModels,
    lora: common.lora,
    llm: common.sectionAssistant,
    helper: memory.view.extraModels,
    engine: memory.engines.title,
    project: project.collections,
    cache: 'Кеш і журнали',
    trash: 'Кошики',
  },
  /** The head's first line: the total Onart's own files take. */
  onartTakes: 'Onart займає',
  /** The total beside the figure: «із 237,8GB на E:». */
  ofDrive: (total: string, drive: string): string => `із ${total} на ${drive}`,
  /** The drive's free room at the head's right: «E: вільно 16,3GB». */
  driveFree: (drive: string, free: string): string => `${drive} вільно ${free}`,
  /** The first part of a drive's bar and its legend: what Onart's own files take. */
  onartPart: 'Onart',
  /** The second part of a drive's bar: what the drive holds besides Onart. */
  otherFiles: cSettingsDisk.otherFiles,
  /** The last part of a drive's bar: what is left of the drive. */
  freePart: 'Вільно',
  /** A drive's legend when the OS gave no size for it: no bar, only Onart's own bytes. */
  noAnswer: 'Диск не відповів',
  /** The tooltip of Onart's part when some of it lies in folders the studio only reads. */
  readOnlyPart: (size: string): string => `${size} з цього — у теках лише для читання`,
  /** The mark's tooltip when the drive has less than a tenth free. */
  shortWarning: 'Мало місця: вільно менше десятої частини диска',
  /** The figure while the first count is not done. */
  counting: 'Рахується…',
  /** The figure when no count ran or the first one failed. */
  notCounted: 'Не пораховано',
  /** A place or a row whose walk is not done. */
  countingRow: 'рахується',
  /** The head's group of what can be freed without choosing a file. */
  freeable: 'Можна звільнити',
  /** What the group says when there is nothing to free. */
  nothing: 'нічого',
  /** The button that ticks the engine builds that are not in force and what a stopped engine install keeps. */
  oldBuilds: (size: string): string => `Старі збірки та кеш · ${size}`,
  /** The names of the studio's own folders a cache row stands for (the row's name and the folder of its second line). */
  places: {
    wheels: 'Завантажене для рушія',
    cache: 'Кеш студії',
    logs: 'Журнали',
    backups: 'Копії бази',
  },
  /** The button that empties the trashes (the gallery's trash of deleted frames). */
  trashButton: (size: string): string => `Кошик · ${size}`,
  /** The question before the trashes are emptied: their frames are deleted for good. */
  emptyTitle: (size: string): string => `Видалити назавжди все з кошиків? Звільниться ${size}`,
  /** The question's destructive choice and the window's act. */
  emptyConfirm: 'Спорожнити',
  /** The toast after the trashes were emptied. */
  emptied: 'Кошики спорожнено',
  /** The toast when some frames stayed (a job reads one, its drive is not there). */
  emptiedLeft: (left: number): string =>
    `Кошики спорожнено, лишилося ${String(left)} ${count('uk', left, { one: 'кадр', few: 'кадри', many: 'кадрів' })}`,
  /** The toast when the trashes were not emptied. */
  emptyFailed: 'Кошики не спорожнено',
  /** Why a row has no tick, by the row's lock. */
  locks: {
    inUse: 'у роботі',
    updating: 'оновлюється',
    selfCleaning: 'очищається саме',
    trash: 'кошик',
    noOwner: 'невідомі студії',
  },
};
