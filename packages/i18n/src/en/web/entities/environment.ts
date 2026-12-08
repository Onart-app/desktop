import { common } from '../../common.ts';
import { noticePage } from '../../shell/notice-page.ts';
import { frame } from './frame.ts';

import type { environment as ukSibling } from '../../../uk/web/entities/environment.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/environment`. */
export const environment = {
  steps: {
    preflight: 'Checking',
    resources: (product: string): string => `${product} files`,
    checkout: noticePage.leftoverNames.engine,
    python: 'Python',
    venv: 'Python environment',
    lock: 'Package list',
    packages: 'Packages',
    modelPaths: 'Model folders',
    torch: 'GPU check',
    nodeList: 'Engine capabilities',
    record: 'Finishing',
    unknown: 'Step',
  },
  llamaSteps: {
    download: 'Downloading',
    unpack: 'Unpacking',
    switch: 'Switching',
  },
  position: (index: string, total: string): string => `${index} of ${total}`,
  installFailed: 'Installation failed',
  uvPhases: {
    resolved: 'Found',
    removed: 'Removed',
    audited: 'Checked',
  },
  busy: 'The queue is not empty',
  outdated: 'outdated',
  parts: {
    packages: 'packages',
    pack: 'GGUF nodes',
  },
  installing: 'Installing the engine',
  updating: 'Updating the engine',
  updateFailed: 'Update failed',
  retry: 'Retry',
  run: {
    stepOf: (position: string): string => `Step ${position}`,
    packages: 'Installing packages',
    setup: common.settings,
    file: (word: string, name: string, size: string): string => `${word}: ${name}, ${size}`,
  },
  engineAbout: {
    comfy: 'Generates images',
    llama: 'Runs the assistant',
  },
  waiting: 'waiting',
  localTitle: 'Local generation',
  localNote: 'The ComfyUI engine on this PC',
  localOff: 'Local generation is off',
  localToggled: (on: boolean): string => `Local generation: ${on ? 'on' : 'off'}`,
  framesDiffer: 'New frames may differ slightly',
  engineInstalled: (version: string): string => `Engine installed: ComfyUI ${version}`,
  engineUpdated: (what: string): string => `Engine updated: ${what}`,
  failure: {
    network: 'The download broke off',
    diskFull: 'The disk is full',
    blocked: 'The engine folder is not writable',
    runtimeMissing: 'Microsoft Visual C++ is missing',
    foreignFolder: 'The engine folder holds other files',
    engineLoad: 'The engine is installed but does not start',
    supply: 'Could not get the engine files',
  },
  ways: {
    freeSpace: 'Free up disk space and retry',
    otherFolder: 'Choose another folder',
    installTool: 'Install the required tool and retry',
    installRuntime: 'Install Microsoft Visual C++ Redistributable and retry',
    reinstallApp: (product: string): string => `Reinstall ${product}`,
  },
  hardware: {
    titleGood: 'This PC generates locally',
    titleSmall: 'This PC generates with small models',
    titleNone: 'This PC cannot generate locally',
    device: (name: string): string => `Graphics card: ${name}`,
    vram: (size: string): string => `${size} VRAM`,
    noDevice: 'No graphics card found',
    engineCost: 'Engine: ComfyUI, ≈ 4GB',
    onProcessor: 'on the CPU',
    unverified: (vendor: string, product: string): string =>
      `${vendor} graphics cards are not yet verified with ${product}`,
    oldDriver: 'The NVIDIA driver is out of date: update it to version 580 or newer',
    needsWindows11: 'AMD graphics cards need Windows 11',
  },
  problems: {
    toolMissing: (tool: string): string => `${tool} is missing`,
    toolOld: (tool: string, minimum: string): string => `${tool} is too old, needs ${minimum}`,
    space: (drive: string, size: string): string => `${drive} is ${size} short`,
    place: 'This location cannot be used for the engine',
    folder: (path: string, why: string): string => `Engine folder ${path}: ${why}`,
    folderAt: (path: string, why: string, at: string): string =>
      `Engine folder ${path}: ${why} ${at}`,
    long: (path: string, max: number): string =>
      `The path to the engine folder ${path} is too long for Windows: at most ${String(max)} characters. Choose a shorter one.`,
    resources: (product: string): string => `${product} files are missing`,
    failed: frame.job.failed,
  },
  installingBare: 'Installing',
  installingAt: (position: string): string => `Installing ${position}`,
} satisfies Words<typeof ukSibling>;
