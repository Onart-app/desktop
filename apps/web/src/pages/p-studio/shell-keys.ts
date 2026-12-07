import { notePressed, shortcutOf } from '../../shared/lib/index.ts';

/** The rows of the shortcuts list the shell's keys stand for. */
const ROW_OF = {
  zones: 'window.zones',
  panels: 'window.panels',
  find: 'window.find-project',
} as const;

/** Notes the shell key as used for the keys window: the handler that acts on the press calls it; the functions below only read. */
export function noteShellKey(event: ShellKeyEvent, key: keyof typeof ROW_OF): void {
  notePressed(event, ROW_OF[key]);
}

/** The part of a keyboard event the shell's key reads. */
export interface ShellKeyEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * The zone key a press stands for: F6 goes to the next zone of the page (the bar, the projects, the gallery, the parameters), Shift+F6
 * to the previous; null for anything else. It works in fields on purpose, as the browser's own F6 does.
 */
export function zoneKey(event: ShellKeyEvent): 'next' | 'prev' | null {
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    shortcutOf(event, 'shell') !== ROW_OF.zones
  ) {
    return null;
  }
  return event.shiftKey ? 'prev' : 'next';
}

/**
 * Whether a press is Ctrl+\, which hides or shows the projects panel (the only panel that collapses). It works in fields on purpose and by
 * the physical key (the backslash key of the Ukrainian layout is the same), with no Shift, Alt or Cmd.
 */
export function isPanelsToggle(event: ShellKeyEvent): boolean {
  return (
    event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.metaKey &&
    shortcutOf(event, 'shell') === ROW_OF.panels
  );
}

/** Whether a press is Ctrl+P, which opens the project finder; like Ctrl+\ it works in fields too, and it keeps the browser's print out. */
export function isProjectFind(event: ShellKeyEvent): boolean {
  return (
    event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.metaKey &&
    shortcutOf(event, 'shell') === ROW_OF.find
  );
}
