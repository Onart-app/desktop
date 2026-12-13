import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { memory } from '../entities/memory.ts';
import { project } from '../entities/project.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-disk`: the section «Дисковий простір» (the head's own lines are `web.entities.storage`). */
export const cSettingsDisk = {
  /** The list's head: everything Onart keeps, from the largest. */
  listTitle: 'Що займає місце',
  /** The line under the list's head on the PC. */
  listHint: 'Виділи рядки, щоб видалити їх разом',
  /** The list's line on a device that cannot delete (the phone, a second PC). */
  listReadOnly: common.pcOnly,
  /** The filter's choices; «Усе» is every row. */
  filters: {
    all: 'Усе',
    models: common.models,
    engine: memory.engines.title,
    project: project.collections,
    cache: 'Кеш',
  },
  /** The label of the files in a model folder that no catalog knows. */
  otherFiles: 'Інші файли',
  /** A project's frames beside its name. */
  frames: (n: number): string =>
    `${String(n)} ${count('uk', n, { one: 'кадр', few: 'кадри', many: 'кадрів' })}`,
  /** A read-only folder's files. */
  files: (n: number): string =>
    `${String(n)} ${count('uk', n, { one: 'файл', few: 'файли', many: 'файлів' })}`,
  /** The tooltip of a trash row's act and the tail's name. */
  emptyTrashHint: 'Спорожнити кошик',
  /** The selection bar: how many rows are ticked and what they weigh. */
  selected: (n: number, size: string): string => `Виділено ${String(n)} · ${size}`,
  /** The selection bar's button that unticks every row. */
  clear: 'Зняти',
  /** The folded group of the folders the studio only reads. */
  readOnly: 'Лише читання',
  /** The tooltip of a lock on a read-only row. */
  readOnlyHint: 'Лише читання: студія її тільки читає',
  /** The period of the automatic emptying of the trashes. */
  period: {
    title: 'Спорожняти кошики самі',
    description: 'Кадри в кошику, старші за цей строк, видаляються назавжди',
    /** A choice of the period: «7 днів». */
    days: (n: number): string =>
      `${String(n)} ${count('uk', n, { one: 'день', few: 'дні', many: 'днів' })}`,
  },
  /** The period was refused. */
  notSaved: workspace.look.notSaved,
  /** The one toast of a delete of several rows: how many went and what they weighed. */
  deleted: (n: number, size: string): string => `Видалено ${String(n)} · ${size}`,
  /** What the toast adds when a collection went: its space is freed only when the trash is emptied. */
  trashNote: 'Колекції в кошику: місце звільниться, коли спорожниш кошик',
  /** What the toast adds when his own files stayed in a removed engine build. */
  keptFiles: (n: number): string =>
    `Лишилося твоїх файлів: ${String(n)} ${count('uk', n, { one: 'файл', few: 'файли', many: 'файлів' })}`,
  /** The question before an engine build is removed: one build, by its name. */
  buildAskOne: (name: string): string => `Видалити збірку рушія «${name}»? Її не можна повернути`,
  /** The question before several engine builds are removed. */
  buildAskMany: (n: number): string =>
    `Видалити збірки рушіїв (${String(n)})? Їх не можна повернути`,
  /** Why a removal of an engine build was refused, by the studio's typed reason. */
  refusals: {
    inUse: 'Збірка в роботі',
    busy: 'Рушій оновлюється',
    notOurs: 'Цю теку створив не Onart',
    failed: workspace.delete.failed,
  },
};
