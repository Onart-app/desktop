/**
 * The tray menu as a pure model: what the user sees in the tray, decided from
 * `memory.status`, the autostart setting and whether a restart or stop runs. No Electron here; `electron-ports.ts` turns
 * the items into a native menu and `tray.ts` runs the action behind each id. The memory rows say what is in memory and
 * why an action waits: the reason is in the label (no tooltips), a greyed row carries it, and a row that does not
 * apply is hidden.
 */
import { canUnload } from '@onart/contracts/light';

import { words } from './speech.ts';

import type { MemoryPart, ModelMemory } from '@onart/contracts';

/** The action behind a menu item. */
export type TrayActionId =
  | 'open-studio'
  | 'open-browser'
  | 'memory-info'
  | 'load-all'
  | 'unload-all'
  | 'open-memory'
  | 'restart-backend'
  | 'stop-backend'
  | 'support-report'
  | 'toggle-autostart'
  | 'quit';

/** One menu row. */
export type TrayMenuItem =
  | {
      readonly kind: 'item';
      readonly id: TrayActionId;
      /** What the user reads (Ukrainian). */
      readonly label: string;
      readonly enabled: boolean;
      /** Set for a toggle; absent for a plain row. */
      readonly checked?: boolean;
    }
  | { readonly kind: 'separator' };

/** What the menu is built from. */
export interface TrayMenuInput {
  /** `memory.status`; undefined when the server does not answer (then no memory rows and no stop row). */
  readonly memory: ModelMemory | undefined;
  /** The OS autostart setting; undefined when the shell cannot toggle it (a dev run, 6.1d). */
  readonly autostart: boolean | undefined;
  /** A restart or stop is already running: those two rows wait for it. */
  readonly working: boolean;
}

const row = (id: TrayActionId, label: string, enabled = true): TrayMenuItem => ({
  kind: 'item',
  id,
  label,
  enabled,
});

/**
 * The info row: every part in memory, chosen or «Також у памʼяті», with its place (`Памʼять: Qwen-Image 2.1 у VRAM,
 * gemma у RAM`), and a part still loading named as «завантажується» beside them; «не завантажено» / «завантажується»
 * when none is held yet. It names what «Усе з памʼяті» would unload, so the two rows never contradict each other.
 */
const infoLabel = (parts: readonly MemoryPart[]): string => {
  const text = words().tray;
  // a part the engine names by nothing carries the backend's English placeholder: the tray says its own word
  const nameOf = (part: MemoryPart): string =>
    part.unnamed === true ? text.unnamedPart : (part.name ?? text.otherSideModel);
  const held = parts.flatMap((part) =>
    part.place === null ? [] : [text.held(nameOf(part), text.place[part.place])],
  );
  const loading = parts.flatMap((part) =>
    part.place === null && (part.state === 'loading' || part.state === 'waiting')
      ? [text.loadingPart(nameOf(part))]
      : [],
  );
  if (held.length === 0) {
    return loading.length > 0 ? text.infoLoading : text.infoNone;
  }
  return text.info([...held, ...loading]);
};

/**
 * «Усе в памʼять» while a chosen part is absent: greyed «| немає місця» when every such part was refused for its room
 * (the lasting `room` of its last load), else live.
 */
const loadAllRows = (parts: readonly MemoryPart[]): TrayMenuItem[] => {
  const absent = parts.filter((part) => part.chosen && part.state === 'absent');
  if (absent.length === 0) return [];
  const refused = absent.every((part) => part.room !== undefined);
  return refused
    ? [row('load-all', words().tray.loadAllNoRoom, false)]
    : [row('load-all', words().tray.loadAll)];
};

/**
 * «Усе з памʼяті» while anything is held: live when `canUnload` allows every held part, else greyed with the reason
 * («іде генерація» when a job or the LLM holds one, else the change in progress).
 */
const unloadAllRows = (parts: readonly MemoryPart[]): TrayMenuItem[] => {
  const held = parts.filter((part) => part.place !== null);
  if (held.length === 0) return [];
  const reasons = held.flatMap((part) => {
    const verdict = canUnload(part);
    return verdict.ok ? [] : [verdict.reason];
  });
  const text = words().tray;
  if (reasons.length === 0) return [row('unload-all', text.unloadAll)];
  const label = reasons.includes('in-use') ? text.unloadAllInUse : text.unloadAllChanging;
  return [row('unload-all', label, false)];
};

/** The memory group: the info row, load all, unload all, and the window's row. Hidden with no server. */
const memoryRows = (memory: ModelMemory | undefined): TrayMenuItem[] => {
  if (memory === undefined) return [];
  return [
    row('memory-info', infoLabel(memory.parts), false),
    ...loadAllRows(memory.parts),
    ...unloadAllRows(memory.parts),
    row('open-memory', words().tray.openMemory),
  ];
};

/**
 * The backend group: restart, stop (stop only when there is a server to stop), and the support report, which stands whether the
 * studio runs or not: it is most wanted when the studio does not start.
 */
const backendRows = (hasServer: boolean, working: boolean): TrayMenuItem[] => [
  row('restart-backend', words().tray.restartBackend, !working),
  ...(hasServer ? [row('stop-backend', words().tray.stopBackend, !working)] : []),
  row('support-report', words().tray.supportReport),
];

/** The autostart toggle, when the shell can set it. */
const autostartRows = (autostart: boolean | undefined): TrayMenuItem[] =>
  autostart === undefined
    ? []
    : [
        {
          kind: 'item',
          id: 'toggle-autostart',
          label: words().tray.autostart,
          enabled: true,
          checked: autostart,
        },
      ];

/**
 * The tray menu for `input`, in this order: open the studio / in the browser; the memory group (its info row, «Усе в памʼять»
 * and «Усе з памʼяті» when they apply, «Відкрити памʼять»; hidden with no server); restart and stop the backend, the support report;
 * the autostart toggle (hidden when unknown); quit. Groups are split by separators, and an empty group leaves no
 * separator behind.
 */
export const buildTrayMenu = (input: TrayMenuInput): readonly TrayMenuItem[] => {
  const groups: TrayMenuItem[][] = [
    [row('open-studio', words().tray.openStudio), row('open-browser', words().tray.openBrowser)],
    memoryRows(input.memory),
    backendRows(input.memory !== undefined, input.working),
    autostartRows(input.autostart),
    [row('quit', words().tray.quit)],
  ];
  const items: TrayMenuItem[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    if (items.length > 0) items.push({ kind: 'separator' });
    items.push(...group);
  }
  return items;
};
