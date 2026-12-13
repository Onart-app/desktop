import { MATERIAL_ICON_PREFIX } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { isMaterialIcon } from '../../shared/ui/index.ts';

import type {
  MaterialIcon,
  MaterialIconRef,
  OwnWorkspaceIcon,
  Workspace,
  WorkspaceColor,
  WorkspaceIcon,
} from '@onart/contracts';
import type { IconName, RegisteredIconName } from '../../shared/ui/index.ts';

/** The icon a workspace without a pick wears (`null` of the contract reads as this one). */
export const DEFAULT_WORKSPACE_ICON: WorkspaceIcon = 'shapes';

/** The colour a workspace without a pick takes (`null` of the contract reads as this one). */
export const DEFAULT_WORKSPACE_COLOR: WorkspaceColor = 'grey';

const iconWords = () => w().web.entities.workspace.look.icons;

/**
 * Every icon name of the contract, the one table: the first 16 wear the registry's own `workspace-<name>` entries (glyphs only a
 * workspace uses); every other name wears the registry entry that already holds its glyph, so the registry keeps one entry per
 * meaning, and the drawings of our own wear their registry name; the last group wears the controls' entries. The type checks every name
 * has a row; a test checks that no two names share a drawing and that the registry holds none the list lacks. A word is a noun for what the icon shows, never a verb: the picker
 * reads it as a cell, not as an action.
 */
const ICON_DRAWS: Readonly<Record<OwnWorkspaceIcon, IconName>> = {
  shapes: 'workspace-shapes',
  briefcase: 'workspace-briefcase',
  home: 'workspace-home',
  gem: 'profile-detail',
  crown: 'recommended-file',
  bookmark: 'workspace-bookmark',
  flag: 'workspace-flag',
  camera: 'workspace-camera',
  'paint-bucket': 'workspace-paint-bucket',
  brush: 'mask-brush',
  rocket: 'workspace-rocket',
  cube: 'workspace-cube',
  bolt: 'profile-turbo',
  leaf: 'workspace-leaf',
  moon: 'workspace-moon',
  sun: 'workspace-sun',
  folder: 'project',
  'folder-closed': 'folder',
  'folder-open': 'folder-open',
  'folder-plus': 'project-add',
  'folder-input': 'project-move',
  'folder-search': 'folder-pick',
  'folder-star': 'collection-pinned',
  folders: 'folders',
  'folder-eye': 'folder-eye',
  'folder-gear': 'folder-gear',
  'hard-drive': 'on-disk',
  server: 'server',
  'server-off': 'offline',
  'app-window': 'app',
  boxes: 'models',
  layers: 'workspace-layers',
  deblur: 'workspace-deblur',
  style: 'lora',
  score: 'upscale',
  'transition-fade': 'preview-decoder',
  'layout-grid': 'view-tiles',
  'grid-2x2': 'grid-large',
  'grid-3x3': 'grid-small',
  'rows-2': 'view-rows',
  frame: 'model-vae',
  'maximize-2': 'area-expand',
  'minimize-2': 'area-collapse',
  'list-ordered': 'queue',
  'list-filter': 'filter',
  image: 'image',
  images: 'gallery',
  'image-plus': 'ref-add',
  'device-star': 'generate',
  palette: 'model-diffusion',
  puzzle: 'model-other',
  'swatch-book': 'workspace-look',
  eye: 'preview',
  'eye-off': 'vision-off',
  'scan-eye': 'describe',
  star: 'favorite',
  heart: 'likes',
  'thumbs-up': 'thumb-up',
  'thumbs-down': 'thumb-down',
  award: 'recommended',
  flame: 'popular',
  sparkles: 'prompt-correct',
  'wand-sparkles': 'detail',
  'brain-circuit': 'llm',
  microchip: 'params',
  'memory-stick': 'memory-stick',
  factory: 'maker',
  contact: 'developer',
  hand: 'hand',
  user: 'author',
  'align-left': 'prompt-panel',
  type: 'model-text',
  tags: 'words',
  'scroll-text': 'license',
  'text-snippet': 'prompt-library',
  // the name stays for the rows that store it; the comment's bubble is round
  'message-square': 'comment',
  'pencil-line': 'rename',
  'square-pen': 'edit',
  'square-terminal': 'terminal',
  keyboard: 'keyboard',
  copy: 'copy',
  'copy-plus': 'duplicate',
  'clipboard-paste': 'paste',
  save: 'save',
  download: 'download',
  upload: 'upload',
  'monitor-down': 'install',
  'file-up': 'imported',
  'archive-restore': 'restore',
  'external-link': 'external-link',
  scissors: 'cutout',
  'scissors-line-dashed': 'cut',
  crop: 'crop',
  'brush-cleaning': 'whiten',
  'gallery-thumbnails': 'sheet',
  'trash-2': 'trash',
  shuffle: 'variants',
  search: 'search',
  'sliders-horizontal': 'tune',
  settings: 'settings',
  lock: 'lock',
  'lock-open': 'lock-open',
  link: 'link',
  unlink: 'link-off',
  pin: 'pin',
  'pin-off': 'pin-off',
  play: 'play',
  'order-approve': 'queue-idle',
  pause: 'pause',
  'order-play': 'queue-running',
  clock: 'recent',
  'inactive-order': 'queue-paused',
  'calendar-days': 'released',
  'calendar-sync': 'updated',
  'bookmark-plus': 'prompt-save',
  'qr-code': 'qr-code',
  info: 'info',
  'triangle-alert': 'alert',
  wifi: 'wifi',
  'wifi-off': 'wifi-off',
  ear: 'hearing',
  'ear-off': 'hearing-off',
  'hat-glasses': 'incognito',
  'refresh-cw': 'connection-check',
  'rotate-ccw': 'retry',
  'rotate-cw': 'restart',
  'undo-2': 'revert',
  'memory-stick-off': 'memory-stick-off',
  'memory-to-ram': 'memory-to-ram',
  'select-all': 'select-all',
  cpu: 'cpu',
  'delete-forever': 'delete-forever',
  gpu: 'gpu',
  'prompt-insert': 'prompt-insert',
  'prompt-replace': 'prompt-replace',
  'prompt-update': 'prompt-update',
  'params-apply': 'params-apply',
  detach: 'detach',
  'ratio-16-9': 'ratio-16-9',
  'ratio-4-3': 'ratio-4-3',
  upscale: 'workspace-upscale',
  'ratio-1-1': 'ratio-1-1',
  'ratio-3-4': 'ratio-3-4',
  transparent: 'transparent',
  'ratio-9-16': 'ratio-9-16',
  'redo-2': 'redo',
  'chevron-down': 'chevron-down',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  menu: 'menu',
  'arrow-left': 'back',
  history: 'history',
  'arrow-left-right': 'swap',
  'arrow-right-to-line': 'reuse',
  'arrow-up-down': 'memory-auto',
  bell: 'notifications',
  'arrow-up-to-line': 'order-first',
  'arrow-down-to-line': 'order-last',
  'circle-fading-arrow-up': 'app-update',
  'timer-reset': 'order-time',
  'folder-x': 'project-lost',
  'image-sparkles': 'generate-image',
  'notebook-pen': 'prompt-write',
  ellipsis: 'more',
  'move-horizontal': 'context',
  plus: 'add',
  minus: 'subtract',
  x: 'close',
  check: 'check',
  'panel-left': 'sidebar-left',
  'window-minimize': 'window-minimize',
  'window-maximize': 'window-maximize',
  'window-restore': 'window-restore',
  stop: 'stop',
  versions: 'versions',
  venn: 'ref-inspire',
  'edit-area': 'edit-area',
  eraser: 'mask-eraser',
  'paint-roller': 'prompt-style',
  deselect: 'clear',
  library: 'collection',
  signature: 'profile-sketch',
  'picture-frame': 'profile-standard',
  'circle-user': 'profile-own',
  'app-window-cog': 'engine',
  globe: 'network',
  'hand-heart': 'credits',
  footprints: 'steps',
  'badge-check': 'verified',
  'frame-sparkle': 'clean',
  'layout-boxes': 'layout-boxes',
  'box-text': 'box-text',
  'box-object': 'box-object',
  'monitor-search': 'installed-only',
  monitor: 'desktop',
  'text-compare': 'prompts-compare',
  'home-storage': 'local-models',
  'cloud-download': 'cloud-models',
  gauge: 'fit',
  'circle-arrow-up': 'engine-update',
  'message-square-off': 'no-chat',
  'circle-help': 'unread',
  'shield-question-mark': 'unverified',
  construction: 'unbuilt',
  'rating-18': 'adults',
  stack: 'stacks',
  'notepad-text': 'mode-text',
  workflow: 'architecture',
  wrench: 'fixes',
};

/** The Material icon `ref` names, as words: `rocket_launch` reads «rocket launch» (Google's names are English, and so is its accessible name). */
const materialWord = (ref: MaterialIconRef): string =>
  ref.slice(MATERIAL_ICON_PREFIX.length).replaceAll('_', ' ');

/** The icon that draws a contract icon name: a registry entry, or the Material icon itself (`material:<name>`); `null` is the default icon. */
export function workspaceIconName(icon: OwnWorkspaceIcon | null | undefined): RegisteredIconName;
export function workspaceIconName(icon: WorkspaceIcon | null | undefined): IconName;
export function workspaceIconName(icon: WorkspaceIcon | null | undefined): IconName {
  const named = icon ?? DEFAULT_WORKSPACE_ICON;
  return isMaterialIcon(named) ? named : ICON_DRAWS[named];
}

/** The words of an icon, for its accessible name. */
export function workspaceIconWord(icon: WorkspaceIcon): string {
  return isMaterialIcon(icon) ? materialWord(icon) : iconWords()[icon];
}

/**
 * The icons whose word or name holds every word of `query` (case aside; the name read with spaces for its dashes, «folder open»),
 * in the order of `icons`; a blank query keeps them all.
 */
export function searchWorkspaceIcons(
  query: string,
  icons: readonly OwnWorkspaceIcon[],
): readonly OwnWorkspaceIcon[] {
  const needles = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (needles.length === 0) {
    return icons;
  }
  return icons.filter((icon) => {
    const text = `${iconWords()[icon]} ${icon.replaceAll('-', ' ')}`.toLowerCase();
    return needles.every((needle) => text.includes(needle));
  });
}

/**
 * The Material icons found by `query`, as the names a workspace stores: the ones whose name holds every word first, then the ones that
 * only a tag or a category holds, each group in the list's order (the most popular first); a blank query keeps them all. Material's words are
 * English: a Ukrainian query finds none of them.
 */
export function searchMaterialIcons(
  query: string,
  icons: readonly MaterialIcon[],
): readonly MaterialIconRef[] {
  const needles = query.toLowerCase().split(/\s+/).filter(Boolean);
  const ref = (icon: MaterialIcon): MaterialIconRef => `${MATERIAL_ICON_PREFIX}${icon.name}`;
  if (needles.length === 0) {
    return icons.map(ref);
  }
  const holds = (text: string): boolean => needles.every((needle) => text.includes(needle));
  const named: MaterialIconRef[] = [];
  const tagged: MaterialIconRef[] = [];
  for (const icon of icons) {
    const words = icon.name.replaceAll('_', ' ');
    if (holds(words)) {
      named.push(ref(icon));
    } else if (
      holds(`${words} ${icon.tags.join(' ')} ${icon.categories.join(' ')}`.toLowerCase())
    ) {
      tagged.push(ref(icon));
    }
  }
  return [...named, ...tagged];
}

/** What draws a workspace's mark: a registry icon, black on a tile of its colour. */
export interface WorkspaceMark {
  icon: IconName;
  /** The tile's colour; grey for a workspace without a pick and for the anonymous session. */
  hue: WorkspaceColor;
}

/**
 * The mark of a workspace: its icon, black on a tile of its colour, `null` reading as the default icon on the grey tile;
 * the anonymous session keeps its hat (`incognito`) on the grey tile.
 */
export function workspaceMark(
  workspace: Pick<Workspace, 'kind' | 'icon' | 'color'> | null | undefined,
): WorkspaceMark {
  if (workspace?.kind === 'anonymous') {
    return { icon: 'incognito', hue: DEFAULT_WORKSPACE_COLOR };
  }
  return {
    icon: workspaceIconName(workspace?.icon),
    hue: workspace?.color ?? DEFAULT_WORKSPACE_COLOR,
  };
}

/** The words of the colours, for the swatches' accessible names. */
export const workspaceColorWords = (): Readonly<Record<WorkspaceColor, string>> =>
  w().web.entities.workspace.look.colors;
