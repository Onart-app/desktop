import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-environment`. */
export const cSettingsEnvironment = {
  /** The «Додаткові прапори рушія» row. */
  flags: {
    label: 'Додаткові прапори рушія',
    /** The toast after a change of the flags. */
    changed: 'Додаткові прапори рушія змінено',
    short: 'Прапори',
    none: workspace.look.noIcons,
    clear: 'Очистити прапори',
    notSaved: workspace.look.notSaved,
    /** What the note says while the engine goes on with its old flags: ComfyUI's, then llama.cpp's. */
    waitingComfy: 'Застосується при наступному запуску рушія',
    // Hint: the flags apply once the assistant's current request has finished.
    waitingLlama: 'Застосується після поточного виклику',
    /** The stored words the installed engine cannot take (`flags` as the words joined by blanks). */
    dropped: (flags: string): string => `Рушій не приймає: ${flags}`,
    /** One line per reason the studio refuses a word. */
    refusal: {
      managed: (flag: string): string => `Керує студія: ${flag}`,
      studio: (flag: string): string => `Потрібний студії: ${flag}`,
      notAFlag: (flag: string): string => `Не прапор: ${flag}`,
      unknown: (flag: string): string => `Рушій не знає ${flag}`,
      conflict: (flag: string, other: string): string => `Не можна разом: ${flag} і ${other}`,
      conflictAlone: (flag: string): string => `Не можна разом: ${flag}`,
      badValue: (flag: string): string => `Не те значення: ${flag}`,
    },
  },
  installProgress: 'Хід встановлення',
  installStopped: 'Встановлення зупинено',
  reportCopied: 'Звіт скопійовано',
};
