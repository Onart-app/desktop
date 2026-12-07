import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';
import { ui } from '../shared/ui.ts';
import { cParamsPanel } from './c-params-panel.ts';

/** The Ukrainian words of `web/widgets/c-settings-prompts`: the prompt texts' section — the profile row, the mode row, the sentence, the switches, the text and its toasts. */
export const cSettingsPrompts = {
  /** The profile block's title, which also names the profile select. */
  title: 'Профіль промтів',
  /** The name of the built-in profile, and why its menu rows are dimmed. */
  standardName: 'Стандартний',
  standardLocked: 'Стандартний профіль не перейменовують і не видаляють',
  /** The button that opens the checklist of who uses the profile, and what a row of it says about a workspace that stands on another profile. */
  workspaces: 'Простори',
  nowOn: (profile: string): string => `зараз: ${profile}`,
  /** Who uses the profile: the first names, the rest counted. */
  usedBy: (names: string): string => `Використовують: ${names}`,
  usedByMore: (names: string, rest: number): string =>
    `Використовують: ${names} і ще ${String(rest)}`,
  nobody: 'Ніхто не використовує цей профіль',
  /** The rows of the profile menu. */
  acts: {
    new: 'Новий профіль',
    rename: ui.rename,
    copy: common.duplicate,
    delete: 'Видалити',
  },
  /** The name field of the rename dialog (a new profile is named there too) and the delete question. */
  nameField: 'Назва профілю',
  deleteDialog: {
    title: (name: string): string => `Видалити профіль «${name}»?`,
    moves: (standard: string): string => `Його простори перейдуть на «${standard}».`,
  },
  /** The row of modes: its accessible name and the names of the assistant's three modes (the area kinds have the shared words). */
  modes: {
    label: common.mode,
    create: 'Новий промт',
    edit: common.edit,
    describe: cParamsPanel.promptPlaceholder,
  },
  /** The one sentence under the modes: what the text does at this place. */
  says: {
    create: 'Асистент пише промт із твого задуму.',
    edit: 'Асистент переписує твій промт за задумом.',
    describe: 'Асистент описує кадр промтом, який ти потім правиш.',
    areaAssistant:
      'Асистент дивиться на кадр і ділянку й пише промт для моделі за цією інструкцією.',
    areaReady: 'Цей текст іде в модель, коли в ділянці немає твого промту чи задуму.',
  },
  /** What the sentence adds where the assistant would write but none is set up. */
  noAssistant: 'Асистента не налаштовано.',
  /** The switch of an area kind: the assistant writes its prompt, or the ready text goes. */
  route: {
    title: 'Промт пише асистент',
    description: 'Без асистента піде готовий промт',
  },
  /** The row that shows the assistant the request's pictures. */
  pictures: {
    title: 'Показувати асистенту зображення',
    description: 'База, референси і стиль ідуть разом із задумом',
  },
  /** The text field's placeholder (the same word as the text icon's name) and the reset button. */
  text: workspace.look.icons.type,
  reset: 'Скинути до типового',
  /** The tooltip of a mode whose text the assistant reads: what the studio adds itself. */
  added: 'Студія сама додає лише технічне: модель, LoRA і формат відповіді.',
  /** The toasts and the history rows. */
  resetDone: 'Текст скинуто',
  notSaved: workspace.look.notSaved,
  textChanged: (mode: string): string => `Текст «${mode}» змінено`,
  routeSwitched: (kind: string, on: boolean): string =>
    `Промти «${kind}»: промт пише асистент — ${on ? 'так' : 'ні'}`,
  picturesSwitched: (on: boolean): string => `Промти: зображення асистенту — ${on ? 'так' : 'ні'}`,
  profileMade: (name: string): string => `Профіль «${name}» створено`,
  profileRenamed: (name: string): string => `Профіль перейменовано на «${name}»`,
  profileDeleted: (name: string): string => `Профіль «${name}» видалено`,
  moved: (who: string, profile: string): string => `«${who}» тепер на профілі «${profile}»`,
};
