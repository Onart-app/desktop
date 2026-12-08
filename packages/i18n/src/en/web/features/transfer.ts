import { count } from '../../../plural.ts';
import { common } from '../../common.ts';
import { tray } from '../../shell/tray.ts';

import { memory } from '../entities/memory.ts';
import { storage } from '../entities/storage.ts';
import { workspace } from '../entities/workspace.ts';
import { pSettings } from '../pages/p-settings.ts';
import { conflictLines } from '../shared/lib/conflict-lines.ts';
import { hubWords } from '../shared/lib/hub-words.ts';
import { cParamsPanel } from '../widgets/c-params-panel.ts';
import { cSettingsDisk } from '../widgets/c-settings-disk.ts';
import { cTopBar } from '../widgets/c-top-bar.ts';

import type { transfer as ukSibling } from '../../../uk/web/features/transfer.ts';
import type { Words } from '../../../words.ts';

/** The one word of the button of the file's writing, and of the progress line of it. */
const exportWord = 'Export';
/** The one word of the button of the file's reading, and of the progress line of it. */
const importWord = 'Import';

/** The English words of `web/features/transfer`. */
export const transfer = {
  /** The name of the row of the two cells (read by a screen reader). */
  title: 'Move to another PC',
  settings: {
    title: common.settings,
    sub: 'Every setting and library, prompts included',
  },
  gallery: {
    title: workspace.look.icons.images,
    workspaces: (n: number): string =>
      `${String(n)} ${count('en', n, { one: 'workspace', other: 'workspaces' })}`,
    frames: cSettingsDisk.frames,
  },
  exportAct: exportWord,
  importAct: importWord,
  exportSettings: 'Export settings',
  importSettings: 'Import settings',
  exportGallery: 'Export gallery',
  importGallery: 'Import gallery',
  stop: common.stop,
  next: pSettings.firstRun.next,
  ask: {
    settingsHint: 'Settings, prompts, profiles, styles and trigger words',
    galleryHint: 'Frames, workspaces, collections, votes and comments',
    secrets: 'With access keys',
    secretsHint: 'The keys of the sources, the cloud models and the assistant’s server',
    folder: 'Folder for the file',
    folderDefault: workspace.look.icons.download,
    file: '.zip file',
    filePlaceholder: 'D:\\Move\\Onart-settings.zip',
    allWorkspaces: 'All workspaces',
    chosen: (n: number, of: number): string => `${String(n)} of ${String(of)}`,
    fromPc: (pc: string): string => `from PC ${pc}`,
    taken: 'here already',
    takenHint: 'It is added beside it, under a new name',
    needs: (drive: string, size: string): string => `${size} needed on ${drive}`,
    free: (size: string): string => `${size} free`,
    short: (drive: string): string => `Not enough room on ${drive}`,
    replaces: common.settings,
    replacesHint: 'replace the current ones, except this PC’s folders, network and keys',
    replacesNothing: 'already the same',
    libraryCount: (inFile: number, added: number): string =>
      added === 0
        ? `${String(inFile)}: all here already`
        : `${String(inFile)}, ${String(added)} to add`,
  },
  sections: {
    memory: 'Model memory',
    history: cTopBar.history.title,
    keys: cTopBar.keysWindow,
    remote: 'Rights of other devices',
    update: 'Updates',
    cloud: common.sectionCloudModels,
    previews: 'Previews',
    storage: workspace.look.icons['trash-2'],
    helpers: 'Helpers',
    engine: common.sectionEngine,
    prompts: pSettings.sections.prompts,
    llm: common.assistant,
    devices: 'Where model parts run',
    models: 'Model choices',
    sourceKeys: hubWords.sourceKeysTitle,
  },
  libraries: {
    presets: 'Saved prompts and styles',
    profiles: cParamsPanel.profile.menu,
    lora_trigger_words: 'Trigger words',
  },
  progress: {
    export: exportWord,
    import: importWord,
    bytes: (done: string, total: string): string => `${done} of ${total}`,
  },
  done: {
    exported: (size: string, file: string): string => `Saved ${size}: ${file}`,
    skipped: (n: number): string =>
      `${String(n)} ${count('en', n, { one: 'frame', other: 'frames' })} left out, their files are missing`,
    imported: (frames: number, spaces: number): string =>
      `Added ${String(frames)} ${count('en', frames, { one: 'frame', other: 'frames' })} to ${String(spaces)} ${count('en', spaces, { one: 'workspace', other: 'workspaces' })}`,
    settingsImported: 'Settings imported',
  },
  failed: {
    cancelled: cTopBar.downloads.stopped,
    room: tray.reportFailed.room,
    format: 'Failed: not an Onart file, or damaged',
    copy: 'Failed: the files could not be copied',
  },
  report: {
    title: tray.supportReport,
    sub: 'One file with the logs, to find a fault',
    askTitle: 'Export report',
    askHint: 'No keys or pictures; folder paths stay',
    gathering: 'Gathering the report…',
    logs: storage.places.logs,
    parts: {
      studio: 'Studio',
      shell: 'Window',
      launcher: 'Launcher',
      engine: memory.engine.title,
      assistant: common.assistant,
      installer: 'Installer',
    },
    cut: (kept: string, whole: string): string => `last ${kept} of ${whole}`,
    versions: 'Versions',
    versionsHint: 'Onart, engine, Python, driver',
    hardware: 'Hardware',
    jobs: 'Recent jobs and errors',
    jobsHint: (n: number, days: number): string =>
      `${String(n)} in ${String(days)} ${count('en', days, { one: 'day', other: 'days' })}`,
    downloaded: (size: string, file: string): string => `Downloaded ${size}: ${file}`,
    failed: {
      read: tray.reportFailed.read,
      write: tray.reportFailed.write,
    },
  },
  refused: {
    running: 'Another export or import is running',
    moving: conflictLines.moving,
    'low-disk': 'Not enough room on the disk',
    format: 'Not an Onart file, or damaged',
  },
} satisfies Words<typeof ukSibling>;
