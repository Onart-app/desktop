/**
 * Fakes for the tray, the dialogs, the studio API and the login item: they record what
 * the logic did and answer what a test sets. Only test files import this file.
 */
import type {
  DialogPort,
  LoginItemOsPort,
  LoginItemPort,
  MakeWayAnswer,
  PickFileOptions,
  PickFolderOptions,
  StudioApiPort,
  SwitchAnswer,
  ThemePort,
  TrayHandlers,
  TrayImage,
  TrayPort,
} from '../ports.ts';
import type { TrayActionId, TrayMenuItem } from '../tray-menu.ts';
import type {
  DataFolderVerdict,
  FrameId,
  JobId,
  MemoryActResult,
  MemoryPart,
  ModelMemory,
  SystemStatus,
} from '@onart/contracts';

/** A tray that records its icon, its menus and lets a test click and pick. */
export interface FakeTray extends TrayPort {
  /** Tooltip of the icon; undefined until `create`. */
  tooltip: string | undefined;
  /** The picture now shown; undefined until `create`. */
  image: TrayImage | undefined;
  /** Every picture the tray was given, first to last (`create`, then each `setImage`). */
  readonly images: TrayImage[];
  /** Every menu popped up, first to last. */
  readonly menus: (readonly TrayMenuItem[])[];
  disposed: boolean;
  /** The user clicks the icon. */
  click(): void;
  /** The user right-clicks the icon (the shell builds the menu asynchronously: await `settle()`). */
  rightClick(): void;
  /** The user picks the row `id` of the last menu. */
  pick(id: TrayActionId): void;
}

/** A taskbar theme a test switches. */
export interface FakeTheme extends ThemePort {
  /** The taskbar is dark now. */
  dark: boolean;
  /** The system asks for reduced motion. */
  reducedMotion: boolean;
  /** The system's apps theme is dark now (the look's «Як у системі»); a test moves it with `switchTo` as well. */
  appsDark: boolean;
  /** The system's preferred languages, most wanted first. */
  languages: readonly string[];
  /** The user switches the system theme: `dark` changes and the listeners hear it. */
  switchTo(dark: boolean): void;
}

/** A fresh {@link FakeTheme}, dark by default (Windows 11's default). */
export const fakeTheme = (dark = true): FakeTheme => {
  const listeners: (() => void)[] = [];
  const theme: FakeTheme = {
    dark,
    reducedMotion: false,
    appsDark: dark,
    languages: ['uk-UA'],
    taskbarIsDark: () => theme.dark,
    prefersReducedMotion: () => theme.reducedMotion,
    appsAreDark: () => theme.appsDark,
    preferredLanguages: () => theme.languages,
    onChange: (listener) => {
      listeners.push(listener);
    },
    switchTo: (next) => {
      theme.dark = next;
      theme.appsDark = next;
      for (const listener of listeners) listener();
    },
  };
  return theme;
};

/** A fresh {@link FakeTray}. */
export const fakeTray = (): FakeTray => {
  let handlers: TrayHandlers | undefined;
  let select: ((id: TrayActionId) => void) | undefined;
  const tray: FakeTray = {
    tooltip: undefined,
    image: undefined,
    images: [],
    menus: [],
    disposed: false,
    create: (tooltip, given, image) => {
      tray.tooltip = tooltip;
      handlers = given;
      tray.image = image;
      tray.images.push(image);
    },
    setImage: (image) => {
      tray.image = image;
      tray.images.push(image);
    },
    popUpMenu: (items, onSelect) => {
      tray.menus.push(items);
      select = onSelect;
    },
    setToolTip: (tooltip) => {
      tray.tooltip = tooltip;
    },
    dispose: () => {
      tray.disposed = true;
    },
    click: () => {
      handlers?.onOpen();
    },
    rightClick: () => {
      handlers?.onContextMenu();
    },
    pick: (id) => {
      select?.(id);
    },
  };
  return tray;
};

/** The system's folder picker: answers what a test sets and keeps the questions. */
export interface FakeDialogs extends DialogPort {
  /** What `pickFolder` resolves: the chosen folders (none = the user cancelled). */
  folders: readonly string[];
  /** Makes `pickFolder` reject. */
  pickFails: boolean;
  /** The folder questions asked. */
  readonly picked: PickFolderOptions[];
  /** What `pickFile` resolves: the chosen files (none = the user cancelled). */
  files: readonly string[];
  /** The file questions asked. */
  readonly pickedFiles: PickFileOptions[];
}

/** A fresh {@link FakeDialogs}. */
export const fakeDialogs = (): FakeDialogs => {
  const dialogs: FakeDialogs = {
    folders: [],
    pickFails: false,
    picked: [],
    files: [],
    pickedFiles: [],
    pickFolder: (options) => {
      dialogs.picked.push(options);
      return dialogs.pickFails
        ? Promise.reject(new Error('no dialog'))
        : Promise.resolve(dialogs.folders);
    },
    pickFile: (options) => {
      dialogs.pickedFiles.push(options);
      return dialogs.pickFails
        ? Promise.reject(new Error('no dialog'))
        : Promise.resolve(dialogs.files);
    },
  };
  return dialogs;
};

/** A `system.status` of an idle studio, with `queue` changes applied. */
export const statusOf = (queue: Partial<SystemStatus['queue']> = {}): SystemStatus => ({
  version: '0.0.0',
  startedAt: '2026-10-17T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'ready', model: null },
  queue: {
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
    ...queue,
  },
  gpu: null,
  memory: null,
  disks: [],
});

/** One memory part of the chosen set (absent by default); `over` sets what the test needs. */
export const partOf = (over: Partial<MemoryPart> & Pick<MemoryPart, 'name'>): MemoryPart => ({
  key: 'diffusion:0123456789abcdef',
  role: 'diffusion',
  loadType: 'diffusion',
  models: [],
  chosen: true,
  untracked: false,
  device: 'gpu',
  cpuAllowed: false,
  state: 'absent',
  place: null,
  sizeMb: 4000,
  sizeFrom: 'file',
  vramMb: null,
  ramMb: null,
  ramApprox: false,
  loading: null,
  use: null,
  neededBy: 0,
  auto: false,
  where: 'auto',
  placement: null,
  parked: false,
  stale: false,
  ...over,
});

/** A `memory.status` of the given parts (no GPU reading, no transitions). */
export const memoryOf = (parts: readonly MemoryPart[] = []): ModelMemory => ({
  at: '2026-10-24T10:00:00.000Z',
  fresh: true,
  gpu: null,
  ram: null,
  cpuLoadPct: null,
  engine: null,
  parts: [...parts],
  lane: null,
  autoLoad: { diffusion: false, aux: false, llm: false },
  transitions: [],
});

/** The studio API: answers what a test sets and counts its calls. */
export interface FakeApi extends StudioApiPort {
  /** What `status` (`system.status`) resolves; undefined = the server does not answer. */
  statusAnswer: SystemStatus | undefined;
  /** What `downloads` (`models.downloads`) resolves: the files queued or downloading; undefined = the server does not answer. */
  downloadsAnswer: number | undefined;
  /** What `anonymousActive` (`anonymous.status`'s `active`) resolves; undefined = the server does not answer. */
  anonymousAnswer: boolean | undefined;
  /** What `memory` (`memory.status`) resolves; undefined = the server does not answer. */
  memoryAnswer: ModelMemory | undefined;
  /** The share of its steps a running job has done, per job id; a job not in it counts no steps yet. */
  readonly fractions: Map<JobId, number>;
  /** «Усе в памʼять» calls. */
  loadCalls: number;
  /** Makes `loadChosen` reject, as an unreachable server does. */
  loadFails: boolean;
  /** «Усе з памʼяті» calls. */
  unloadCalls: number;
  /** Makes `unloadAll` reject, as an unreachable server does. */
  unloadFails: boolean;
  /** The image path `frames.get` answers per frame id; a frame not in it is unknown. */
  readonly framePaths: Map<FrameId, string>;
  /** The ids `framePath` or `dragPath` was asked for, in order. */
  readonly pathCalls: FrameId[];
  /** Makes `framePath` and `dragPath` reject, as an unreachable server does. */
  pathFails: boolean;
  /** What `dataFolderCheck` answers per path; a path not in it is an empty folder. */
  readonly verdicts: Map<string, DataFolderVerdict>;
  /** The paths `dataFolderCheck` was asked about, in order. */
  readonly checked: string[];
  /** Makes `dataFolderCheck` reject, as an unreachable server does. */
  checkFails: boolean;
  /** What `switchDataFolder` answers; `ok` unless a test says otherwise. */
  switchAnswer: SwitchAnswer;
  /** The folders `switchDataFolder` was asked to serve, in order. */
  readonly switched: string[];
  /** The installer file name `updateStop` answers once the «Оновити» act has handed the studio over; none until a test sets it. */
  handOver: string | undefined;
  /** Makes `updateStop` answer that the studio stops to make way for the other copy of Onart. */
  madeWay: boolean;
  /** What `makeWay` (the ask to the other copy's studio) answers; accepted unless a test says otherwise. */
  makeWayAnswer: MakeWayAnswer;
  /** How many times the other copy was asked to stop. */
  makeWayCalls: number;
}

/** A fresh {@link FakeApi} with an idle studio. */
export const fakeApi = (): FakeApi => {
  const api: FakeApi = {
    statusAnswer: statusOf(),
    downloadsAnswer: 0,
    anonymousAnswer: false,
    memoryAnswer: memoryOf(),
    fractions: new Map(),
    loadCalls: 0,
    loadFails: false,
    unloadCalls: 0,
    unloadFails: false,
    framePaths: new Map(),
    pathCalls: [],
    pathFails: false,
    verdicts: new Map(),
    checked: [],
    checkFails: false,
    switchAnswer: { ok: true },
    switched: [],
    handOver: undefined,
    madeWay: false,
    makeWayAnswer: { ok: true },
    makeWayCalls: 0,
    updateStop: () =>
      Promise.resolve(
        api.madeWay
          ? { kind: 'other-copy' }
          : api.handOver === undefined
            ? undefined
            : { kind: 'installer', name: api.handOver },
      ),
    makeWay: () => {
      api.makeWayCalls += 1;
      return Promise.resolve(api.makeWayAnswer);
    },
    switchDataFolder: (path) => {
      api.switched.push(path);
      return Promise.resolve(api.switchAnswer);
    },
    dataFolderCheck: (path) => {
      api.checked.push(path);
      return api.checkFails
        ? Promise.reject(new Error('studio down'))
        : Promise.resolve(api.verdicts.get(path) ?? { ok: true, path, kind: 'empty' });
    },
    framePath: (id) => {
      api.pathCalls.push(id);
      return api.pathFails
        ? Promise.reject(new Error('studio down'))
        : Promise.resolve(api.framePaths.get(id));
    },
    dragPath: (id) => {
      api.pathCalls.push(id);
      return api.pathFails
        ? Promise.reject(new Error('studio down'))
        : Promise.resolve(api.framePaths.get(id));
    },
    status: () => Promise.resolve(api.statusAnswer),
    downloads: () => Promise.resolve(api.downloadsAnswer),
    anonymousActive: () => Promise.resolve(api.anonymousAnswer),
    memory: () => Promise.resolve(api.memoryAnswer),
    jobFraction: (id) => Promise.resolve(api.fractions.get(id)),
    loadChosen: () => {
      api.loadCalls += 1;
      return api.loadFails
        ? Promise.reject(new Error('studio down'))
        : Promise.resolve<MemoryActResult>({ started: [], refused: [] });
    },
    unloadAll: () => {
      api.unloadCalls += 1;
      return api.unloadFails
        ? Promise.reject(new Error('studio down'))
        : Promise.resolve<MemoryActResult>({ started: [], refused: [] });
    },
  };
  return api;
};

/** An autostart setting that a test flips and reads. */
export interface FakeLoginItem extends LoginItemPort {
  enabled: boolean;
}

/** A fresh {@link FakeLoginItem}, off. */
export const fakeLoginItem = (): FakeLoginItem => {
  const item: FakeLoginItem = {
    enabled: false,
    isEnabled: () => item.enabled,
    setEnabled: (enabled) => {
      item.enabled = enabled;
    },
  };
  return item;
};

/** The Electron login-item calls on a fake registry, with every call recorded. */
export interface FakeLoginItemOs extends LoginItemOsPort {
  /** Every call, in order: `get` or `set:on` / `set:off`, with the start arguments it carried. */
  readonly calls: { readonly kind: string; readonly args: readonly string[] }[];
  /** The registry entry: the start arguments it was written with, or undefined when there is none. */
  entry: readonly string[] | undefined;
  /** The user switched the entry off in Windows Startup apps: the entry stays, Windows does not launch it. */
  disabled: boolean;
}

/**
 * A fresh {@link FakeLoginItemOs}. Like Windows, it finds the entry only when the arguments asked
 * with equal the ones written. `packaged` defaults to false, as in every test and dev run.
 */
export const fakeLoginItemOs = (packaged = false): FakeLoginItemOs => {
  const os: FakeLoginItemOs = {
    packaged,
    calls: [],
    entry: undefined,
    disabled: false,
    readLogin: (args) => {
      os.calls.push({ kind: 'get', args });
      const openAtLogin = os.entry?.join('\0') === args.join('\0');
      return { openAtLogin, willLaunch: openAtLogin && !os.disabled };
    },
    setOpenAtLogin: (enabled, args) => {
      os.calls.push({ kind: enabled ? 'set:on' : 'set:off', args });
      os.entry = enabled ? args : undefined;
      os.disabled = false;
    },
  };
  return os;
};

/** Lets pending promise callbacks run (the fakes resolve at once, so a few turns suffice). */
export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

/** Lets chains of promises that wait on one another run to their end (a start that waits on a page, a restart from the tray). */
export const settleFully = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1) await settle();
};
