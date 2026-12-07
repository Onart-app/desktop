import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-network`. */
export const cSettingsNetwork = {
  /** The four facts about opening the studio to other devices: the access switch's tooltip. */
  facts: {
    everyoneSees: 'Кожен, хто відкрив студію, бачить і створює кадри',
    // A limit: other devices cannot control the PC itself, only the studio.
    noRemoteControl: 'Керувати ПК із телефона не можна',
    noInstall: 'Браузер не встановить застосунок через http',
    // Windows asks once; UDP 5353 serves the studio's network name (mDNS).
    firewall: 'Windows раз спитає про брандмауер: порт студії й UDP 5353 для імені',
  },
  /** The studio's root certificate, which a phone installs once. */
  root: {
    title: 'Сертифікат студії',
    description: "Встановіть на телефоні: зникне попередження, з'явиться встановлення застосунку",
    fingerprint: 'Відбиток SHA-256',
    download: 'Завантажити сертифікат',
    /** The quiet button on the root's row that opens the steps page. */
    howTo: 'Як встановити',
  },
  /** The labels of the address and port cells. */
  addressOthers: common.addressOthers,
  addressPc: common.addressPc,
  // Label of the address the current device uses to open the studio.
  addressThis: 'Ця адреса',
  port: 'Порт',
  /** A `--port` process runs on another port than the setting. */
  portNow: (port: number): string => `зараз ${String(port)}`,
  /** The «Пароль» row's field. */
  password: {
    show: 'Показати пароль',
    hide: 'Сховати пароль',
    /** The note on the label line when the switch was pressed on with no password stored. */
    setFirst: 'Спершу задайте пароль',
    notSaved: workspace.look.notSaved,
    /** The placeholder while none is stored. */
    empty: 'Введіть пароль',
    min: (min: number): string => `Мінімум ${String(min)} символи`,
    max: (max: number): string => `Не більше ${String(max)} символів`,
  },
};
