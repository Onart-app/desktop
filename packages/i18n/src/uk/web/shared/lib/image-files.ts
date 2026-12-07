import { count } from '../../../../plural.ts';

/** The Ukrainian words of `web/shared/lib/image-files`: why an imported picture was refused. */
export const imageFiles = {
  /** The toast words of each miss, shared by the gallery's import and the references zone's upload. */
  miss: {
    format: 'Формат не підтримується',
    'too-large': 'Завеликий файл',
    unreadable: 'Файл пошкоджено',
  },
  /** «3 файли відхилено»: several files missed for different reasons. */
  rejected: (n: number): string =>
    `${String(n)} ${count('uk', n, { one: 'файл', few: 'файли', many: 'файлів' })} відхилено`,
};
