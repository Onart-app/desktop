/** The Ukrainian words of `web/shared/lib/conflict-lines`: what a `CONFLICT` of a frame or project call says, by its reason. */
export const conflictLines = {
  /** A call refused while the gallery moves: one line for every act that meets it. */
  moving: 'Галерея переноситься',
  /** The frames' files lie on a drive that is not there. */
  unreachable: 'Диск не підключено',
  /** The frames' earlier move waits to be put back on a drive that is there. */
  unsettled: 'Переміщення не завершене',
  /** A drive did not answer: its files may well be there. */
  unreadable: 'Диск не читається: перевірте підключення',
  /** The button of that refusal: it ends the frames' rows and leaves their files where they are. */
  forgetOnly: 'Видалити лише записи',
  /** A queued or running job reads the frame. */
  inUse: 'Кадр зараз у роботі',
  busy: 'Колекція ще генерує',
  /** «Видалити лише записи» refused: a file of the frame lies on a drive that is there. */
  reachable: 'Видаліть кадр разом із файлами',
  /** A profile saved from the anonymous session would outlive it. */
  anonymous: 'У сеансі профілі не зберігаються',
  /** A new frame, a helper call or a session frame asked while the update copies the data and stops the studio. */
  updating: 'Встановлюється оновлення: нова робота почнеться після запуску нової версії',
};
