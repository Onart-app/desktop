/** The user's first 16 icons: they stay first and valid, stored rows keep them. */
const FIRST_ICONS = [
  'shapes',
  'briefcase',
  'home',
  'gem',
  'crown',
  'bookmark',
  'flag',
  'camera',
  'paint-bucket',
  'brush',
  'rocket',
  'cube',
  'bolt',
  'leaf',
  'moon',
  'sun',
] as const;

/** Folders, drives and places. */
const FOLDER_ICONS = [
  'folder',
  'folder-closed',
  'folder-open',
  'folder-plus',
  'folder-input',
  'folder-search',
  'folder-star',
  'folder-eye',
  'folder-gear',
  'folders',
  'hard-drive',
  'server',
  'server-off',
  'app-window',
  'boxes',
] as const;

/** Views and layers. */
const VIEW_ICONS = [
  'layers',
  'deblur',
  'layout-grid',
  'grid-2x2',
  'grid-3x3',
  'rows-2',
  'frame',
  'maximize-2',
  'minimize-2',
  'list-ordered',
  'list-filter',
] as const;

/** Pictures, looks and votes. */
const PICTURE_ICONS = [
  'image',
  'images',
  'image-plus',
  'device-star',
  'palette',
  'puzzle',
  'swatch-book',
  'eye',
  'eye-off',
  'scan-eye',
  'star',
  'heart',
  'thumbs-up',
  'thumbs-down',
  'style',
  'score',
  'transition-fade',
] as const;

/** Sparks, makers and parts. */
const SPARK_ICONS = [
  'award',
  'flame',
  'sparkles',
  'wand-sparkles',
  'brain-circuit',
  'microchip',
  'memory-stick',
  'factory',
  'contact',
  'hand',
  'user',
] as const;

/** Text and editing. */
const TEXT_ICONS = [
  'align-left',
  'type',
  'tags',
  'scroll-text',
  'message-square',
  'pencil-line',
  'square-pen',
  'square-terminal',
  'keyboard',
  'copy',
  'copy-plus',
  'clipboard-paste',
  'text-snippet',
] as const;

/** Files and actions. */
const ACTION_ICONS = [
  'save',
  'download',
  'upload',
  'monitor-down',
  'file-up',
  'archive-restore',
  'external-link',
  'scissors',
  'scissors-line-dashed',
  'crop',
  'brush-cleaning',
  'gallery-thumbnails',
  'trash-2',
  'shuffle',
  'search',
  'sliders-horizontal',
  'settings',
] as const;

/** States, time and links. */
const STATE_ICONS = [
  'lock',
  'lock-open',
  'link',
  'unlink',
  'pin',
  'pin-off',
  'play',
  'pause',
  'clock',
  'calendar-days',
  'calendar-sync',
  'bookmark-plus',
  'order-approve',
  'order-play',
  'inactive-order',
  'qr-code',
] as const;

/** Signals, senses and turns, and the catalogs' marks: how a model runs, why it does not, 18+, a count of files, a mode, an architecture, what a helper fixes. */
const SIGNAL_ICONS = [
  'info',
  'triangle-alert',
  'wifi',
  'wifi-off',
  'ear',
  'ear-off',
  'hat-glasses',
  'refresh-cw',
  'rotate-ccw',
  'rotate-cw',
  'undo-2',
  'gauge',
  'circle-arrow-up',
  'message-square-off',
  'circle-help',
  'shield-question-mark',
  'construction',
  'rating-18',
  'stack',
  'notepad-text',
  'workflow',
  'wrench',
] as const;

/** Drawings of our own, named as the registry names them: memory, parts, prompt and frame acts, the five aspect frames. */
const DRAWN_ICONS = [
  'cpu',
  'gpu',
  'memory-stick-off',
  'memory-to-ram',
  'upscale',
  'transparent',
  'select-all',
  'delete-forever',
  'prompt-insert',
  'prompt-replace',
  'prompt-update',
  'params-apply',
  'detach',
  'ratio-16-9',
  'ratio-4-3',
  'ratio-1-1',
  'ratio-3-4',
  'ratio-9-16',
] as const;

/** The controls' own drawings, last so the lists before them keep their places: arrows, marks of a bar or a panel, the window's buttons, the settings' sections, the seal of a verified author. */
const CONTROL_ICONS = [
  'menu',
  'history',
  'bell',
  'redo-2',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'arrow-left',
  'arrow-left-right',
  'arrow-right-to-line',
  'arrow-up-down',
  'arrow-up-to-line',
  'arrow-down-to-line',
  'circle-fading-arrow-up',
  'timer-reset',
  'folder-x',
  'image-sparkles',
  'notebook-pen',
  'move-horizontal',
  'ellipsis',
  'plus',
  'minus',
  'x',
  'check',
  'panel-left',
  'window-minimize',
  'window-maximize',
  'window-restore',
  'stop',
  'versions',
  'venn',
  'edit-area',
  'eraser',
  'paint-roller',
  'deselect',
  'library',
  'signature',
  'picture-frame',
  'circle-user',
  'app-window-cog',
  'globe',
  'hand-heart',
  'footprints',
  'badge-check',
  'frame-sparkle',
] as const;

/** The area editor's tools: the layout box and its two kinds. */
const TOOL_ICONS = ['layout-boxes', 'box-text', 'box-object'] as const;

/** The settings list's and the catalogs' own drawings: the installed-only screen, the desktop, the compared texts, the home storage, the cloud. */
const SETTINGS_ICONS = [
  'monitor-search',
  'monitor',
  'text-compare',
  'home-storage',
  'cloud-download',
] as const;

/**
 * The icons a workspace may wear: names from the SPA's icon set, the one list. It holds every
 * base drawing of the set once (a library glyph or one of our own; the filled form of a toggle is the same drawing). The first 16 are the
 * user's first pick and stay first, then the other groups by what they show, the controls' own drawings last; a library glyph takes its
 * kebab name, a drawing of our own its registry name. A stored name stays valid: the list only grows. `null`
 * reads as the default icon (`shapes`). The SPA draws each name from the glyphs its registry already holds (`entities/workspace/look.ts`);
 * a test fails when the set gains a drawing this list lacks.
 */
export const WORKSPACE_ICONS = [
  ...FIRST_ICONS,
  ...FOLDER_ICONS,
  ...VIEW_ICONS,
  ...PICTURE_ICONS,
  ...SPARK_ICONS,
  ...TEXT_ICONS,
  ...ACTION_ICONS,
  ...STATE_ICONS,
  ...SIGNAL_ICONS,
  ...DRAWN_ICONS,
  ...CONTROL_ICONS,
  ...TOOL_ICONS,
  ...SETTINGS_ICONS,
] as const;
