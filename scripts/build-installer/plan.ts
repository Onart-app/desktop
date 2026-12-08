/**
 * The pure half of the installer build script: the electron-builder configuration, the app stub electron-builder packs,
 * the environment that keeps its caches on E:, the guards on the output folder, and the
 * comparison that proves nothing new appeared on C:. Nothing here touches the disk or starts a
 * process, so `plan.test.ts` can pin all of it; `steps.ts` does the work.
 */
import { join } from 'node:path';

import {
  HEAVY_FOLDER,
  INSTALL_FOLDERS_FILE,
  PROGRAM_FOLDER,
} from '../../packages/contracts/src/install-folders.ts';
import { PRODUCT_APP_ID, PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { en } from '../../packages/i18n/src/en/index.ts';
import { uk } from '../../packages/i18n/src/uk/index.ts';
import { LAYOUT_MARKER_FILE } from '../../apps/server/src/runtime-layout.ts';
import { OUT_FOLDERS, outDirProblem } from '../build-app/plan.ts';

import { NSIS_INCLUDE } from './guards.ts';

/** The static script whose `customWelcomePage` macro shows the requirements page, next to this module. */
export const REQUIREMENTS_PAGE = join(import.meta.dirname, 'requirements-page.nsh');

/** The static script of the installer's folder page (the Onart folder and the folder for engines and models), next to this module. */
export const FOLDERS_PAGE = join(import.meta.dirname, 'folders-page.nsh');

/** The static script of the uninstall wizard's page, next to this module. */
export const UNINSTALL_PAGE = join(import.meta.dirname, 'uninstall-page.nsh');

/**
 * The folder of the script the uninstall wizard's page runs with the bundled `node.exe` (`offer.ts` and its modules: it lists and
 * removes what Onart brought), next to this module; shipped whole as `resources/uninstall`. Its tests live outside it.
 */
export const UNINSTALL_SCRIPTS = join(import.meta.dirname, 'uninstall');

/** The folder of `resources` that holds the wizard's script and the hashes it reads. */
export const UNINSTALL_RESOURCES = 'uninstall';

/** The words of one language of the installer, from a translation tree (`installer.*`). */
type InstallerWords = typeof uk.installer;

/** One language of the installer: electron-builder's language id, the NSIS language id and the installer's words. */
interface InstallerLanguage {
  readonly id: string;
  readonly lcid: number;
  readonly words: InstallerWords;
}

/**
 * The languages of the installer with the words of the translation trees, English first: NSIS picks the language of the
 * system and falls back to the first one inserted when the system's is not here.
 */
const INSTALLER_LANGUAGES: readonly InstallerLanguage[] = [
  { id: 'en_US', lcid: 1033, words: en.installer },
  { id: 'uk_UA', lcid: 1058, words: uk.installer },
];

/** `text` as the body of an NSIS double-quoted string: `$` and `"` escaped, line breaks as `$\r$\n`. */
export const nsisString = (text: string): string =>
  text.replaceAll('$', '$$$$').replaceAll('"', '$\\"').replace(/\r?\n/g, '$\\r$\\n');

/** Why the folder page refuses a field's folder: the key `OnartJudge` (`folders-page.nsh`) returns. */
export type FolderRefusal = keyof InstallerWords['folders']['refusals'];

/**
 * The folder page's refusals, the one table of them: the key the page's judge returns, the fields it can refuse (`onart`, the
 * Onart folder; `heavy`, the folder for engines and models), the `LangString` of the reason the line under the field shows and
 * its word. `folders-page.test.ts` holds the page's judge and lines to it. The heavy field is never refused for its room: the
 * engines and the models are fetched only when chosen, and Onart installs on any PC. `long` is a folder too long for the
 * deepest path the install writes in it: the Onart folder (`longestOnartFolder`) or the folder for engines and models (the
 * engine's, `engineFolderLimits`).
 */
export const FOLDER_REFUSALS: readonly {
  readonly reason: FolderRefusal;
  readonly fields: readonly ('onart' | 'heavy')[];
  readonly string: string;
}[] = [
  { reason: 'path', fields: ['onart', 'heavy'], string: 'onartFoldersNoPath' },
  { reason: 'long', fields: ['onart', 'heavy'], string: 'onartFoldersLong' },
  { reason: 'top', fields: ['onart', 'heavy'], string: 'onartFoldersTop' },
  { reason: 'drive', fields: ['onart', 'heavy'], string: 'onartFoldersNoDrive' },
  { reason: 'system', fields: ['onart', 'heavy'], string: 'onartFoldersSystem' },
  { reason: 'inside', fields: ['heavy'], string: 'onartFoldersInside' },
  { reason: 'room', fields: ['onart'], string: 'onartFoldersRoom' },
  { reason: 'full', fields: ['onart'], string: 'onartFoldersFull' },
];

/**
 * The `LangString`s the static scripts read, each with the word it holds: the requirements page's title and text
 * (`requirements-page.nsh`), the folder page's words and its refusals ({@link FOLDER_REFUSALS}, `folders-page.nsh`).
 */
export const INSTALLER_STRINGS: readonly {
  readonly name: string;
  readonly word: (words: InstallerWords) => string;
}[] = [
  { name: 'onartRequirementsTitle', word: (words) => words.requirements.title },
  { name: 'onartRequirementsText', word: (words) => words.requirements.text },
  { name: 'onartFoldersTitle', word: (words) => words.folders.title },
  { name: 'onartFoldersSubtitle', word: (words) => words.folders.subtitle },
  { name: 'onartFoldersOnart', word: (words) => words.folders.onart },
  { name: 'onartFoldersHeavy', word: (words) => words.folders.heavy },
  { name: 'onartFoldersNeeds', word: (words) => words.folders.needs },
  { name: 'onartFoldersHeavyFirst', word: (words) => words.folders.heavyFirst },
  { name: 'onartFoldersFreeOn', word: (words) => words.folders.freeOn },
  { name: 'onartFoldersDecimal', word: (words) => words.folders.decimal },
  { name: 'onartFoldersLater', word: (words) => words.folders.later },
  ...FOLDER_REFUSALS.map(({ reason, string }) => ({
    name: string,
    word: (words: InstallerWords) => words.folders.refusals[reason],
  })),
];

/**
 * The names the static scripts take from the code's owners, as `!define`s of the generated include: the program's folder and the
 * heavy folder's default in the Onart folder, and the handoff file a fresh install leaves for the first start.
 */
export const INSTALLER_DEFINES: Readonly<Record<string, string>> = {
  ONART_PROGRAM_FOLDER: PROGRAM_FOLDER,
  ONART_HEAVY_FOLDER: HEAVY_FOLDER,
  ONART_FOLDERS_FILE: INSTALL_FOLDERS_FILE,
};

/**
 * The `LangString`s of the uninstall wizard's page (`uninstall-page.nsh`): only the uninstaller has that page, so the include
 * defines them in the uninstaller's own pass.
 */
const UNINSTALLER_STRINGS: readonly {
  readonly name: string;
  readonly word: (words: InstallerWords) => string;
}[] = [
  { name: 'onartUnTitle', word: (words) => words.uninstall.title },
  { name: 'onartUnSubtitle', word: (words) => words.uninstall.subtitle },
  { name: 'onartUnRowProgram', word: (words) => words.uninstall.rows.program },
  { name: 'onartUnRowGallery', word: (words) => words.uninstall.rows.gallery },
  { name: 'onartUnRowData', word: (words) => words.uninstall.rows.data },
  { name: 'onartUnRowEngines', word: (words) => words.uninstall.rows.engines },
  { name: 'onartUnRowModels', word: (words) => words.uninstall.rows.models },
  { name: 'onartUnKept', word: (words) => words.uninstall.kept },
  { name: 'onartUnOnlyCreated', word: (words) => words.uninstall.onlyCreated },
  { name: 'onartUnFrees', word: (words) => words.uninstall.frees },
  { name: 'onartUnProgressTitle', word: (words) => words.uninstall.progressTitle },
  { name: 'onartUnProgressSubtitle', word: (words) => words.uninstall.progressSubtitle },
  // NSIS's own name for the uninstaller window's caption: the stock language file's "<name> Uninstall" gives way to ours
  { name: '^UninstallCaption', word: (words) => words.uninstall.caption },
  { name: 'onartUnDecimal', word: (words) => words.uninstall.decimal },
  { name: 'onartUnLessThanMb', word: (words) => words.uninstall.lessThanMb },
  { name: 'onartUnMoreThan', word: (words) => words.uninstall.moreThan },
  { name: 'onartUnCounting', word: (words) => words.uninstall.counting },
  { name: 'onartUnStopping', word: (words) => words.uninstall.stopping },
  { name: 'onartUnNotStopped', word: (words) => words.uninstall.notStopped },
  { name: 'onartUnRemoving', word: (words) => words.uninstall.removing },
  { name: 'onartUnRemovalTimedOut', word: (words) => words.uninstall.removalTimedOut },
  { name: 'onartUnRunValueKept', word: (words) => words.uninstall.runValueKept },
  { name: 'onartUnPathTimedOut', word: (words) => words.uninstall.pathTimedOut },
  { name: 'onartUnUnlisted', word: (words) => words.uninstall.unlisted },
  { name: 'onartUnFinishTitle', word: (words) => words.uninstall.finishTitle },
  { name: 'onartUnDone', word: (words) => words.uninstall.done },
  { name: 'onartUnFreed', word: (words) => words.uninstall.freed },
  { name: 'onartUnLeft', word: (words) => words.uninstall.left },
  { name: 'onartUnSharedWhy', word: (words) => words.uninstall.sharedWhy },
  { name: 'onartUnLeftOthers', word: (words) => words.uninstall.leftOthers },
  { name: 'onartUnLeftFailed', word: (words) => words.uninstall.leftFailed },
];

/** The byte order mark (U+FEFF) a Unicode NSIS reads a UTF-8 script by. */
export const UTF8_BOM = String.fromCharCode(0xfeff);

/**
 * The include electron-builder reads (`nsis.include`): the names of {@link INSTALLER_DEFINES} and the longest Onart folder
 * (`ONART_FOLDER_MAX_LENGTH`, `longest`), the longest folder for engines and models (`ONART_HEAVY_MAX_LENGTH`, `longestHeavy`), the `LangString`s ({@link INSTALLER_STRINGS}), then the static scripts. Only the
 * installer has its pages, so their strings stand in `!ifndef BUILD_UNINSTALLER`. The text is Unicode (Cyrillic), so the file
 * starts with the UTF-8 byte order mark NSIS reads it by; the static scripts stay ASCII.
 */
const installerInclude = (
  scripts: readonly string[],
  longest: number,
  longestHeavy: number,
): string => {
  const strings = (list: typeof INSTALLER_STRINGS): string[] =>
    INSTALLER_LANGUAGES.flatMap(({ lcid, words }) =>
      list.map(
        ({ name, word }) => `  LangString ${name} ${String(lcid)} "${nsisString(word(words))}"`,
      ),
    );
  return `${UTF8_BOM}${[
    '; Generated by scripts/build-installer: the names of the code, the installer words from the translation trees, then the static scripts.',
    ...Object.entries(INSTALLER_DEFINES).map(([name, value]) => `!define ${name} "${value}"`),
    `!define ONART_FOLDER_MAX_LENGTH ${String(longest)}`,
    `!define ONART_HEAVY_MAX_LENGTH ${String(longestHeavy)}`,
    '!ifndef BUILD_UNINSTALLER',
    ...strings(INSTALLER_STRINGS),
    '!else',
    ...strings(UNINSTALLER_STRINGS),
    '!endif',
    ...scripts.map((file) => `!include "${file}"`),
    '',
  ].join('\r\n')}`;
};

/** The pinned electron-builder release; `pnpm dlx` fetches exactly this one. */
export const ELECTRON_BUILDER_VERSION = '26.17.0';

/**
 * The uninstall entry's key (`nsis.guid`), frozen: electron-builder would derive it from the app id, and the first installer in the
 * wild fixes it for every later one, which would otherwise install beside it as a second app. Never changes.
 */
export const NSIS_GUID = '68f6a70a-b6a1-4242-bf0b-5aa9f6cc839a';

/** The app's icon, one file for the exe, the installer and the uninstaller (the SPA's `app.ico`, whose sizes reach 256). */
export const ICON_FILE = ['apps', 'web', 'public', 'icons', 'app.ico'] as const;

/** The band the welcome and finish pages show, one file for the installer and the uninstaller, drawn into the output folder by this build. */
const SIDEBAR_NAME = 'installer-sidebar.bmp';

/** Whether `config` (parsed `electron-builder.json`) is one this script wrote: its `appId` is this build's. */
export const isEarlierConfig = (config: unknown): boolean =>
  typeof config === 'object' &&
  config !== null &&
  (config as { appId?: unknown }).appId === PRODUCT_APP_ID;

/** The config file the script writes into the output folder; its presence marks a folder as ours. */
export const CONFIG_FILE = 'electron-builder.json';

/** The generated NSIS include's file name in the output folder. */
const INCLUDE_FILE = 'installer.nsh';

/**
 * The include's text with the repo's own scripts (`guards.nsh`, `requirements-page.nsh`, `folders-page.nsh`, `uninstall-page.nsh`)
 * the longest Onart folder the packed files allow (`longest`, `longestOnartFolder`) and the longest folder for engines and
 * models the engine's deepest path allows (`longestHeavy`): what the build writes to {@link InstallerPlan.includeFile}.
 */
export const includeContent = (longest: number, longestHeavy: number): string =>
  installerInclude(
    [NSIS_INCLUDE, REQUIREMENTS_PAGE, FOLDERS_PAGE, UNINSTALL_PAGE],
    longest,
    longestHeavy,
  );

/** An installer smaller than this is a failed build: Electron alone is over 100 MB unpacked. */
export const MIN_INSTALLER_BYTES = 50 * 1024 * 1024;

/** Everything the installer build reads and writes, as paths. */
export interface InstallerPlan {
  readonly repoDir: string;
  /** The output folder: `stage/`, `dist/` and the config file live in it. Never on C:. */
  readonly outDir: string;
  /** The release bundle of `scripts/build-app` (its output folder). */
  readonly bundleDir: string;
  /** The folder electron-builder runs on as its project: the app stub (`package.json`, `main.mjs`). */
  readonly stageDir: string;
  /** `<out>/electron-builder.json`. */
  readonly configFile: string;
  /** `<out>/installer.nsh`: the generated NSIS include (`nsis.include`), {@link installerInclude}. */
  readonly includeFile: string;
  /** electron-builder's output: the installer and `win-unpacked/`. */
  readonly distDir: string;
  /** `ELECTRON_BUILDER_CACHE`: NSIS and winCodeSign downloads. */
  readonly builderCache: string;
  /** `electronDownload.cache` of the config (electron-builder 26 ignores `electron_config_cache`): the Electron zip. */
  readonly electronCache: string;
  /** The studio version (`apps/server/package.json`). */
  readonly version: string;
  /** The Electron the shell is pinned to (the catalog of `pnpm-workspace.yaml`). */
  readonly electronVersion: string;
  /** The installer's file name, `Onart-Setup-<version>.exe`. */
  readonly installerName: string;
  /** The folder electron-builder unpacks the app into: what the installer copies, name for name, into the install folder. */
  readonly unpackedDir: string;
  /** The folder electron-builder unpacks the app into, whose `resources/` must mirror the bundle. */
  readonly unpackedResources: string;
  /** The app icon (`app.ico`) the exe, the installer and the uninstaller wear. */
  readonly iconFile: string;
  /** `<out>/installer-sidebar.bmp`: the band of the welcome and finish pages, installer and uninstaller, drawn by `banner.ts`. */
  readonly sidebarFile: string;
  /** The catalog of the image models the wizard reads its pinned hashes from (`adapters/comfy-template/seed/catalog.json`). */
  readonly catalogFile: string;
  /** `<out>/uninstall/pinned-sha256.json`: the hashes of {@link pinnedHashesContent}, which `resources/uninstall` carries. */
  readonly pinnedFile: string;
}

/** The sha256 values the catalog's text pins, sorted and without repeats, as the JSON array the wizard reads: how it knows an image model file is the catalog's own. */
export const pinnedHashesContent = (catalogText: string): string => {
  const found = new Set<string>();
  for (const match of catalogText.matchAll(/"sha256"\s*:\s*"([0-9a-f]{64})"/g)) {
    if (match[1] !== undefined) found.add(match[1]);
  }
  return `${JSON.stringify([...found].sort(), null, 1)}\n`;
};

/**
 * The stage package's `name`: electron-builder derives the installer-store folder
 * `%LOCALAPPDATA%\<name>-updater` from it (NSIS `APP_PACKAGE_NAME`), which the installer deletes again. A code
 * identifier (`onart`), so a change of the display name leaves it.
 */
export const STAGE_PACKAGE_NAME = 'onart';

/** The installer's file name for `version` (electron-builder expands the same template). */
export const installerName = (version: string): string => `${PRODUCT_NAME}-Setup-${version}.exe`;

/**
 * The text of the file that holds an installer's SHA-256 beside it (`<installer>.sha256`): the digest, two spaces and the installer's
 * name, one line, as `sha256sum` writes it. The updater reads the first word.
 */
export const hashFileContent = (sha256: string, installer: string): string =>
  `${sha256}  ${installer}\n`;

/** What the plan is laid out from: the output and bundle folders (absolute) and the two versions. */
export interface InstallerInputs {
  readonly outDir: string;
  readonly bundleDir: string;
  /** The studio version. */
  readonly version: string;
  /** The Electron version. */
  readonly electronVersion: string;
  /**
   * The folder whose `electron-builder` and `electron` hold the tool downloads (NSIS, the Electron zip): the main tree's `.cache`
   * (`ONART_CACHE`), so a worktree reuses them instead of fetching them again; the repo's own `.cache` when absent.
   */
  readonly cacheDir?: string | undefined;
}

/** Lays out the plan for `repoDir` (absolute) and the `inputs`. */
export const installerPlan = (repoDir: string, inputs: InstallerInputs): InstallerPlan => {
  const { outDir, bundleDir, version, electronVersion } = inputs;
  const cacheDir = inputs.cacheDir ?? join(repoDir, '.cache');
  const distDir = join(outDir, 'dist');
  return {
    repoDir,
    outDir,
    bundleDir,
    stageDir: join(outDir, 'stage'),
    configFile: join(outDir, CONFIG_FILE),
    includeFile: join(outDir, INCLUDE_FILE),
    distDir,
    builderCache: join(cacheDir, 'electron-builder'),
    electronCache: join(cacheDir, 'electron'),
    version,
    electronVersion,
    installerName: installerName(version),
    unpackedDir: join(distDir, 'win-unpacked'),
    unpackedResources: join(distDir, 'win-unpacked', 'resources'),
    iconFile: join(repoDir, ...ICON_FILE),
    sidebarFile: join(outDir, SIDEBAR_NAME),
    catalogFile: join(repoDir, 'adapters', 'comfy-template', 'seed', 'catalog.json'),
    pinnedFile: join(outDir, UNINSTALL_RESOURCES, 'pinned-sha256.json'),
  };
};

/**
 * The version of `name` in the `catalog:` block of `pnpm-workspace.yaml` (an exact version, as the
 * file pins them all), or undefined. Reads lines, not YAML: the catalog is flat `name: version`.
 */
export const catalogVersion = (workspaceYaml: string, name: string): string | undefined => {
  const lines = workspaceYaml.split(/\r?\n/);
  const start = lines.findIndex((line) => /^catalog:\s*$/.test(line));
  if (start === -1) return undefined;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) return undefined; // the next top-level key: the catalog ended
    const match = /^\s+['"]?([^'":\s]+)['"]?:\s*['"]?(\d+\.\d+\.\d+)['"]?\s*(?:#.*)?$/.exec(line);
    if (match?.[1] === name) return match[2];
  }
  return undefined;
};

/** `pnpm@12.11.2` (the `packageManager` field) → `12.11.2`, or undefined. */
export const pnpmVersion = (packageManager: unknown): string | undefined =>
  typeof packageManager === 'string'
    ? /^pnpm@(\d+\.\d+\.\d+)/.exec(packageManager)?.[1]
    : undefined;

/**
 * The pinned pnpm executable: `<COREPACK_HOME>/v1/pnpm/<version>/pnpm-native.exe`. A worktree shares the main tree's
 * `.cache\corepack`, so `corepackHome` is that variable, else the repo's own `.cache/corepack`. The script starts it
 * directly: no `npx`, no shell, no corepack shim.
 */
export const pnpmExe = (corepackHome: string, version: string): string =>
  join(corepackHome, 'v1', 'pnpm', version, 'pnpm-native.exe');

/** The arguments of `pnpm` that run the pinned electron-builder against the written config. */
export const builderArgs = (plan: InstallerPlan): string[] => [
  'dlx',
  `electron-builder@${ELECTRON_BUILDER_VERSION}`,
  '--config',
  plan.configFile,
  '--projectDir',
  plan.stageDir,
  '--win',
  'nsis',
  '--x64',
  '--publish',
  'never',
];

/**
 * The `package.json` of the app stub electron-builder packs into `app.asar`: only the entry. The
 * shell itself is not in the archive (a Node 26 child and the preload read plain files), so the
 * stub has no dependencies and electron-builder collects none.
 */
export const stagePackageJson = (version: string): string =>
  `${JSON.stringify(
    {
      name: STAGE_PACKAGE_NAME,
      productName: PRODUCT_NAME,
      version,
      description: `${PRODUCT_NAME}, an image-generation studio: models run on your GPU or on a connected server`,
      private: true,
      type: 'module',
      main: 'main.mjs',
    },
    null,
    2,
  )}\n`;

/**
 * The stub's entry: Electron loads it from `app.asar` and it hands over to the shell in
 * `<resources>/shell/main.mjs`, where `bundleResources` expects `server/`, `node/` and the rest
 * beside it. A top-level `await`, so Electron holds `ready` until the shell's main module has run
 * (the shell sets its paths before `ready`).
 */
export const STAGE_MAIN = `import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

await import(pathToFileURL(join(process.resourcesPath, 'shell', 'main.mjs')).href);
`;

/**
 * The electron-builder configuration. Not signed (`signExecutable` false, which leaves the resource edit on: the exe
 * takes the icon and the version info), no rebuild of native modules (the bundle has none to rebuild), an NSIS per-user x64
 * target whose finish page starts the app (`guards.nsh` fixes the install mode to the current user, so no install-mode page
 * shows), with no stock directory page: the folder page (`folders-page.nsh`) asks the Onart folder and the folder for engines and
 * models and installs the program into `<Onart folder>\app`. The bundle's folders (`OUT_FOLDERS`: the server, `node.exe`,
 * uv and the rest) are copied as they are into `resources/`: the server and `node.exe` run outside the archive. The installer's
 * guards and pages are the NSIS include the build generates (`includeContent`), which holds the pages' words; the installer speaks
 * the trees' two languages.
 */
export const builderConfig = (plan: InstallerPlan): Record<string, unknown> => ({
  appId: PRODUCT_APP_ID,
  productName: PRODUCT_NAME,
  electronVersion: plan.electronVersion,
  asar: true,
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  directories: { output: plan.distDir },
  // electron-builder 26 hands @electron/get its own cache root (%LOCALAPPDATA%\electron\Cache) and
  // ignores `electron_config_cache`; only this key moves the Electron zip off C:.
  electronDownload: { cache: plan.electronCache },
  files: ['package.json', 'main.mjs'],
  extraResources: [
    ...OUT_FOLDERS.map((folder) => ({ from: join(plan.bundleDir, folder), to: folder })),
    // the uninstall wizard's script and the hashes it reads: plain files, run by the bundled Node
    { from: UNINSTALL_SCRIPTS, to: UNINSTALL_RESOURCES },
    { from: plan.pinnedFile, to: `${UNINSTALL_RESOURCES}/pinned-sha256.json` },
  ],
  // The server runs on the bundled Node 26, never on Electron's.
  electronFuses: { runAsNode: false },
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    signExecutable: false,
    icon: plan.iconFile,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: false,
    createDesktopShortcut: false,
    createStartMenuShortcut: true,
    runAfterFinish: true,
    guid: NSIS_GUID,
    installerIcon: plan.iconFile,
    uninstallerIcon: plan.iconFile,
    installerSidebar: plan.sidebarFile,
    uninstallerSidebar: plan.sidebarFile,
    deleteAppDataOnUninstall: false,
    include: plan.includeFile,
    // Unicode, so the requirements page reads in Ukrainian; only the two languages whose words the trees hold.
    unicode: true,
    multiLanguageInstaller: true,
    installerLanguages: INSTALLER_LANGUAGES.map(({ id }) => id),
    differentialPackage: false,
    artifactName: `${PRODUCT_NAME}-Setup-\${version}.\${ext}`,
  },
});

/** The config file's text. */
export const configContent = (plan: InstallerPlan): string =>
  `${JSON.stringify(builderConfig(plan), null, 2)}\n`;

/**
 * The environment electron-builder runs with: `base` without any spelling of the three variables
 * below (Windows names are case-blind, a copied object is not), then both caches pointing into
 * `.cache` (`ELECTRON_BUILDER_CACHE` for NSIS, `electron_config_cache` is set only as a safeguard; electron-builder 26 ignores it and the Electron
 * zip moves through `electronDownload.cache` in the config)
 * and certificate discovery off (the build is unsigned).
 */
export const builderEnv = (
  plan: InstallerPlan,
  base: Readonly<Record<string, string | undefined>>,
): Record<string, string> => {
  const own = new Set([
    'electron_builder_cache',
    'electron_config_cache',
    'csc_identity_auto_discovery',
  ]);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value !== undefined && !own.has(name.toLowerCase())) env[name] = value;
  }
  env.ELECTRON_BUILDER_CACHE = plan.builderCache;
  env.electron_config_cache = plan.electronCache;
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  return env;
};

/** Why the process environment may not run the build, or undefined: TEMP and TMP must be set and off C:. */
export const envProblem = (
  env: Readonly<Record<string, string | undefined>>,
): string | undefined => {
  for (const name of ['TEMP', 'TMP']) {
    const value = env[name];
    if (value === undefined || value === '') return `${name} is not set`;
    if (/^c:/i.test(value))
      return `${name} is ${value}, on C:: set it to a folder on another drive`;
  }
  return undefined;
};

/**
 * Why `outDir` may not be written, or undefined. The location rules are the bundle script's
 * (not C:, not the repo's sources, data or engines); a non-empty folder that is not an earlier
 * run of this script (no {@link CONFIG_FILE}) is refused too.
 */
export const installerOutProblem = (
  outDir: string,
  repoDir: string,
  state: { readonly exists: boolean; readonly empty: boolean; readonly ours: boolean },
): string | undefined =>
  outDirProblem(outDir, repoDir, { exists: false, empty: true, ours: true }) ??
  (state.exists && !state.empty && !state.ours
    ? `${outDir} is not empty and is not an installer folder this script wrote (no ${CONFIG_FILE} with appId ${PRODUCT_APP_ID})`
    : undefined);

/** A folder to watch on C: and the name its lines carry in the report. */
export interface WatchedDir {
  readonly label: string;
  readonly dir: string;
  /** Its subfolders left out of the listing: what any program's run writes there, never a cache the build fills. */
  readonly skip?: readonly string[];
}

/**
 * The caches electron-builder and its tools would write on C: if a variable were ignored:
 * `%LOCALAPPDATA%\electron-builder`, `%LOCALAPPDATA%\electron\Cache`, the npm cache
 * (`%LOCALAPPDATA%\npm-cache`, less its `_logs`, which any npm run on the PC rotates) and pnpm's old default cache
 * (`%LOCALAPPDATA%\pnpm-cache`). Read only.
 */
export const watchedDirs = (env: Readonly<Record<string, string | undefined>>): WatchedDir[] => {
  const local = env.LOCALAPPDATA;
  if (local === undefined || local === '') throw new Error('LOCALAPPDATA is not set');
  return [
    { label: 'electron-builder', dir: join(local, 'electron-builder') },
    { label: 'electron-cache', dir: join(local, 'electron', 'Cache') },
    { label: 'npm-cache', dir: join(local, 'npm-cache'), skip: ['_logs'] },
    { label: 'pnpm-cache', dir: join(local, 'pnpm-cache') },
  ];
};

/** A listing: a file's path (with a label prefix) to its size; a folder is `-1`. */
export type Listing = ReadonlyMap<string, number>;

/** What differs between two listings. */
export interface ListingDiff {
  /** In `after` only. */
  readonly added: string[];
  /** In `before` only. */
  readonly removed: string[];
  /** In both, with another size. */
  readonly changed: string[];
}

/** Compares two listings; each list is sorted. */
export const diffListings = (before: Listing, after: Listing): ListingDiff => {
  const added = [...after.keys()].filter((path) => !before.has(path));
  const removed = [...before.keys()].filter((path) => !after.has(path));
  const changed = [...before].filter(([path, size]) => after.has(path) && after.get(path) !== size);
  return {
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.map(([path]) => path).sort(),
  };
};

/** Whether the diff is empty. */
export const isUnchanged = (diff: ListingDiff): boolean =>
  diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;

/**
 * The failure text when the C: listing changed: each difference on a line (`+` added, `-` removed,
 * `~` resized; the first 40), and a hint that another process may have written there.
 */
export const changedOnCMessage = (diff: ListingDiff): string => {
  const lines = [
    ...diff.added.map((path) => `+ ${path}`),
    ...diff.removed.map((path) => `- ${path}`),
    ...diff.changed.map((path) => `~ ${path}`),
  ];
  const more = lines.length > 40 ? `\n  ... and ${String(lines.length - 40)} more` : '';
  return `the listing on C: changed during the build (another process may have written there):\n${lines
    .slice(0, 40)
    .map((line) => `  ${line}`)
    .join('\n')}${more}`;
};

/** The marker file name the bundle script writes, joined to its folder: what `--skip-bundle` looks for. */
export const bundleMarker = (bundleDir: string): string =>
  join(bundleDir, 'server', LAYOUT_MARKER_FILE);
