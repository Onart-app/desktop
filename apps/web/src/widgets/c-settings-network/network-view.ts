import { DEFAULT_SERVER_PORT } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import {
  PORT_WORDS,
  errorReason,
  isLoopbackHost,
  judgePort,
  portText,
} from '../../shared/lib/index.ts';

import type { PortCheck as SharedPortCheck } from '../../shared/lib/index.ts';

const t = () => w().web.widgets.cSettingsNetwork;

/** The four facts about opening the studio to other devices: what it means for the studio. They are the switch row's tooltip, not lines on the page. */
export const networkFacts = (): string[] => [
  t().facts.everyoneSees,
  t().facts.noRemoteControl,
  t().facts.noInstall,
  t().facts.firewall,
];

/** The words of the studio's root (its certificate), which a phone installs once so the browser stops warning. */
export const rootWords = () => t().root;

// the steps page reads the steps from their one owner, which the install guide on another device reads too
export { rootPlatforms, rootStepsWords } from '../../entities/settings/index.ts';

/** What a group's note on its label line shows, one state at a time; no parts is no note and no room (ui-controls). */
export type NetworkNote =
  /** Short facts in the tertiary tone; no parts is an empty line. */
  | { kind: 'facts'; parts: string[] }
  /** Why the typed port was not sent or not taken; the field keeps the text. */
  | { kind: 'refusal'; text: string };

/** The refusal under the port field for a port the studio could not take (never its English): another program holds it, else the shared words. */
export function portRefusal(error: unknown): string {
  return errorReason(error) === 'busy' ? PORT_WORDS.busy : PORT_WORDS.studio;
}

/** Whether the section is the phone's: any host but this PC's own is read-only (`settings.set` is PC-only). */
export const isPhoneForm = (hostname: string): boolean => !isLoopbackHost(hostname);

/** What {@link portNote} reads. */
export interface PortNoteInput {
  /** `network.port` as configured. */
  configured: number;
  /** `networkInForce.port`. */
  inForce: number;
  /** `networkInForce.pinned`. */
  pinned: boolean;
  /** The refusal under the field (the typed text is kept), or null. */
  refusal: string | null;
}

/**
 * The note on the «Порт» label line: a refusal first; the port acts at once, so a fact stands only for a process started with
 * `--port`, which never takes the setting: «Задано під час запуску | зараз 9240».
 */
export function portNote(input: PortNoteInput): NetworkNote {
  if (input.refusal !== null) {
    return { kind: 'refusal', text: input.refusal };
  }
  if (input.pinned && input.configured !== input.inForce) {
    return {
      kind: 'facts',
      parts: [w().web.shared.lib.lanWords.pinned, t().portNow(input.inForce)],
    };
  }
  return { kind: 'facts', parts: [] };
}

/** The result of {@link checkPort}: the port to send, or the refusal to show under the field. */
export type PortCheck = SharedPortCheck;

/**
 * Judges the typed port by the contracts' rule (`NetworkPortSchema`: a whole number 1–65535 outside 9223–9232).
 * Empty is the default, 9240. Nothing is sent for a refusal.
 */
export const checkPort = (typed: string): PortCheck =>
  judgePort(typed, {
    fallback: DEFAULT_SERVER_PORT,
    number: PORT_WORDS.number,
    figma: PORT_WORDS.figma,
  });

/** The text of the port field for a configured port: the default is left empty, so its placeholder draws it in the tertiary tone. */
export const portDraft = (port: number): string => portText(port, DEFAULT_SERVER_PORT);

/** The default port as the field's placeholder. */
export const PORT_PLACEHOLDER = String(DEFAULT_SERVER_PORT);

/** The words of the «Пароль» row's field; the studio's English refusals are never shown. */
export const passwordFormWords = () => ({
  ...t().password,
  /** The field's placeholder while a password is stored: the studio never sends it back, so dots stand for it. */
  stored: '••••••••',
});

/** The refusal under the password field for a draft the studio would not take (nothing is sent), or null when it is fine. */
export function judgePassword(draft: string, min: number, max: number): string | null {
  if (draft.length < min) {
    return t().password.min(min);
  }
  return draft.length > max ? t().password.max(max) : null;
}
