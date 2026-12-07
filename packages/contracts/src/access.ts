/**
 * Who may call which procedure of `apiContract`, and what each one does. A request whose
 * `Host` is not loopback comes from another device (the phone, through Tailscale Serve); it may read, and it may do what the
 * user's five rights allow (`remote-rights.ts`; by default generate), but never what only this PC may do (the PC's paths,
 * Explorer, the network, the password, the rights). This is the one list: the server refuses the rest with `FORBIDDEN`
 * (`remoteDoorOf`), the SPA disables their controls from it.
 * The same file holds the agents' side: which procedures only the user may call (their effects are in
 * `procedure-effects.ts`), which `onart api` and the MCP tools `api_read` / `api_change` are built from.
 * `access.test.ts` fails when a procedure of the contract is missing from a table.
 */

import {
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  LAUNCHER_CLIENT_NAME,
  SHELL_CLIENT_NAME,
  SPA_CLIENT_NAME,
} from './constants.ts';
import { procedureEffect } from './procedure-effects.ts';

import type { RemoteRight } from './remote-rights.ts';

/** The board of a workspace: names, frame ids and places, no path, no file. */
const ANY_HOST_BOARD_PROCEDURES = [
  'board.get',
  'board.place',
  'board.unplace',
  'board.note.add',
  'board.note.edit',
  'board.note.delete',
] as const;

/** Acts in the PC's own window and writes the front's log on the PC: another device's window never acts. */
const WINDOW_PROCEDURES = ['ui.command', 'ui.reply', 'ui.log'] as const;

/**
 * Procedures only a loopback request may call, whatever the rights say: they stop the studio, open Explorer, name or read a path
 * of the PC, or are the PC's own plumbing. A right can never open one of these (`remoteDoorOf`).
 */
export const PC_ONLY_PROCEDURES = [
  'system.shutdown',
  // Makes the studio serve another folder of the PC: stops its work and closes its database.
  'system.switchDataFolder',
  // Reads a folder of the PC (its project counts) by a path the caller names.
  'settings.dataFolderCheck',
  // Installs a newer version of the app: stops the studio and runs an installer, the PC's own business.
  'update.apply',
  'update.cancel',
  // Opens Explorer on the user's screen.
  'models.openFolder',
  'models.revealFile',
  'loras.openFolder',
  'llm.openFolder',
  'helpers.openFolder',
  'settings.openFolder',
  // Sends the key of a connection the person typed (or a stored one) to a service of his own choosing: his key and his network, never an agent's.
  'cloud.check',
  // Copies the gallery to another folder and rewrites where every frame lives.
  'gallery.move',
  // Reads the weight of a folder and the free room of a drive the caller names: the PC's own business, like the move.
  'gallery.room',
  // The same move for the models and engine folders, its stop and its ask's figures: the PC's own business.
  'folders.move',
  'folders.cancel',
  'folders.room',
  'folders.status',
  'frames.reveal',
  // Names the paths of a development studio's own debug folder: the PC's own business.
  'frames.areas',
  // Writes a session frame's plain picture to disk for the shell's OS drag: the user's action on the PC.
  'frames.dragFile',
  // Names a folder of the PC and rewrites the paths of a project's rows and sidecars to it.
  'projects.relocate',
  // Names a folder of the PC where a workspace's new projects are made.
  'workspaces.setStorage',
  // Starts the MCP server again after it failed, and a command's own failure for the call log: processes and agents of the PC.
  'agent.retry',
  'agent.report',
  // The check runs of the other devices and the address of the check page: the PC's own business, never another device's.
  'https.status',
  // Copies an image from a path of the PC; a phone has no such path.
  // Its bytes twin `assets.upload` (and `frames.import`) is open to the phone: bytes, not a path.
  'assets.import',
  // Write and read the files that move a studio to another PC, by paths of the PC, and replace the settings with a file's.
  'transfer.exportSettings',
  'transfer.previewSettings',
  'transfer.importSettings',
  'transfer.galleryContents',
  'transfer.exportGallery',
  'transfer.previewGallery',
  'transfer.importGallery',
  'transfer.status',
  'transfer.cancel',
  ...WINDOW_PROCEDURES,
] as const;

/** A right that covers procedures of its own; `generate` covers the any-host ones that are not reads ({@link ANY_HOST_PROCEDURES}). */
export type ListedRemoteRight = Exclude<RemoteRight, 'generate'>;

/**
 * The procedures each right other than `generate` covers: another device may call them only while its right is on. They are the
 * user's own actions on the PC, so each right is off until the user switches it on.
 */
export const RIGHT_PROCEDURES: Readonly<Record<ListedRemoteRight, readonly string[]>> = {
  // Downloads, stops, leftovers, deletes into the holding folder and their undos: files in the model roots.
  models: [
    'models.download',
    'models.install',
    'models.cancelDownload',
    'models.deleteLeftover',
    'models.dismissFailed',
    'models.delete',
    'models.deleteFile',
    'models.undoDelete',
    'loras.download',
    'loras.cancelDownload',
    'loras.delete',
    'loras.undoDelete',
    'llm.download',
    'llm.cancelDownload',
    'llm.delete',
    'llm.deleteFile',
    'llm.undoDelete',
    'helpers.download',
    'helpers.cancel',
    'helpers.delete',
    'helpers.undoDelete',
  ],
  // The engine and the model memory of the PC: starting, stopping, loading, freeing, the llama-server's restart.
  engine: ['system.startEngine', 'system.stopEngine', 'system.load', 'system.free', 'llm.restart'],
  // Writes the settings (not the network, the password, these rights, a path, the MCP port or the engine's flags: `namesPcSetting`) and updates the engine.
  settings: [
    'settings.set',
    'settings.testLlm',
    'environment.install',
    'environment.sync',
    'environment.cancel',
  ],
  // Deletes for good; the purge of the active anonymous session's own frames stays open (the remote guard lets it pass).
  destroy: [
    'frames.purge',
    'projects.delete',
    'projects.undelete',
    'workspaces.delete',
    'storage.emptyTrash',
    'storage.removeBuild',
  ],
};

/** The sections of `settings.set` another device never writes, whatever its rights: the network, the password, the rights, the paths, the keys of the sources and the cloud (a provider's key and the switch that lets agents spend). */
const PC_SETTINGS_SECTIONS = [
  'network',
  'access',
  'remote',
  'paths',
  'sourceKeys',
  'cloud',
  'update',
] as const;

/** The frame procedures any allowed host may call: ids and frames, no path in and none acted on. */
const ANY_HOST_FRAME_PROCEDURES = [
  'frames.get',
  'frames.list',
  // The history of a card and the pick of its main: ids and frames, no path.
  'frames.versions',
  'frames.setMain',
  'frames.vote',
  'frames.favorite',
  'frames.trash',
  'frames.restore',
  // Files and a name, like trash and restore: no path in, none revealed.
  'frames.move',
  // A copy of a frame in its own project: ids in, frames out, no path.
  'frames.duplicate',
  // A cut of a frame beside it: an id and a rectangle in, a frame out, no path.
  'frames.crop',
  // A place in the gallery's order: ids only, no path.
  'frames.order',
  // The whole order of a project's frames, back to time order or as it was: ids only, no path.
  'frames.arrange',
  'frames.comment',
] as const;

/** What a collection's delete would take (three counts, no path) and the user's own order of the workspaces (a change under the generate right). */
const ANY_HOST_COUNT_AND_ORDER_PROCEDURES = ['projects.contents', 'workspaces.order'] as const;

/**
 * Procedures any allowed host may call. Some return a path of the PC inside a frame or a model
 * file (`frames.get`, `models.files`); showing it is harmless, acting on it is not (`reveal`).
 */
export const ANY_HOST_PROCEDURES = [
  'system.health',
  'system.status',
  'system.hardware',
  'environment.status',
  // Whether a newer release stands and its notes, and a check of the release repository: facts of the app, nothing of the PC acted on.
  'update.status',
  'update.check',
  'gallery.status',
  'projects.list',
  // Open on purpose: the phone adds projects too; it names no root, the studio makes it in the workspace's place.
  'projects.add',
  // A name only: no path, no file.
  'projects.rename',
  // A mark, no path, no file.
  'projects.pin',
  // The same, a place among the projects.
  'projects.order',
  // Groups of projects: names and rows, no file; `contents` only counts what a delete would take (and names the roots outside the gallery, as `projects.list` does).
  'workspaces.list',
  'workspaces.contents',
  'workspaces.add',
  'workspaces.rename',
  'workspaces.setLook',
  'workspaces.moveProject',
  // The workspace look's picker: Google's public icon names and tags, kept in the studio's cache; nothing of the PC.
  'looks.materialIcons',
  ...ANY_HOST_COUNT_AND_ORDER_PROCEDURES,
  // The anonymous session: any of the user's devices may start or end it; it names no path.
  'anonymous.start',
  'anonymous.status',
  'anonymous.end',
  'threads.ensure',
  'threads.get',
  'turns.list',
  'turns.post',
  // A picture the studio composes in memory and hands back; no path, nothing of the PC is acted on.
  'turns.sheet',
  'generate.submit',
  'generate.more',
  // A read of the size rule: no path, no file, nothing changes.
  'generate.size',
  'postprocess.run',
  'jobs.list',
  'jobs.get',
  'jobs.cancel',
  'jobs.skip',
  'queue.status',
  'queue.pause',
  'queue.resume',
  'queue.clear',
  'llm.cancel',
  // Browsing the GGUF catalog and reading the helper's state: a phone may look, not change.
  'llm.hubList',
  'llm.hubFacets',
  'llm.hubDetail',
  'helpers.list',
  'helpers.facets',
  'helpers.detail',
  'llm.installed',
  'llm.server',
  // The model memory: a phone may load and unload, it generates; the settings stay PC-only.
  'memory.status',
  'memory.load',
  'memory.unload',
  'memory.cancel',
  ...ANY_HOST_FRAME_PROCEDURES,
  // Named selections of frames: names and frame ids, no path, no file.
  'collections.list',
  'collections.add',
  'collections.rename',
  'collections.delete',
  'collections.put',
  'collections.take',
  ...ANY_HOST_BOARD_PROCEDURES,
  // The panel's draft of a workspace: the fields of a request and gallery frame ids, no path, no file; every device reads and writes the same one.
  'draft.get',
  'draft.set',
  // Bytes of a picture, not a path of the PC: a photo from the phone is its natural input.
  'frames.import',
  'assets.upload',
  'picks.list',
  'loras.list',
  'loras.recommended',
  'loras.setTriggerWords',
  // Browsing Hugging Face through the studio: a phone may look, not download.
  'loras.hubList',
  'loras.hubFacets',
  'loras.hubDetail',
  'models.list',
  'models.files',
  // The files queued or downloading, with their progress: the same facts the events carry, no path.
  'models.downloads',
  // The downloads that ended without their file (failures and `.part` leftovers): names and sizes, no path.
  'models.endedDownloads',
  // The «Дифузія» catalog: local data and a card from Hugging Face, no path, nothing changes; a phone may look.
  'models.catalog',
  'models.catalogFacets',
  'models.detail',
  'prompt.correct',
  'prompt.describe',
  'prompt.detail',
  'llm.models',
  'settings.get',
  // The three folders' paths, sizes and free room: facts of the PC the settings already show (`pathsInForce`); nothing is named or changed.
  'settings.folders',
  // What takes the disk, by kind and drive: the same kind of fact, measured on the PC; nothing is named or changed.
  'storage.usage',
  // This month's paid calls of the cloud models and their sum: the studio's own record, no key and no path; nothing is changed.
  'cloud.spend',
  // The texts the assistant is told, per mode: facts a phone reads; the change is `settings.set`, PC-only.
  'settings.prompts',
  // The «Агент» section reads: the MCP server's state and address, the call log (no prompt text) and the skill's text.
  // Nothing here changes the PC or deletes: the switch itself is `settings.set`, PC-only.
  'agent.status',
  'agent.calls',
  'agent.skill',
  'profiles.list',
  'profiles.save',
  'profiles.rename',
  'profiles.update',
  'profiles.delete',
  'presets.list',
  'presets.save',
  'presets.rename',
  'presets.update',
  'presets.delete',
  'presets.reorder',
  'presets.restoreBuiltin',
  'events',
] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const RIGHT_OF: ReadonlyMap<string, ListedRemoteRight> = new Map(
  (Object.keys(RIGHT_PROCEDURES) as ListedRemoteRight[]).flatMap((right) =>
    RIGHT_PROCEDURES[right].map((procedure) => [procedure, right] as const),
  ),
);

const ANY_HOST: ReadonlySet<string> = new Set(ANY_HOST_PROCEDURES);

/** The keys another device never writes inside a section that is otherwise its own: the start flags of both engines, the engine's switch, and the memory ceilings (the engine's start flags too: `--reserve-vram`, `--cache-ram`). */
const PC_SETTING_KEYS: readonly (readonly [section: string, key: string])[] = [
  ['engine', 'flags'],
  ['engine', 'local'],
  ['llm', 'flags'],
  ['memory', 'ramCapMb'],
  ['memory', 'vramCapMb'],
];

/**
 * Whether a `settings.set` names a section another device never writes, the MCP port (the agents' door on this PC), the engine's and the helper's
 * start flags (a flag may carry a path of the PC: `--database-url`, `--verbose LEVEL FILE`), the engine's switch `engine.local` or a memory ceiling, or is no object (nothing is guessed:
 * it stays on the PC).
 */
const namesPcSetting = (input: unknown): boolean =>
  !isObject(input) ||
  PC_SETTINGS_SECTIONS.some((section) => input[section] !== undefined) ||
  (isObject(input.agent) && isObject(input.agent.mcp) && input.agent.mcp.port !== undefined) ||
  PC_SETTING_KEYS.some(([section, key]) => {
    const given = input[section];
    return isObject(given) && given[key] !== undefined;
  });

/**
 * Whether a call names a folder of the PC itself: `projects.add` with an explicit `outputRoot`. The studio makes a new project's
 * root, and the SPA's add never sends one, so only an agent on the PC has a path to give.
 */
const givesRoot = (procedure: string, input: unknown): boolean =>
  procedure === 'projects.add' && isObject(input) && input.outputRoot !== undefined;

/** What stands between another device and a procedure: nothing (`open`), only this PC (`pc`), or one of the rights. */
export type RemoteDoor = 'open' | 'pc' | RemoteRight;

/**
 * The door a call from another device meets: `open` for a read, a right for what changes or deletes, `pc` for what only
 * this PC may do whatever the rights say (`PC_ONLY_PROCEDURES`; `settings.set` naming the network, the password, the rights or a
 * path; `projects.add` naming a folder). A name that is on no list is `pc`: nothing unknown is opened. `access.test.ts` fails when a
 * procedure of the contract is on none.
 */
export const remoteDoorOf = (procedure: string, input?: unknown): RemoteDoor => {
  const right = RIGHT_OF.get(procedure);
  if (right !== undefined) {
    return procedure === 'settings.set' && namesPcSetting(input) ? 'pc' : right;
  }
  if (!ANY_HOST.has(procedure) || givesRoot(procedure, input)) {
    return 'pc';
  }
  return procedureEffect(procedure) === 'read' ? 'open' : 'generate';
};

/**
 * True when `host` (a `Host` header value, with or without a port) names this PC itself:
 * `127.0.0.1`, `localhost` or `[::1]`.
 */
export const isLoopbackHost = (host: string): boolean => {
  const bare = host.trim().toLowerCase().replace(/:\d+$/, '');
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '[::1]';
};

/**
 * The procedures an agent (any client outside {@link USER_CLIENT_NAMES}) may not call, each with the reason it is told. An agent
 * reaches everything else: settings, the logs' neighbours, stopping the studio, deleting. What stays closed is the
 * anonymous session, a frame's drag file, the doors the CLI and MCP call themselves (`events`, `agent.report`) and the window's own
 * doors (`ui.reply`, `ui.log`). The server
 * answers `FORBIDDEN` for these (`agent-guard.ts`) and `onart api` refuses them before the call.
 */
export const USER_ONLY_PROCEDURES: Readonly<Record<string, string>> = {
  events:
    'a stream of the studio events; `onart wait` and `onart wait-picks` follow what an agent needs',
  'frames.dragFile':
    "writes a session frame's plain picture to disk for the shell's OS drag; the only way out for an agent is copying or saving through the studio",
  'system.switchDataFolder':
    "the data folder is a setting of the user's app, changed from the app's settings only; no agent opens another studio under the user",
  'anonymous.start':
    "the anonymous session is the user's private window; an agent works in its own projects",
  'anonymous.status':
    "the anonymous session is the user's private window; an agent never learns of it",
  'anonymous.end': "ending the anonymous session deletes its frames for good; the user's to decide",
  'storage.emptyTrash':
    "emptying the trashes deletes every trashed frame for good; the user's act, asked on the screen first. An agent reads `onart disk`",
  'storage.removeBuild':
    "removing an old engine build deletes its folder with no way back; the user's act, asked on the screen first. An agent reads `onart disk`",
  'agent.report':
    "the agents' call log is the user's; `onart` and `onart mcp` report their own failures by themselves",
  'ui.reply':
    "a window's answer to an agent's command; only the window sends it, so no agent forges one (`onart window` asks through `ui.command`)",
  'ui.log':
    "the front's own log lines, written by the window; an agent reads them with `onart logs front`",
};

/**
 * User-only procedures that `onart` and `onart mcp` call themselves (`wait-picks` follows `events`, a failed command reports itself
 * through `agent.report`): the server lets an agent client through, while `onart api` and the MCP tools still refuse them.
 */
export const AGENT_PLUMBING_PROCEDURES = ['events', 'agent.report'] as const;

/**
 * The `x-onart-client` values of the user's own clients: the SPA, the shell and the launcher. This is the one list of who the
 * user is: the server serves the user-only procedures only to these, needs no word of them (`needsWord`) and its call log leaves
 * their calls out. Every other name (`cli`, `mcp`, `curl`, none at all) is an agent's.
 */
export const USER_CLIENT_NAMES = [
  SPA_CLIENT_NAME,
  SHELL_CLIENT_NAME,
  LAUNCHER_CLIENT_NAME,
] as const;

const USER_CLIENTS: ReadonlySet<string> = new Set(USER_CLIENT_NAMES);
const PLUMBING: ReadonlySet<string> = new Set(AGENT_PLUMBING_PROCEDURES);

/** True for a client of {@link USER_CLIENT_NAMES} (exact, case-sensitive); anything else is an agent's. */
export const isUserClient = (client: string | undefined): boolean =>
  client !== undefined && USER_CLIENTS.has(client);

/**
 * The procedures whose every call has no way back: a delete for good, the whole queue, the gallery's move. From an agent each
 * needs the user's word ({@link needsWord}). `projects.delete` joins them for a `purge` only.
 */
const WORD_PROCEDURES: ReadonlySet<string> = new Set([
  'frames.purge',
  'workspaces.delete',
  'queue.clear',
  'models.delete',
  'models.deleteFile',
  'loras.delete',
  'helpers.delete',
  'llm.delete',
  'llm.deleteFile',
  'collections.delete',
  'profiles.delete',
  'presets.delete',
  'gallery.move',
  'folders.move',
  // replaces the user's settings with a file's
  'transfer.importSettings',
]);

/**
 * Whether a call of an agent is an act with no way back, which keeps one explicit word of its user: a call without
 * {@link CONFIRMED_HEADER} is answered `CONFIRM_NEEDED` and nothing is done (`agent-guard.ts`; `--yes` sends the header). By
 * procedure and input: a `projects.delete` that sends the project to the trash is recoverable and passes, one with `purge` needs
 * the word. A `board.unplace` that names no things drops the places of a whole board or section, which the user laid out by hand,
 * and needs it too.
 */
export const needsWord = (procedure: string, input: unknown): boolean =>
  WORD_PROCEDURES.has(procedure) ||
  (procedure === 'projects.delete' && inputHas(input, 'purge', true)) ||
  (procedure === 'board.unplace' && inputHas(input, 'items', undefined)) ||
  // a settings file that carries the keys leaves the PC: the user ticks that, an agent does not
  (procedure === 'transfer.exportSettings' && inputHas(input, 'secrets', true));

/** Whether `input` is an object whose `key` holds `value` (an absent key holds `undefined`). */
const inputHas = (input: unknown, key: string, value: unknown): boolean =>
  typeof input === 'object' && input !== null && (input as Record<string, unknown>)[key] === value;

/** What an agent is told when {@link needsWord} holds and the word is missing: ask the user, then repeat with `--yes`. */
export const confirmNeededMessage = (procedure: string): string =>
  `${procedure} cannot be undone. Nothing was done: ask the user, and if they agree call it again with --yes (the header ${CONFIRMED_HEADER}: ${CONFIRMED_VALUE})`;

/** Whether a call is a `settings.set` that names `helpers` or the preview decoder: the pick of the helper models is the user's setting. */
const setsHelperPicks = (procedure: string, input: unknown): boolean =>
  procedure === 'settings.set' &&
  isObject(input) &&
  (input.helpers !== undefined ||
    (isObject(input.previews) && input.previews.decoder !== undefined));

/** Whether a call is a `settings.set` that names the keys of the sources: a key is the user's secret, set in the settings page only. */
const setsSourceKeys = (procedure: string, input: unknown): boolean =>
  procedure === 'settings.set' && isObject(input) && input.sourceKeys !== undefined;

/** Whether a call is a `settings.set` that names the update settings: the repository decides what installer the app would run. */
const setsUpdate = (procedure: string, input: unknown): boolean =>
  procedure === 'settings.set' && isObject(input) && input.update !== undefined;

/** Whether a call is a `settings.set` that names the cloud: a provider's key and the switch that lets agents spend are the user's. */
const setsCloud = (procedure: string, input: unknown): boolean =>
  procedure === 'settings.set' && isObject(input) && input.cloud !== undefined;

/** Whether a call is a `settings.set` that names the trash's period: setting it arms the deletion of trashed frames for good. */
const setsTrashPeriod = (procedure: string, input: unknown): boolean =>
  procedure === 'settings.set' && isObject(input) && input.storage !== undefined;

/**
 * Why `onart api` and the MCP tools refuse `procedure` called with `input`, or undefined: a user-only procedure, or a stop of the
 * studio that forces its way over open work (`system.shutdown` with `force` is the user's own quit from the app). Each message
 * names the procedure and the reason.
 */
export const doorRefusal = (procedure: string, input: unknown): string | undefined => {
  const reason = Object.hasOwn(USER_ONLY_PROCEDURES, procedure)
    ? USER_ONLY_PROCEDURES[procedure]
    : undefined;
  if (reason !== undefined) {
    return `${procedure} is the user's: ${reason}`;
  }
  if (setsHelperPicks(procedure, input)) {
    return "settings.set with helpers or previews.decoder is the user's: the pick of a helper model is his setting; an agent names a row by its id (`onart helpers`) and never picks it";
  }
  if (setsSourceKeys(procedure, input)) {
    return "settings.set with sourceKeys is the user's: a key or token of a source is his secret, set by him in the settings; an agent never stores one";
  }
  if (setsUpdate(procedure, input)) {
    return "settings.set with update is the user's: the repository decides which installer the app would run; an agent reads the status and never sets it";
  }
  if (setsCloud(procedure, input)) {
    return "settings.set with cloud is the user's: a provider's key is his secret and the switch that lets agents spend is his money; an agent never sets either";
  }
  if (setsTrashPeriod(procedure, input)) {
    return "settings.set with storage is the user's: the trash's period deletes trashed frames for good by itself; an agent reads it and never sets it";
  }
  return procedure === 'system.shutdown' &&
    typeof input === 'object' &&
    input !== null &&
    (input as { force?: unknown }).force !== undefined
    ? "system.shutdown with force is the user's own quit from the app: it stops the studio over work the user has open"
    : undefined;
};

/**
 * The refusal a server gives a caller that is not the user's ({@link isUserClient}): {@link doorRefusal} except for the plumbing
 * the doors call themselves ({@link AGENT_PLUMBING_PROCEDURES}).
 */
export const agentRefusal = (procedure: string, input: unknown): string | undefined =>
  PLUMBING.has(procedure) ? undefined : doorRefusal(procedure, input);
