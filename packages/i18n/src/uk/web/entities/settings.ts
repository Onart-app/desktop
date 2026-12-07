import { common } from '../../common.ts';
import { memory } from './memory.ts';

/** The Ukrainian words of `web/entities/settings`. */
export const settings = {
  /** The access switch: the line under it and the toast of its change (`access` is the switch's name). */
  lan: {
    // Under the switch: the studio is reachable from any network, not only the home one.
    description: 'Відкривається з будь-якої мережі',
    toggled: (access: string, on: boolean): string => `${access} ${on ? 'увімкнено' : 'вимкнено'}`,
  },
  /** The password of other devices, wherever it is named. */
  password: {
    // The switch that makes other devices sign in with a password (authorization, not sign-in); also the row's title where the switch is not drawn.
    title: 'Авторизація',
    /** The label of the field that holds the password, whether or not one is stored. */
    field: common.password,
    /** One honest line: it keeps neighbours out; other devices come by https alone, so the password and the traffic go encrypted. */
    description: 'Для входу не з цього ПК; усе по https шифрується',
    /** The line in the QR popover while the password is on. */
    on: 'Пароль увімкнено',
  },
  /** The refusal of a typed folder, by the studio's typed reason. */
  path: {
    /** «Усередині …» by what the typed folder lies in. */
    inside: {
      models: 'Усередині теки моделей',
      engine: 'Усередині теки рушія',
      gallery: 'Усередині теки галереї',
      'desktop-models': 'Усередині теки Comfy Desktop',
      service: 'Усередині службової теки',
      data: 'Усередині теки даних студії',
      program: 'Усередині теки програми',
    },
    /** What the typed folder would hold. */
    holds: {
      models: 'Містить теку моделей',
      engine: 'Містить теку рушія',
      gallery: 'Містить теку галереї',
      'desktop-models': 'Містить теку Comfy Desktop',
      service: 'Містить службову теку',
      data: 'Містить теку даних студії',
      program: 'Містить теку програми',
    },
    /** The reasons that need no letter or folder to be worded. */
    plain: {
      'not-local': 'Лише диск цього ПК',
      'drive-root': 'Корінь диска',
      occupied: 'У теці вже інші файли',
      'not-a-folder': 'Це файл, а не тека',
    },
    /** `letter` is the drive letter the user typed. */
    systemDrive: (letter: string): string => `Диск ${letter}: системний`,
    noDrive: (letter: string): string => `Диска ${letter}: немає`,
    incomplete: 'Неповний шлях',
  },
  /** The «Що можна з інших пристроїв» row of «Мережа» and its page. */
  rights: {
    title: 'Що можна з інших пристроїв',
    /** The row's summary when every right is on. */
    all: 'Усе, крім мережі й тек',
    /** The row's summary when none is. */
    none: 'Лише перегляд',
    /** The fact row of the page: what no right opens. */
    pcOnly: {
      title: 'Завжди лише на цьому ПК',
      description: 'Мережа й пароль, ці права, теки й шляхи, вихід зі студії',
    },
    /** Each right's switch: its title and the one line saying what it covers. */
    generate: {
      title: 'Генерувати й правити кадри',
      description: 'Нові кадри, збільшення, оцінки, кошик',
    },
    models: {
      title: memory.failure.models,
      description: 'Завантажувати, зупиняти й видаляти моделі',
    },
    engine: { title: memory.engine.title, description: 'Запускати й зупиняти рушій' },
    settings: {
      title: common.settings,
      description: 'Змінювати налаштування студії й оновлювати рушій',
    },
    destroy: { title: 'Видаляти назавжди', description: 'Проєкти, простори й очищення кошика' },
    /** The toast of a right's change (`title` is the right's). */
    toggled: (title: string, on: boolean): string => `${title}: ${on ? 'увімкнено' : 'вимкнено'}`,
  },
  /**
   * The steps that make a device trust the studio's root, one owner for the «Як встановити» page of «Мережа» and the install guide on another device.
   * Each platform's steps begin with the download and end with what its own settings ask; one foot after them.
   */
  rootSteps: {
    title: 'Як встановити сертифікат',
    ios: {
      title: 'iPhone і iPad, Safari',
      steps: [
        'У Safari завантажте сертифікат і натисніть «Дозволити».',
        'Налаштування, «Профіль завантажено», Встановити: протягом 8 хвилин.',
        'Налаштування, Загальні, Про пристрій, «Довіра сертифікатам»: увімкніть повну довіру для сертифіката студії.',
      ],
      varies: 'Назви пунктів можуть трохи відрізнятися залежно від версії iOS.',
    },
    android: {
      title: 'Android, Chrome',
      steps: [
        'Завантажте сертифікат.',
        'Налаштування: у пошуку введіть «Сертифікат ЦС» або відкрийте Безпека й конфіденційність, Інші налаштування безпеки, «Шифрування й облікові дані», Встановити сертифікат, «Сертифікат ЦС».',
        'Підтвердьте попередження й оберіть завантажений файл onart-root.crt.',
      ],
      varies: 'Назви пунктів можуть трохи відрізнятися залежно від виробника.',
    },
    windows: {
      title: 'Windows, Chrome або Edge',
      steps: [
        'Завантажте сертифікат.',
        'Відкрийте файл onart-root.crt і натисніть «Установити сертифікат»: потрібні права адміністратора.',
        'Оберіть «Локальний комп’ютер» і сховище «Довірені кореневі центри сертифікації».',
      ],
      varies: 'Назви пунктів можуть трохи відрізнятися залежно від версії Windows.',
    },
    macos: {
      title: 'macOS, Safari або Chrome',
      steps: [
        'Завантажте сертифікат.',
        'Відкрийте файл onart-root.crt: «Доступ до в’язки ключів» запропонує додати його в в’язку «Вхід».',
        'Двічі клацніть сертифікат, розгорніть «Довіра» й для «Під час використання цього сертифіката» оберіть «Завжди довіряти».',
      ],
      varies: 'Назви пунктів можуть трохи відрізнятися залежно від версії macOS.',
    },
    /** After the steps: what to see. */
    foot: 'Потім відкрийте цю адресу знову: вона відкриється без попередження, а Chrome може запропонувати «Встановити застосунок».',
  },
  /** The toasts of copying an address or a fingerprint. */
  copied: {
    address: 'Адресу скопійовано',
    fingerprint: 'Відбиток скопійовано',
  },
};
