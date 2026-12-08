import { w } from '../../../shared/i18n/index.ts';
import { formatGb, formatWholeGb, freeRoomLabel } from '../../../shared/lib/index.ts';

import type { IconName } from '../../../shared/ui/index.ts';
import type { LocalTier } from '@onart/contracts';

/** One of the four parts the first screen installs: the two engines, the first image model and the assistant. */
export type PartId = 'comfy' | 'llama' | 'image' | 'assistant';

/** Where a part stands: not started, waiting its turn, on its way, here, or failed (its own retry). */
export type PartState = 'missing' | 'queued' | 'running' | 'installed' | 'failed';

const MIB = 1024 ** 2;

/** What the studio knows of one part: its name and size where the engine pins or the catalogs name them, and where it stands. */
export interface PartFact {
  id: PartId;
  /** The part's name: the engine's, or the one the catalog offers for this PC. */
  name: string;
  /** What the part weighs in bytes (the pins' and the catalogs' own figure); null when the source does not say. */
  bytes: number | null;
  state: PartState;
  /** How far a running part is, 0 to 1. */
  fraction: number;
}

/** A drive and its free room in MiB, as the hardware facts read it. */
export interface DiskRoom {
  drive: string;
  freeMb: number;
}

/**
 * Why the folder the row shows is refused: it lacks room for the parts, nothing can be written in it, its path is too long for the
 * engine, or the studio's folder rules refuse it (`line` is their word).
 */
export type FolderProblem =
  { kind: 'room' } | { kind: 'write' } | { kind: 'long' } | { kind: 'rule'; line: string };

/** The folder the first row shows. */
export interface FolderFacts {
  /** The folder in force, or a refused pick kept in the row. */
  path: string;
  /** Free bytes on its drive; null when the drive does not answer. */
  free: number | null;
  /** Why `path` is refused, when it is a refused pick; null for the folder in force. */
  refused: FolderProblem | null;
  /** The system's folder dialog is open, or the pick it brought is being judged. */
  picking: boolean;
  /** This window can open the system's folder dialog (the PC's window); on the phone and in a browser tab it cannot. */
  canPick: boolean;
}

/** What the first screen is judged from. */
export interface LocalInstallFacts {
  parts: readonly PartFact[];
  /** The graphics card and its memory in MiB; null when none was found. */
  gpu: { name: string; memoryMb: number | null } | null;
  /** How well this PC runs models locally (the studio's one verdict): `none` means the card does not fit. */
  tier: LocalTier;
  /** What the smallest model of the catalog needs of the card, MiB; null while the catalog is not read. */
  thresholdMb: number | null;
  /** The drive the engines go to and the drive the models go to. */
  engineDisk: DiskRoom | null;
  modelsDisk: DiskRoom | null;
  /** The folder for the engines and the models; null while the studio has not said which one they lie in. */
  folder: FolderFacts | null;
}

/** The first row: where the engines and the models go. */
export interface FolderView {
  name: string;
  path: string;
  /** «Вільно 186,4GB»; null when the drive does not answer. */
  free: string | null;
  /** Why the folder cannot hold the install, one line under the path; null when it can. */
  refusal: string | null;
  /** The change button; null where no folder dialog can open. */
  pick: { busy: boolean; reason: string | undefined } | null;
}

/** One row of the first screen as it is drawn. */
export interface PartView {
  id: PartId;
  icon: IconName;
  name: string;
  /** The second line: what the part is, or the failure's word. */
  line: string;
  state: PartState;
  /** The end cell's text: the size while missing, «0,5GB з 4,1GB» while running; null for the other states. */
  figure: string | null;
  /** How far a running part is; null when it does not run. */
  fraction: number | null;
}

/** The install button. */
export interface InstallView {
  /** «Встановити · 24,2GB»: the sum of the parts still to fetch. */
  label: string;
  /** The card does not fit: the button stands quiet and the way on is the primary. */
  quiet: boolean;
  /** The folder lacks room or is refused: the button cannot be pressed. */
  disabled: boolean;
}

/** The whole first screen. */
export interface LocalInstallView {
  parts: readonly PartView[];
  /** The facts line: the card's name and its memory; null when the card does not fit. */
  gpu: readonly string[] | null;
  /** The alert word of a card that does not fit, with the rule's own threshold; null when it fits. */
  warning: string | null;
  /** The first row; null while the folder is not known. */
  folder: FolderView | null;
  /** The sum of the parts still to fetch, bytes. */
  missingBytes: number;
  /** Something is on its way or failed, or nothing is left to fetch: the way on is «Далі». */
  started: boolean;
  /** The install button; null when no part is left to fetch. */
  install: InstallView | null;
}

const words = () => w().web.pages.pSettings.firstRun;

const ICONS: Readonly<Record<PartId, IconName>> = {
  comfy: 'engine',
  llama: 'engine',
  image: 'model-diffusion',
  assistant: 'llm',
};

/** The two parts' own names: the engines are named by the product, the models by the catalog. */
const lineOf = (id: PartId): string => words().parts[id];

/** Whether a part still has to be fetched by the install button. */
export const isToFetch = (part: Pick<PartFact, 'state'>): boolean =>
  part.state === 'missing' || part.state === 'failed';

const sum = (parts: readonly PartFact[]): number =>
  parts.reduce((total, part) => total + (part.bytes ?? 0), 0);

/** The drive a part lands on: the engines' or the models'. */
const onModels = (id: PartId): boolean => id === 'image' || id === 'assistant';

/**
 * The first short drive for what the install would fetch: what it needs there and what is free (bytes), or null when every drive has room
 * (or is not read). When both lie on one drive, their needs add up against its one free room.
 */
export function shortRoom(
  parts: readonly PartFact[],
  engineDisk: DiskRoom | null,
  modelsDisk: DiskRoom | null,
): { need: number; free: number } | null {
  const left = parts.filter(isToFetch);
  const engines = sum(left.filter((part) => !onModels(part.id)));
  const models = sum(left.filter((part) => onModels(part.id)));
  const together = engineDisk !== null && engineDisk.drive === modelsDisk?.drive;
  const checks: { need: number; disk: DiskRoom | null }[] = together
    ? [{ need: engines + models, disk: engineDisk }]
    : [
        { need: engines, disk: engineDisk },
        { need: models, disk: modelsDisk },
      ];
  for (const { need, disk } of checks) {
    if (disk !== null && need > disk.freeMb * MIB) {
      return { need, free: disk.freeMb * MIB };
    }
  }
  return null;
}

function partView(part: PartFact): PartView {
  const failed = part.state === 'failed';
  let figure: string | null = null;
  if (part.state === 'missing' && part.bytes !== null) {
    figure = formatGb(part.bytes);
  } else if (part.state === 'running' && part.bytes !== null) {
    figure = words().of(formatGb(part.bytes * part.fraction), formatGb(part.bytes));
  }
  return {
    id: part.id,
    icon: ICONS[part.id],
    name: part.name,
    line: failed ? w().web.entities.environment.installFailed : lineOf(part.id),
    state: part.state,
    figure,
    fraction: part.state === 'running' ? part.fraction : null,
  };
}

/** The card's name and its whole gigabytes of memory; null when no card was found. */
function cardLine(gpu: LocalInstallFacts['gpu']): readonly string[] | null {
  if (gpu === null) {
    return null;
  }
  const memory =
    gpu.memoryMb === null ? [] : [formatWholeGb(Math.max(1, Math.round(gpu.memoryMb / 1024)))];
  return [gpu.name, ...memory];
}

/** The alert word of a card that does not fit: the memory the smallest model needs, or only that this PC does not draw locally while the catalog is unread. */
const warningOf = (thresholdMb: number | null): string =>
  thresholdMb === null
    ? w().web.entities.environment.hardware.titleNone
    : words().noFit(formatWholeGb(Math.ceil(thresholdMb / 1024)));

/** The bytes the install still has to fetch: the sum of the parts to fetch. */
export const bytesToFetch = (parts: readonly PartFact[]): number => sum(parts.filter(isToFetch));

/** The line of a refused folder; `need` is what the parts need there. */
function problemLine(problem: FolderProblem, need: number): string {
  const t = words().folder;
  switch (problem.kind) {
    case 'room':
      return t.noRoom(formatGb(need));
    case 'write':
      return t.readOnly;
    case 'long':
      return t.tooLong;
    case 'rule':
      return problem.line;
  }
}

/**
 * Why the folder cannot be changed now, as the tooltip's second line: a part is queued or on its way into it, or one is installed
 * there. Moving a folder that holds anything stays the settings' own act. Undefined while it can be changed.
 */
function changeReason(parts: readonly PartFact[]): string | undefined {
  if (parts.some((part) => part.state === 'queued' || part.state === 'running')) {
    return words().folder.busy;
  }
  return parts.some((part) => part.state === 'installed') ? words().folder.holds : undefined;
}

/**
 * The first row: the folder with its free room, its refusal (a refused pick, or a folder in force without room for what is left to
 * fetch) and its change button (only where a folder dialog can open; it breathes while a pick is judged).
 */
function folderView(
  facts: LocalInstallFacts,
  folder: FolderFacts,
  short: { need: number; free: number } | null,
  missingBytes: number,
): FolderView {
  const problem: FolderProblem | null =
    folder.refused ?? (short === null ? null : { kind: 'room' });
  return {
    name: words().folder.name,
    path: folder.path,
    free: freeRoomLabel(folder.free),
    refusal:
      problem === null
        ? null
        : problemLine(problem, folder.refused === null ? (short?.need ?? 0) : missingBytes),
    pick: folder.canPick
      ? {
          busy: folder.picking,
          reason: folder.picking ? undefined : changeReason(facts.parts),
        }
      : null,
  };
}

/**
 * What the first screen draws and offers, from the studio's facts: the folder row (the folder for the engines and the models, its free
 * room, a refusal of it and its change), the rows with their sizes and progress, the card's line (or the alert word of a card the fit
 * rule says does not fit, with the rule's threshold), and the install button (quiet on a card that does not fit, disabled while the
 * folder lacks room or is refused). Pure: every state is one call.
 */
export function localInstallView(facts: LocalInstallFacts): LocalInstallView {
  const left = facts.parts.filter(isToFetch);
  const missingBytes = sum(left);
  const noFit = facts.tier === 'none';
  // a drive's room is judged only for what is still to fetch
  const shortAt = shortRoom(facts.parts, facts.engineDisk, facts.modelsDisk);
  const short = left.length === 0 ? null : shortAt;
  const folder =
    facts.folder === null ? null : folderView(facts, facts.folder, short, missingBytes);
  // started: something is on its way or has failed; a screen whose parts are only here or still missing has not begun
  const begun = facts.parts.some((part) => ['queued', 'running', 'failed'].includes(part.state));
  return {
    parts: facts.parts.map(partView),
    gpu: noFit ? null : cardLine(facts.gpu),
    warning: noFit ? warningOf(facts.thresholdMb) : null,
    folder,
    missingBytes,
    started: begun || left.length === 0,
    install:
      left.length === 0
        ? null
        : {
            // the pins and catalogs may not weigh a part: with no figure to add up the button only says what it does
            label:
              missingBytes === 0 ? w().common.install : words().install(formatGb(missingBytes)),
            quiet: noFit,
            disabled: short !== null || facts.folder?.refused != null,
          },
  };
}

/** The footer's buttons of one screen. */
export interface FooterView {
  /** «Назад» stands from the second screen on. */
  back: boolean;
  /** The install button demoted on a card that does not fit (the first screen only), with its words. */
  quietInstall: string | null;
  /** «Пропустити крок»: the screen's job is not started and holds no connection. */
  skip: boolean;
  /** The primary button: «Встановити · …», «Далі», «Готово», or none. */
  primary: { kind: 'install' | 'next' | 'done'; label: string; disabled: boolean } | null;
}

/** What the footer shows on screen `at` (1-based). `connected`: the servers screen holds a connection. */
export function footerView(at: 1 | 2 | 3, view: LocalInstallView, connected: boolean): FooterView {
  const back = at > 1;
  if (at === 3) {
    return {
      back,
      quietInstall: null,
      skip: false,
      primary: { kind: 'done', label: words().done, disabled: false },
    };
  }
  const next = { kind: 'next', label: words().next, disabled: false } as const;
  if (at === 2) {
    return { back, quietInstall: null, skip: !connected, primary: connected ? next : null };
  }
  const install = view.install;
  if (install === null || view.started) {
    return { back, quietInstall: null, skip: false, primary: next };
  }
  if (install.quiet) {
    return { back, quietInstall: install.label, skip: false, primary: next };
  }
  return {
    back,
    quietInstall: null,
    skip: true,
    primary: { kind: 'install', label: install.label, disabled: install.disabled },
  };
}
