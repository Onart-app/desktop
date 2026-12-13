import {
  authorLabel as agentLabel,
  frameFileName,
  isMaskedFrame,
  loraLabel,
  numberLabel,
  PARAM_LABEL,
  sizeLabel,
  stepsLabel,
  trashSource,
  VERSION_WORDS,
} from '../../entities/frame/index.ts';

import { AssetIdSchema, FrameIdSchema } from '@onart/contracts';

import { formatDecimal, formatKb, formatMb, knobWord } from '../../shared/lib/index.ts';

import { f, w } from '../../shared/i18n/index.ts';

import type { InfoNames } from '../../entities/frame/index.ts';

import type { AssetId, Frame, FrameId, GeneratedFrame, ImportedFrame } from '@onart/contracts';

/** How a row lays its values out: stacked lines, or one line split by thin vertical hairlines. */
export type InfoLayout = 'stack' | 'inline';

/**
 * One row of the info panel: a label, what it shows and what its copy icon puts on the clipboard.
 * `copy` is null for an empty value («немає»): there is nothing to copy.
 */
export interface InfoRow {
  key: string;
  label: string;
  values: string[];
  layout: InfoLayout;
  copy: string | null;
}

/** A file name cut for a middle ellipsis: `head` truncates, `tail` (the last token and the extension) stays whole. */
export interface FileNameParts {
  head: string;
  tail: string;
}

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** What an empty value reads as. */
const noneWord = (): string => t().none;

/** «Агент» for an agent's frame (its slug is only in tooltips); empty for the studio's own user, who is never named. */
export function authorLabel(author: Frame['author']): string {
  return agentLabel(author).name;
}

/** The turn's words: the author when there is one to name, then the time. */
function turnWords(author: Frame['author'], at: string): string[] {
  const who = authorLabel(author);
  return who === '' ? [timeLabel(at)] : [who, timeLabel(at)];
}

/** A timestamp as «17 жовт., 14:20» in the viewer's time zone; the input itself when it is not a date. */
export function timeLabel(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? at : f().dayClock(date.getTime());
}

/** A timestamp as «18.10, 14:21» in the viewer's time zone, for a row that is short of room; the input when it is not a date. */
export function shortTimeLabel(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? at : f().shortDayClock(date.getTime());
}

/** Bytes in a kibibyte and in a mebibyte (the info panel's units are binary, labelled KB and MB). */
const KIB = 1024;
const MIB = KIB ** 2;

/**
 * A file's size for the info panel: «NKB» below a megabyte (a whole number, at least «1KB» for a file that has any
 * bytes: 982 B reads «1KB», 31 744 B «31KB») and `formatMb` («2,4MB», «12MB») from there on.
 */
export function byteSizeLabel(bytes: number): string {
  const kb = Math.round(bytes / KIB);
  return bytes < MIB && kb < KIB ? formatKb(bytes) : formatMb(bytes);
}

/**
 * A file name cut for a middle ellipsis: the tail is the last word with the extension, a word being what follows the
 * last `_`, space or `-` (`_2048.png`, ` вулиці.png`), or only the extension when the name has no such separator;
 * `head` is the rest. A name with no extension, or one that is all tail, stays whole in `head` and ends with an
 * ordinary ellipsis.
 */
export function splitFileName(name: string): FileNameParts {
  const tail = /(?:[_ -][^_ .-]*)?\.[^._ -]*$/.exec(name)?.[0] ?? '';
  return tail === '' || tail === name
    ? { head: name, tail: '' }
    : { head: name.slice(0, -tail.length), tail };
}

/** «1 зображення», «3 зображення», «5 зображень». */
export function imagesLabel(count: number): string {
  return `${String(count)} ${w().web.shared.lib.plural.image(count)}`;
}

const text = (key: string, label: string, value: string, copy: string = value): InfoRow => ({
  key,
  label,
  values: [value],
  layout: 'inline',
  copy,
});

/** What a frame made from an init image and a mask is called: an area edit, or a detail version where its mode takes no mask. */
const maskedWord = (frame: GeneratedFrame, names: InfoNames): string =>
  isMaskedFrame(frame, names.modes) ? w().common.editArea : w().common.detail;

/**
 * The info panel's rows under the prompts, in this order: model, seed, profile, size
 * («W × H px»), cfg, steps, LoRA and the turn (author and time; the file name is the viewer's title, the references are
 * `referencesView`'s). The
 * copy of the model row is the model id (what `onart --model` takes), the rest copy what they show.
 * An empty value reads «немає» and copies nothing.
 */
export function frameInfoRows(frame: GeneratedFrame, names: InfoNames = {}): InfoRow[] {
  const none = (key: string, label: string): InfoRow => ({
    key,
    label,
    values: [noneWord()],
    layout: 'inline',
    copy: null,
  });
  const loras = frame.loras.map((lora) => loraLabel(lora.name, lora.strength));
  return [
    text('model', t().row.model, names.model ?? frame.model, frame.model),
    // a frame made from a mask names its mode (an area edit, or a detail version by what its mode takes); the copy is what `onart --mode` takes
    ...(frame.init !== undefined && frame.mask !== undefined
      ? [text('mode', t().row.mode, maskedWord(frame, names), frame.mode)]
      : []),
    text('seed', PARAM_LABEL.seed, String(frame.seed)),
    text('profile', t().row.profile, names.profile ?? frame.profile, frame.profile),
    text('size', PARAM_LABEL.size, sizeLabel(frame)),
    text('steps', PARAM_LABEL.steps, stepsLabel(frame)),
    text('cfg', PARAM_LABEL.cfg, formatDecimal(frame.cfg), numberLabel(frame.cfg)),
    // the model's own knobs the frame departed on: a row each, in the words the panel calls them by
    ...Object.entries(frame.params ?? {}).map(([name, value]) =>
      text(`param-${name}`, knobWord(name), String(value)),
    ),
    loras.length === 0
      ? none('loras', w().common.lora)
      : {
          key: 'loras',
          label: w().common.lora,
          values: loras,
          layout: 'stack',
          copy: loras.join('\n'),
        },
    {
      key: 'turn',
      label: w().common.timeLabel,
      values: turnWords(frame.author, frame.createdAt),
      layout: 'inline',
      copy: turnWords(frame.author, frame.createdAt).join(', '),
    },
  ];
}

/**
 * The info panel's row for a frame whose project was deleted while it lay in the trash: where it came from, in the words
 * the tile's tooltip uses (`trashSource`). Empty for any other frame; it copies nothing.
 */
export function sourceRows(frame: Pick<Frame, 'projectDeleted' | 'projectName'>): InfoRow[] {
  const source = trashSource(frame);
  return source === undefined
    ? []
    : [
        {
          key: 'source',
          label: t().row.collection,
          values: [source],
          layout: 'inline',
          copy: null,
        },
      ];
}

/** One circle of the references row. */
export interface ReferenceCircle {
  /** Unique within the row. */
  key: string;
  /** The frame that is drawn and opened; undefined for a reference the studio serves no picture of (an uploaded file, a hash). */
  frameId: FrameId | undefined;
  /**
   * The imported picture that is drawn, for a reference the request names by an asset: an uploaded file, or a frame of another
   * project that followed into this one as an asset. It has a picture and no frame to open.
   */
  assetId: AssetId | undefined;
  /** The frame's parent: a click opens it in the viewer itself, the others in the light viewer. */
  parent: boolean;
  /** The tooltip: who it is, then (where the circle opens) what a click does, or «Видалено» for a frame that is gone. */
  hint: string;
  /** The frame is in the trash or erased: the circle is drawn as gone and opens nothing. */
  gone: boolean;
}

/** What the tooltip's last line says of a circle whose frame is in the trash or erased. */
const goneHint = (): string => VERSION_WORDS.purged;

/** The references row of the info panel: how many circles and which. */
export interface ReferencesView {
  count: number;
  circles: ReferenceCircle[];
}

/** The circle of reference `ref` (the `index`th): its frame or its asset, drawn gone when its frame is in `gone`. */
function circleOf(
  ref: string,
  index: number,
  { parentId, gone, word }: { parentId: FrameId | null; gone: ReadonlySet<string>; word: string },
): ReferenceCircle {
  const parsed = FrameIdSchema.safeParse(ref);
  const frameId = parsed.success ? parsed.data : undefined;
  const asset = AssetIdSchema.safeParse(ref);
  const name = `${word} ${String(index + 1)}`;
  return {
    key: `${String(index)}-${ref}`,
    frameId,
    assetId: asset.success ? asset.data : undefined,
    parent: frameId !== undefined && frameId === parentId,
    gone: frameId !== undefined && gone.has(frameId),
    hint:
      frameId === undefined ? name : `${name}\n${gone.has(frameId) ? goneHint() : t().row.view}`,
  };
}

/**
 * Puts the base first when it is not among `circles`: the parent frame, or, for a frame with no parent whose start image is an
 * imported picture (a frame of another project followed in as an asset), that picture. One that is also a reference is that circle.
 */
function placeBase(
  circles: ReferenceCircle[],
  parentId: FrameId | null,
  baseAsset: AssetId | undefined,
  gone: ReadonlySet<string>,
): void {
  if (parentId !== null) {
    if (!circles.some((circle) => circle.parent)) {
      circles.unshift({
        key: `parent-${parentId}`,
        frameId: parentId,
        assetId: undefined,
        parent: true,
        gone: gone.has(parentId),
        hint: '',
      });
    }
    return;
  }
  const own = circles.find((circle) => baseAsset !== undefined && circle.assetId === baseAsset);
  if (own !== undefined) {
    own.parent = true;
  } else if (baseAsset !== undefined) {
    circles.unshift({
      key: `base-${baseAsset}`,
      frameId: undefined,
      assetId: baseAsset,
      parent: true,
      gone: false,
      hint: '',
    });
  }
}

/**
 * The references row (one row for what were «Референси» and the parent, the frame's «База»): a circle per reference in request order, the
 * parent first when it is not among them. `refs` are frame ids, or file ids and hashes, which have no picture. A parent that
 * is also a reference is that circle, marked as the parent and counted once. `parentName` is the parent's file name once it is
 * known. A frame in `gone` (in the trash or erased) is a circle drawn as gone: its tooltip ends with «Видалено» instead of the
 * action, and it opens nothing. `states.baseMakesMain`: the base is another version of this frame's card, so a press on it
 * makes it the main one and its tooltip says so. `states.word` names each circle (a named input's own label; default Референс). Null when the frame has neither.
 */
export function referencesView(
  refs: readonly string[],
  parentId: FrameId | null,
  parentName?: string,
  states: {
    gone?: ReadonlySet<string>;
    baseMakesMain?: boolean;
    word?: string;
    baseAsset?: AssetId | undefined;
  } = {},
): ReferencesView | null {
  const { gone = new Set<string>(), baseMakesMain = false, word = t().row.reference } = states;
  const circles = refs.map((ref, index) => circleOf(ref, index, { parentId, gone, word }));
  placeBase(circles, parentId, states.baseAsset, gone);
  const parent = circles.find((circle) => circle.parent);
  if (parent !== undefined) {
    // the file's name is a line of its own: «·» does not stand inside a line of text (ui-look)
    const base = t().row.base;
    const who =
      parentName === undefined
        ? base
        : `${base}
${parentName}`;
    const action = baseMakesMain ? VERSION_WORDS.makeMain : t().row.open;
    // a base that is an imported picture has no frame to open: its tooltip names it and says nothing of an action
    parent.hint =
      parent.frameId === undefined ? who : `${who}\n${parent.gone ? goneHint() : action}`;
  }
  return circles.length === 0 ? null : { count: circles.length, circles };
}

/**
 * The info panel's rows of an imported picture, which has no model, seed or parameters:
 * its size («W × H px», the oriented one), its byte size (a picture that came in through an upload only: «31KB», «2,4MB») and
 * the turn («Завантажено | 18.10, 14:21» on one line; a child made by a procedure reads author and time like any frame). The
 * references row (a child's parent) is `referencesView`'s, as for a generated child.
 */
export function importedRows(frame: ImportedFrame): InfoRow[] {
  const upload = frame.upload;
  const turn =
    upload === undefined
      ? turnWords(frame.author, frame.createdAt)
      : [w().common.downloaded, shortTimeLabel(frame.createdAt)];
  return [
    text('size', PARAM_LABEL.size, sizeLabel(frame)),
    ...(upload === undefined ? [] : [text('bytes', t().row.bytes, byteSizeLabel(upload.bytes))]),
    // «Завантажено | 18 жовт., 13:16» is wider than the 196 px value column, so an upload's time is the short
    // «18.10, 14:21»: the turn stays on one line, its words intact. It copies the long time.
    {
      key: 'turn',
      label: w().common.timeLabel,
      values: turn,
      layout: 'inline',
      copy: upload === undefined ? turn.join(', ') : t().row.uploadedAt(timeLabel(frame.createdAt)),
    },
  ];
}

/**
 * Everything about the frame as one labelled JSON object (the header's copy icon): the file's name and path first, then every parameter that made it under the names `onart` and
 * the sidecar use — the model and profile are the ids `onart` takes; an optional one the frame does not have is left out.
 * A frame a procedure made (cut-out, 2048) names itself and takes the parameters of `source`, the generated frame it comes
 * from, with its own size and the generation's under `source`; `source` is the frame itself otherwise (no block).
 */
export function paramsJson(frame: GeneratedFrame, source: GeneratedFrame = frame): string {
  const params = {
    name: frameFileName(frame),
    path: frame.files.image.win,
    id: frame.id,
    prompt: source.prompt,
    style: source.style,
    negative: source.negative,
    model: source.model,
    profile: source.profile,
    mode: source.mode,
    width: frame.width,
    height: frame.height,
    // a frame a procedure made keeps its own size above; the generation it comes from, with the size it asked for, is here
    source:
      source.id === frame.id
        ? undefined
        : { id: source.id, width: source.width, height: source.height },
    seed: source.seed,
    steps: source.steps,
    cfg: source.cfg,
    sampler: source.sampler,
    scheduler: source.scheduler,
    params: source.params,
    strength: source.strength,
    transparent: source.transparent,
    loras: source.loras.map((lora) => ({ name: lora.name, strength: lora.strength })),
    refs: source.refs,
    images: source.images,
    parentId: frame.parentId,
    author: frame.author,
    createdAt: frame.createdAt,
  };
  return JSON.stringify(params, null, 2);
}

/** The row of one named input of the frame: the input's word and its circles, as the references' row draws them. */
export interface NamedReferences {
  /** The input's name, which keys the row. */
  name: string;
  /** The word the row and its circles are called by (`knobWord` of the name). */
  label: string;
  view: ReferencesView;
}

/**
 * The rows of a frame's named pictures, one per input in the request's order (`images` are file or frame ids): the same circles as the
 * references' row, called by the input's word («Контроль 1»), with no parent among them. An input with no picture has no row.
 */
export function namedReferencesViews(
  images: Readonly<Record<string, readonly string[]>>,
  gone: ReadonlySet<string> = new Set<string>(),
): NamedReferences[] {
  return Object.entries(images).flatMap(([name, ids]) => {
    const label = knobWord(name, 'image');
    const view = referencesView(ids, null, undefined, { gone, word: label });
    return view === null ? [] : [{ name, label, view }];
  });
}
