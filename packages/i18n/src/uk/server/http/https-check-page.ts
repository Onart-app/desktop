import { project } from '../../web/entities/project.ts';

/** The Ukrainian words of `server/http/https-check-page`: the page a phone opens to check https, served before any password. */
export const httpsCheckPage = {
  title: 'перевірка https',
  rootFingerprint: 'Корінь Бекенда, відбиток SHA-256 (зіставте з тим, що показує студія):',
  downloadRoot: 'Завантажити корінь',
  warnedQuestion: 'Чи браузер попередив про сертифікат, перш ніж відкрити цю сторінку?',
  warned: 'Так, попередив',
  clean: 'Ні, без попередження',
  again: 'Виміряти ще раз',
  waiting: project.loading,
  measuring: 'вимірюю…',
  recorded: 'записано',
  needPassword: 'потрібен пароль: спершу відкрийте /app/ і введіть його',
  failed: 'помилка',
  silent: 'Бекенд не відповів',
};
