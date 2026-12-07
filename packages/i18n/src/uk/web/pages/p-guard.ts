import { common } from '../../common.ts';

/** The Ukrainian words of `web/pages/p-guard`: the password page another device meets. */
export const pGuard = {
  /** The password field's name. */
  field: common.password,
  /** The button that sends the password. */
  button: 'Увійти',
  /** The line under the field for a wrong password. */
  wrong: 'Неправильний пароль',
  /** The line after many wrong tries: the wait, already formatted («20s», «2m 5s»). */
  wait: (duration: string): string => `Забагато спроб. Спробуйте через ${duration}`,
};
