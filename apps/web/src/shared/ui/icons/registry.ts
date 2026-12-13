import { MATERIAL_ICON_PREFIX } from '@onart/contracts';

import { OWN_ICONS, ratioDrawing } from './own-icons.ts';
import { FILL_FORMS, PRESSED_SWAPS } from './pressed-icons.ts';

import type { GlyphName } from './glyphs.ts';
import type { OwnDrawing, OwnNode } from './own-icons.ts';

/** An icon drawn by a Material Symbol of `glyphs.ts`; `filled` is its FILL 1 form, the pressed one; `scale` is its optical size against the grid (1 when absent), about the icon's centre. */
export interface GlyphIcon {
  kind: 'glyph';
  name: GlyphName;
  filled?: true;
  scale?: number;
}

/** An icon of our own: SVG elements on the 20-unit grid (see `own-icons.ts`). */
export interface DrawnIcon {
  kind: 'own';
  nodes: readonly OwnNode[];
  /** The same drawing filled, the form a toggle shows while on. */
  fill?: readonly OwnNode[];
}

/** One registry entry. */
export type IconEntry = GlyphIcon | DrawnIcon;

const glyph = (name: GlyphName, scale?: number): GlyphIcon =>
  scale === undefined ? { kind: 'glyph', name } : { kind: 'glyph', name, scale };
const own = ({ nodes, fill }: OwnDrawing): DrawnIcon =>
  fill ? { kind: 'own', nodes, fill } : { kind: 'own', nodes };

/** The `workspace-<name>` entries of the glyphs only a workspace's look uses, one Material Symbol each. */
const workspaceGlyphs = <K extends string>(
  names: Record<K, GlyphName>,
): { [P in K as `workspace-${P}`]: GlyphIcon } =>
  Object.fromEntries(
    Object.entries<GlyphName>(names).map(([name, symbol]) => [`workspace-${name}`, glyph(symbol)]),
  ) as { [P in K as `workspace-${P}`]: GlyphIcon };

/** The pressed form of an entry: the same glyph at FILL 1, or the drawing's filled nodes. */
function filledEntry(name: string, entry: IconEntry): IconEntry {
  if (entry.kind === 'glyph') return { ...entry, filled: true };
  if (entry.fill === undefined) throw new Error(`The icon ${name} has no filled drawing`);
  return { kind: 'own', nodes: entry.fill };
}

/**
 * The icon registry: every icon of the studio by semantic name, one icon per
 * meaning and one meaning per icon. A glyph Material Symbols
 * has is named here (`glyph('menu')`, then `scripts/build-icons.ts` fetches its outline); the others are drawn in
 * `own-icons.ts`. A new meaning is a new entry here, with a line saying what it means.
 */
const BASE = {
  // navigation and chrome
  menu: glyph('menu'),
  'chevron-down': glyph('keyboard_arrow_down'),
  // «Назад» out of a view that covers the work area: the one back arrow, never a ✕ beside the window's own
  back: glyph('arrow_back'),
  'chevron-left': glyph('chevron_left'),
  'chevron-right': glyph('chevron_right'),
  // a row's own actions («⋯»: a saved prompt's menu), shown on hover or focus; not `menu`, the bar's burger
  more: glyph('more_horiz'),
  // the left panel's own toggle, in the head of «Колекції» (the right panel never collapses and has no icon);
  // a window with its left panel docked
  'sidebar-left': glyph('dock_to_left'),
  // the frameless window's buttons: «Згорнути», «Розгорнути» / «Відновити»; «Закрити вікно» is the registry's `close`, the one ×
  'window-minimize': own(OWN_ICONS['window-minimize']),
  'window-maximize': own(OWN_ICONS['window-maximize']),
  'window-restore': own(OWN_ICONS['window-restore']),
  // the shortcuts sheet (the top bar's button; the keys are listed in `shared/lib/shortcuts.ts`)
  keyboard: glyph('keyboard'),
  // the settings page: the gear of the top bar, the LLM section's own icon, and «the studio does not answer»
  settings: glyph('settings'),
  llm: glyph('neurology'),
  // the «Моделі» section's own icon: the model files (not the engine, not one model)
  models: glyph('lens_blur'),
  // «З памʼяті»: a model leaves the memory (the one meaning of the down arrow; fetching files to the disk is `install`)
  download: glyph('download'),
  // installing: a catalog's «Встановити» (a page's, a card's grey size button) and the top bar's downloads, the files coming to this PC (a screen with an arrow down; not `download`, out of memory)
  install: glyph('install_desktop'),
  // «Лише встановлені» of a catalog head: the files are on this PC's disk (a drive; not `download`, the action of fetching)
  'on-disk': glyph('hard_drive'),
  // «Лише встановлені» of a catalog head: a screen searched (the files installed on this PC; the workspace look keeps `on-disk`'s drive)
  'installed-only': glyph('screen_search_desktop'),
  // the settings nav: «Застосунок» (a desktop window; `app` keeps its glyph for the workspace looks), «Промти» (two texts compared), «Локальні моделі» (the models kept on this PC), «Хмарні моделі» (the models of servers)
  desktop: glyph('desktop_windows'),
  'prompts-compare': glyph('text_compare'),
  'local-models': glyph('home_storage'),
  'cloud-models': glyph('cloud_download'),
  // a hub catalog row's «Параметри» (the sliders of one installed model; not `settings`, the gear of the window)
  tune: glyph('tune'),
  // the «Асистент» section's «Інший сервер» row: a server of someone else's (`offline` is the studio that does not answer)
  server: glyph('dns'),
  // the engine block of the memory popover (the engine that draws on this PC): not `server`, which the «Локальний рушій» settings row wears, nor `cpu`, the RAM place
  engine: glyph('manufacturing'),
  // «Спробувати знову» on a hub model whose server did not start: the clockwise arrow; `retry` (a failed job) is the counter-clockwise one
  restart: glyph('restart_alt'),
  offline: glyph('cloud_off'),
  // «Немає мережі»: the studio is up but the internet is not (Hugging Face is out of reach); `offline` is the studio that does not answer
  'wifi-off': glyph('wifi_off'),
  // the Wi-Fi symbol: only the workspace look «Wi-Fi» draws it (`network` is the globe of the «Мережа» section)
  wifi: glyph('wifi'),
  // the «LoRA» section's own icon and a LoRA's thumbnail placeholder (not `models`, the model files)
  lora: glyph('style'),
  // «Знайти LoRA» and the section's search cell
  search: glyph('search'),
  // «Відкрити сторінку»: a link that leaves the studio (not `folder-open`, which opens a folder in Explorer)
  'external-link': glyph('open_in_new'),
  // generic actions: add, close / clear / remove (the one ×), confirm
  add: glyph('add'),
  // the stepper's −; its + is `add`
  subtract: glyph('remove'),
  close: glyph('close'),
  // «Прибрати виділення» in the area bar: the whole painted selection taken off (not `close`, which leaves or removes: a press meant to leave must not wipe the area)
  clear: glyph('remove_selection'),
  check: glyph('check'),
  // the user's vote on a frame: the thumbs, filled only while the frame carries that vote
  'thumb-up': glyph('thumb_up'),
  'thumb-down': glyph('thumb_down'),
  // «Обране»: the user's own star on a frame, apart from the vote; filled only while the frame is in it; also the call to star the project's repository («Подяки»)
  // its five points span 14.2 × 13.5 on the 20 grid against the thumbs' and the bubble's 15 to 16, so it is drawn at 1.15 to read as large as they do
  favorite: glyph('star', 1.15),
  // «Прозорий фон»: the checkerboard (alpha), two diagonal cells filled; on, the frame is solid with the other two cells cut out
  transparent: own(OWN_ICONS.transparent),
  // the queue: pause (pressed: play, the queue is paused), and the queue itself (its empty state)
  pause: glyph('pause'),
  play: glyph('play_arrow'),
  // «Зупинити»: the engine panel's stop; the pair of `play` (a control's chrome, not a name of the workspace icons)
  stop: glyph('stop'),
  queue: glyph('format_list_numbered'),
  // the queue's own icon by its state (the top bar's pill): nothing runs or waits, it works, it is paused
  'queue-idle': glyph('order_approve'),
  'queue-running': glyph('order_play'),
  'queue-paused': glyph('inactive_order'),
  // a run's steps (the tile's hint card): the footprints, not the numbered list that is the queue
  steps: glyph('footprint'),
  // the action history: the top bar's list of the user's acts; its rows roll back with `revert` and bring back with `redo`
  history: glyph('history'),
  redo: glyph('redo'),
  // the notifications list of the top bar: every toast that appeared, kept until removed by hand (filled while its popover is open)
  notifications: glyph('notifications'),
  // places and views
  project: glyph('folder'),
  // «Нова колекція»: the project's folder with a «+»; one meaning, the new project, wherever it is drawn
  'project-add': glyph('create_new_folder'),
  // a collection: a named selection of frames kept for reuse; the foot's rows under «Обране» and «До добірки…»
  collection: glyph('collections_bookmark'),
  'folder-open': glyph('folder_open'),
  // a trigger folder of a LoRA in the saved-prompts row, not the settings section (`folders`) and not a project (`project`: the same glyph, so this one is the closed folder with its line)
  folder: glyph('topic'),
  // the anonymous session: the browsers' private-mode mark, a hat over glasses
  incognito: glyph('domino_mask'),
  // «Колір і значок…» of the workspace menu: the swatch book; the row opens the popover that picks a workspace's colour and icon
  'workspace-look': glyph('colorize'),
  // a quality profile's mark in the profile menu (and what the workspace looks `gem` and `bolt` draw: `profile-detail`, `profile-turbo`); the chosen row draws the filled form (`pressedIcon`). A model profile without a mark of its own wears `profile-standard`
  'profile-sketch': glyph('draw'),
  // «Стандарт»: a picture frame with a mat (the mark of a model profile that has none of its own)
  'profile-standard': glyph('filter_frames'),
  // «Деталь»: the gem
  'profile-detail': glyph('diamond'),
  // «Турбо»: the bolt
  'profile-turbo': glyph('bolt'),
  // every profile of the user's own
  'profile-own': glyph('account_circle'),
  // the first 16 icons a workspace may wear (`WORKSPACE_ICONS` of the contract), one entry per name as `workspace-<name>`: glyphs only a workspace
  // uses (the glyph of `folder`, `favorite`, `likes`, `model-diffusion`, `prompt-correct` or `prompt-style` (the brush) is not repeated here: every other name of the list is
  // drawn by the entry that already holds its glyph, `entities/workspace/look.ts`). `workspace-shapes` is the default; a test fails when one wears a glyph another entry already has
  ...workspaceGlyphs({
    shapes: 'shapes',
    briefcase: 'work',
    home: 'home',
    bookmark: 'bookmark',
    flag: 'flag',
    camera: 'photo_camera',
    'paint-bucket': 'format_color_fill',
    rocket: 'rocket_launch',
    cube: 'view_in_ar',
    leaf: 'eco',
    moon: 'dark_mode',
    sun: 'light_mode',
    layers: 'circles_ext',
    // the drawings the looks «Розмиття» and «Вікно 2K» kept when `lora` and `upscale` took their own glyphs
    deblur: 'deblur',
    upscale: 'pageview',
  }),
  // the studio's pick among a model's files (a quant, a variant): the crown before its name; the workspace look «Корона» draws it too
  'recommended-file': glyph('crown'),
  // «Перемістити…»: frames go into another project's folder
  'project-move': glyph('drive_file_move'),
  // «На початок» and «У кінець»: a frame or a project placed first or last in the user's own order
  'order-first': glyph('vertical_align_top'),
  'order-last': glyph('vertical_align_bottom'),
  // a clock with a turn: a drawing of the workspace looks' set
  'order-time': glyph('update'),
  // a project row whose folder is gone: the folder with an ✕ stands in the row's icon slot
  'project-lost': glyph('folder_off'),
  // a pinned collection in the panel's rows and the chooser's menu: the folder with a star (the open collection wears `folder-open`, the open folder, and wins over a pin)
  'collection-pinned': glyph('folder_special'),
  // the «Теки» section's own icon (several folders the studio keeps), and «choose a folder» in the app's dialog (not «show in Explorer»)
  folders: glyph('folder_copy'),
  'folder-pick': glyph('find_in_page'),
  // a path row's two buttons (every path picker): «open» shows the folder in Explorer (a folder with an eye), «change» picks another (a folder with a gear)
  'folder-eye': glyph('folder_eye'),
  'folder-gear': glyph('folder_managed'),
  // the top bar's «open on the phone»: the address and its QR code to scan (not the Wi-Fi of the «Мережа» section)
  'qr-code': glyph('qr_code_2'),
  // the «Мережа» section: the studio on the home Wi-Fi (not «offline»: that is a studio that does not answer)
  network: glyph('language'),
  // the «Застосунок» section: the program itself (its data folder, its start with Windows), not the studio it runs
  app: glyph('web_asset'),
  // the «Подяки» section: the projects Onart stands on and the licences of what it ships (not `likes`, the catalogs' heart sort)
  credits: glyph('volunteer_activism'),
  gallery: glyph('photo_library'),
  // the gallery's view switch shows the view it switches to: rows grouped by request, or plain tiles
  'view-rows': glyph('view_agenda'),
  'view-tiles': glyph('grid_view'),
  // the preview's two views of one stage: it fills the whole app area («На всю область») and back («Звичайний вигляд»); a view switch, never a pressed pair
  'area-expand': glyph('open_in_full'),
  'area-collapse': glyph('close_fullscreen'),
  'grid-small': glyph('apps'),
  'grid-large': glyph('window'),
  terminal: glyph('terminal'),
  // the user's own: the author filter's «Мої» (the counterpart of `terminal`, the agent's) and a model's «покладено вручну» in its installed row; also the area mode's hand tool
  hand: glyph('back_hand'),
  preview: glyph('visibility'),
  // the comparison's «Поміняти місцями»: the two frames A and B exchange sides (not `context`, a model's context length)
  swap: glyph('swap_horiz'),
  // the facts about a frame: its prompt and parameters (the phone preview's info sheet)
  info: glyph('info'),
  // a picture being carried: the drag badge that follows the pointer while frames are dragged (not `ref-add`, the picture with «+»; not `gallery`, the section of many)
  image: glyph('image'),
  // the prompt and its library
  // a picture with «+»: a frame into the references, and «Додати зображення» (the gallery's add door)
  'ref-add': glyph('add_photo_alternate'),
  // the generate act wherever it is said: the primary button «Згенерувати» and the history's generate rows
  generate: glyph('device_swoosh_star'),
  // the entry the workspace look «Зображення із зіркою» keeps (a picture and a star); the generate act wears `generate`
  'generate-image': glyph('photo_filter'),
  // the references' mode off: they inspire a new picture, two overlapping circles like the row of reference circles under it; on, the toggle shows `edit`
  'ref-inspire': glyph('join'),
  // «У памʼять»: a model goes into the memory (the one meaning of the up arrow)
  upload: glyph('upload'),
  // the tile's «Завантажено» mark: a file with an arrow up (the gallery's add door draws `ref-add`, the picture with «+»; not `upload`, into memory)
  imported: glyph('upload_file'),
  // «Зберегти промт» as a new item (the saved-text menus' save rows, a chip's example): the bookmark with «+»; the libraries themselves wear `prompt-library`
  'prompt-save': glyph('bookmark_add'),
  // the saved texts: «Збережені промти» and «Набори негативу», one library glyph for both kinds
  'prompt-library': glyph('text_snippet'),
  'prompt-insert': glyph('post_add'),
  // «Застосувати параметри»: a frame's generation parameters go into the panel (the clipboard with an arrow into it; not `tune`, the sliders of a model's settings page, and not `paste`)
  'params-apply': glyph('content_paste_go'),
  'prompt-replace': glyph('sync_alt'),
  // the field's text written INTO a saved prompt (its menu's «Зберегти промт»): an arrow down into the bookmark, not `prompt-save` (the save row's «+»: a new item)
  'prompt-update': own(OWN_ICONS['prompt-update']),
  'prompt-panel': glyph('format_align_left'),
  'prompt-correct': glyph('auto_awesome'),
  // the square beside «Згенерувати»: the assistant writes the prompts from the «Задум» (not `prompt-correct`, which the prompt's own correction keeps)
  'prompt-write': glyph('edit_note'),
  // a style: the paragraph a series repeats in every prompt, chosen beside the bookmark; the workspace icon `brush` wears this entry
  'prompt-style': glyph('format_paint'),
  // «Промт із зображення»: the vision model reads a frame's picture back into its prompt (not «view» = `preview`, not text recognition)
  describe: glyph('image_search'),
  // frame actions
  'select-all': glyph('select_all'),
  edit: glyph('edit_square'),
  // «Правити ділянку»: the `edit` glyph with a dashed frame; the edit toggle shows it while the base carries a mask
  'edit-area': own(OWN_ICONS['edit-area']),
  // the area mode's tools: paint the area (a flat brush; not `prompt-style`, the style's Brush) and take it off again; its third tool, the hand that moves the picture, wears `hand`
  'mask-brush': glyph('brush'),
  'mask-eraser': glyph('ink_eraser'),
  // the area editor's «Рамки» tool (a frame with a handle on each corner) and the two kinds of a box: the exact text to write, the object to draw
  'layout-boxes': own(OWN_ICONS['layout-boxes']),
  'box-text': own(OWN_ICONS['box-text']),
  'box-object': own(OWN_ICONS['box-object']),
  rename: glyph('edit'),
  variants: glyph('shuffle'),
  detail: glyph('wand_stars'),
  upscale: glyph('score'),
  // the badge of a card with more than one version: the stack of two squares before the count
  versions: own(OWN_ICONS.versions),
  cutout: glyph('background_replace'),
  // «Обрізати…»: the crop marks (a cut of the picture's rectangle, not `cutout`, the background removed)
  crop: glyph('crop'),
  // «Вибілити фон»: a brush sweeping the ground clean (a pixel step on the CPU; not `cutout`, the background removed, not `cut`)
  whiten: glyph('cleaning_services'),
  // «Очистити кадр»: a frame with a sparkle in it, the picture made clean (a restorer; not `whiten`, a pixel step on the ground)
  clean: own(OWN_ICONS.clean),
  save: glyph('save'),
  // «Контактний аркуш»: one big picture over a strip of small ones, the sheet of many frames made into a saved file (not `view-tiles`, the gallery's view switch; not `gallery`, a section)
  sheet: glyph('gallery_thumbnail'),
  // the user's comment on a frame, the round bubble: the «Коментар…» row (not a note of the agent: that is `terminal`)
  comment: glyph('chat_bubble'),
  // a frame carries the user's comment: the comment button's on state and the marks chip's bubble while the actions are «⋯», the bubble filled like a pressed vote
  // puts text or a picture on the clipboard: the prompt, the seed, the frame's picture
  copy: glyph('content_copy'),
  // a text field's own menu: cut the selection (not `cutout`, the background removal) and paste
  cut: glyph('content_cut'),
  paste: glyph('content_paste'),
  // «Дублювати профіль»: a saved thing gets a copy of itself (not `copy`, which puts text on the clipboard)
  duplicate: glyph('library_add'),
  // «Відокремити»: a version lets go of its card and stands as an image of its own (two squares apart; not `versions`, the stack)
  detach: own(OWN_ICONS.detach),
  trash: glyph('delete'),
  // the project menu's «Закріпити» / «Відкріпити»: two actions, two glyphs (not a pressed pair: the menu shows what the row does)
  pin: glyph('keep'),
  'pin-off': glyph('keep_off'),
  // «Видалити назавжди»: the can with a cross, so «У кошик» and the deletion for good never share a glyph
  'delete-forever': glyph('delete_forever'),
  // «Відновити»: a trashed frame goes back to its project (not «Повернути» of the prompt helper: that is `revert`)
  restore: glyph('unarchive'),
  retry: glyph('replay'),
  // «Повернути»: put the text back as it was before a helper run (not «repeat»)
  revert: glyph('undo'),
  // «check the connection» of the LLM server's address: not «repeat» (retry) nor «revert»
  'connection-check': glyph('sync'),
  reuse: glyph('keyboard_tab'),
  // the seed
  lock: glyph('lock'),
  'lock-open': glyph('lock_open'),
  // «Зафіксувати пропорції» beside the width and height sliders: the chain, broken at rest (free sides), whole while
  // pressed (the sides keep their ratio). Not the seed's lock: that fixes a number, this one fixes a proportion
  'link-off': glyph('link_off'),
  link: glyph('link'),
  // the models in the memory: `memory-stick` is the RAM (a stick), never an act; a row's load is `download` and its unload `upload`, `memory-stick-off`
  // (the same stick, struck through) stays for the workspace looks
  'memory-stick': glyph('memory'),
  'memory-stick-off': own(OWN_ICONS['memory-stick-off']),
  // «into RAM» wherever it stands (the no-room slot, the row menu), never «unload» and never a download arrow: an arrow into a smaller stick
  'memory-to-ram': own(OWN_ICONS['memory-to-ram']),
  // the danger alert of the memory window's engine-exit row, and its stale-data mark (a stroked triangle with an exclamation)
  alert: glyph('warning'),
  // the memory dropdown's top row and its model rows: the PC's processor (it took the chip of the dead `engine` icon, whose «Оточення»
  // section is gone) and graphics card (they also stand for RAM and VRAM: the top bar's pill, a model row held there), and one icon per role of a model in memory: the diffusion model draws, its text encoder reads the prompt,
  // the helper LLM is `llm`
  cpu: glyph('developer_board'),
  // its outline is taller and wider than `memory`'s chip (16 × 18 against 14.5 on the 20 grid), so it is drawn at 0.82 to read as large as the chip beside it
  gpu: glyph('video_template', 0.82),
  // «Авто» in the memory control's menu: the studio places the part by itself, moving it between VRAM and RAM
  'memory-auto': glyph('swap_vert'),
  'model-diffusion': glyph('palette'),
  'model-text': glyph('text_fields'),
  // a part whose role has no icon of its own (a ControlNet, a CLIP vision …): the studio adds roles as the engine brings loaders
  'model-other': glyph('extension'),
  // the VAE: the layers of the image it decodes
  'model-vae': glyph('flip'),
  // the preview decoders (the helper kind «Декодери превʼю»): not `model-vae`, the VAE of a model's parts
  'preview-decoder': glyph('transition_fade'),
  // a catalog's sorts and facts: each sort has its own icon in every catalog (`SORT_ICONS` in `shared/ui`: `recommended`, `popular`,
  // `likes`, `recent`, `updated`), none shared with an action (`download` is the card's button) or with `prompt-correct`; the cycle button shows the current one;
  // each fact of a card carries its own icon. «Бачить» is `preview`, the one eye that looks at pictures
  filter: glyph('filter_list'),
  recommended: glyph('workspace_premium'),
  // a verified author on a model's page, beside the name (the seal with a check that messengers use for a verified account)
  verified: glyph('verified'),
  popular: glyph('local_fire_department'),
  likes: glyph('favorite'),
  recent: glyph('schedule'),
  updated: glyph('event_repeat'),
  // the release date, a fact of a card and of a model's page; `updated` (the sort of the last change) is the sync mark
  released: glyph('event'),
  params: glyph('hub'),
  context: glyph('arrow_range'),
  'vision-off': glyph('visibility_off'),
  hearing: glyph('hearing'),
  'hearing-off': glyph('hearing_disabled'),
  author: glyph('person'),
  // a verified author on a card or a page: the author's own icon, solid in a circle (not `profile-own`, the user's own profile: its outline is the same glyph, this one is only ever solid)
  'author-verified': { kind: 'glyph', name: 'account_circle', filled: true },
  // the developer tag of a card and a page («Розробник: …»): a contact card; `maker` (the factory) stays for the workspace look «Завод»
  developer: glyph('contacts'),
  maker: glyph('factory'),
  // the architecture a model's file or repo names (a header's `modelspec`, a GGUF's), a fact of a model of his own
  architecture: glyph('account_tree'),
  // what a helper model fixes in a picture (noise, blur, compression): the wrench, a tag of its card
  fixes: glyph('build'),
  // the app's own update (the top bar's «Оновити»); `engine-update` is the engine's mark
  'app-update': glyph('arrow_circle_up'),
  // how a model runs on this PC, a coloured mark by its name (green ok, orange with a cost, red fails): `fit` (speed: «Швидко», «Повільно», «Не потягне»), `engine-update`
  // (the engine must be updated first), `no-chat` (loads but no assistant), `unread` (a file of his own whose header was not read), `unverified` (a file of his own that has made no frame here yet), `unbuilt` (a template not built into a model yet), `adults` (18+)
  fit: glyph('speed'),
  'engine-update': glyph('upgrade'),
  'no-chat': glyph('comments_disabled'),
  unread: glyph('help'),
  unverified: glyph('gpp_maybe'),
  unbuilt: glyph('construction'),
  adults: glyph('18_up_rating'),
  // a count of files inside a model (the quants of an assistant's repo, the files of a LoRA's): the stack, before its number
  stacks: glyph('stacks'),
  // the «текст у кадр» mode of an image model (the other modes wear the glyph of their parameters-panel door: `edit`, `ref-inspire`, `image`, `edit-area`)
  'mode-text': glyph('notes'),
  license: glyph('description'),
  words: glyph('label'),
  // aspect ratios, in the order of the segmented tiles
  'ratio-16-9': own(OWN_ICONS['ratio-16-9']),
  'ratio-4-3': own(OWN_ICONS['ratio-4-3']),
  'ratio-1-1': own(OWN_ICONS['ratio-1-1']),
  'ratio-3-4': own(OWN_ICONS['ratio-3-4']),
  'ratio-9-16': own(OWN_ICONS['ratio-9-16']),
} as const satisfies Record<string, IconEntry>;

/** The registry's own entries: every icon by semantic name, before the pressed forms are added. */
export type BaseName = keyof typeof BASE;

type FilledName = `${(typeof FILL_FORMS)[number]}-filled`;

/** A semantic icon name the registry holds. */
export type RegisteredIconName = BaseName | FilledName;

/**
 * A Material Symbols icon the registry does not hold, drawn from the glyph the studio serves (`material:flight`; `material:flight-filled` is
 * its pressed form): the whole set a workspace may wear.
 */
export type MaterialIconName = `material:${string}`;

/** A semantic icon name of the registry, or a Material Symbols icon by its name. */
export type IconName = RegisteredIconName | MaterialIconName;

const ICONS: Record<RegisteredIconName, IconEntry> = {
  ...BASE,
  ...(Object.fromEntries(
    FILL_FORMS.map((name) => [`${name}-filled`, filledEntry(name, BASE[name])]),
  ) as Record<FilledName, IconEntry>),
};

const FILL_SET: ReadonlySet<string> = new Set(FILL_FORMS);

/** Every registered icon name, in registry order (the showcase draws them all). */
export const ICON_NAMES = Object.keys(ICONS) as RegisteredIconName[];

/**
 * The name of a proportion icon for any ratio: the five presets are registered, every other ratio a
 * model offers (`ratio-21-9`) is drawn from its numbers by `iconEntry`; `-filled` is its solid form.
 */
export type RatioIconName = `ratio-${number}-${number}` | `ratio-${number}-${number}-filled`;

/** The largest side a drawn ratio keeps: a side over it is scaled down to it (the nearest drawn ratio stands). */
const RATIO_SIDE_LIMIT = 999;

/**
 * The proportion icon of a `W:H` ratio text (`21:9` → `ratio-21-9`); undefined for anything else. A ratio keeps at most
 * {@link RATIO_SIDE_LIMIT} (999) on a side: a larger one (`1021:1000`, a large prime that did not reduce) is scaled so its
 * longer side is 999 (`999:978`), the nearest drawn ratio, and a shorter side never drops below 1.
 */
export function ratioIconName(ratio: string): RatioIconName | undefined {
  const match = /^(\d{1,9}):(\d{1,9})$/.exec(ratio);
  const [w, h] = [Number(match?.[1]), Number(match?.[2])];
  if (match === null || !(w > 0) || !(h > 0)) return undefined;
  const scale = Math.min(1, RATIO_SIDE_LIMIT / Math.max(w, h));
  const [sw, sh] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  return `ratio-${String(sw)}-${String(sh)}` as RatioIconName;
}

/** The registry entry of `name`; a proportion icon that is not registered is drawn from its ratio. */
export function iconEntry(name: RegisteredIconName | RatioIconName): IconEntry {
  if (Object.hasOwn(ICONS, name)) {
    return ICONS[name as RegisteredIconName];
  }
  const solid = name.endsWith('-filled');
  const [w, h] = name
    .slice('ratio-'.length, solid ? -'-filled'.length : undefined)
    .split('-')
    .map(Number);
  const drawing = own(ratioDrawing(w ?? 1, h ?? 1));
  return solid ? filledEntry(name, drawing) : drawing;
}

/** Whether `name` is a Material Symbols icon by its name (`material:flight`) and not one of the registry's. */
export const isMaterialIcon = (name: string): name is MaterialIconName =>
  name.startsWith(MATERIAL_ICON_PREFIX);

/**
 * What a toggle of `name` shows while on, and a chosen item of a segmented control or an icon menu: the same drawing filled
 * (`thumb-up` → `thumb-up-filled`, `ratio-21-9` → `ratio-21-9-filled`); the swaps of `PRESSED_SWAPS` (`lock-open` → `lock-filled`); an
 * icon with no filled form stays.
 */
export function pressedIcon(name: RegisteredIconName): RegisteredIconName;
export function pressedIcon(name: MaterialIconName): MaterialIconName;
export function pressedIcon(name: IconName): IconName;
export function pressedIcon(name: RatioIconName): RatioIconName;
export function pressedIcon(name: IconName | RatioIconName): IconName | RatioIconName;
export function pressedIcon(name: IconName | RatioIconName): IconName | RatioIconName {
  // every Material icon has a filled form: a name that is not filled yet becomes it
  if (isMaterialIcon(name)) return name.endsWith('-filled') ? name : `${name}-filled`;
  const swap = PRESSED_SWAPS[name as RegisteredIconName];
  if (swap !== undefined) return swap;
  if (name.startsWith('ratio-') && !name.endsWith('-filled'))
    return `${name}-filled` as RatioIconName;
  return FILL_SET.has(name) ? (`${name}-filled` as IconName) : name;
}
