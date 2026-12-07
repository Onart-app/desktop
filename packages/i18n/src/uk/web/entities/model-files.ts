import { cParamsPanel } from '../widgets/c-params-panel.ts';
import { frame } from './frame.ts';

/** The Ukrainian words of `web/entities/model-files`. */
export const modelFiles = {
  /** The first part of a low-disk fact line (`size` as `4,2GB`); the second is the fit table's own «вільно». */
  needs: (size: string): string => `Потрібно ${size}`,
  /** What an accepted change of a variant says: the server reads it when a task starts. */
  nextTask: 'Діє з наступної задачі',
  /** What a file is called when its name is unknown, and the fact of a refusal for a read-only shadow copy. */
  file: 'Файл',
  /** The label of the one variant of a model file of his own. */
  ownVariant: cParamsPanel.profile.custom,
  // A damaged read-only copy in another program's folder hides the file the studio would use.
  shadowed: (name: string): string => `${name}: пошкоджена копія лише для читання`,
  // The refusals of a press on «Встановити» of a Hugging Face repo.
  stale: 'Репозиторій змінився: відкрийте його сторінку знову',
  installedOther: 'Спершу видаліть встановлений файл цього репозиторію',
  notRunnable: 'Цей файл не запускається',
  /** The toast of a matrix that sent `sent` of its `total` requests before a refusal, then the refusal. */
  sentOf: (sent: string, total: string, refusal: string): string =>
    `Надіслано ${sent} із ${total}. ${refusal}`,
  /** The head of a group of a model's files, by the kind of its role. */
  roles: {
    diffusion: 'Модель',
    checkpoint: 'Чекпойнт',
    // A model file that adds to the main model (a LoRA-like add-on file), listed in a model's Files.
    addon: 'Доповнення',
  },
  /** The reasons a damaged file does not count. */
  damage: {
    size: 'розмір не збігається',
    sha256: 'вміст не збігається',
    unreadable: 'не читається',
  },
  /** The words a file's state is said in; `absent` is the note of a file a switch needs and is not here. */
  state: {
    queued: frame.job.state.queued,
    damaged: 'пошкоджено',
    failed: 'не вдалося',
    absent: 'немає файлу',
  },
};
