import {
  clip,
  compact,
  frameRow,
  gigabytes,
  megabytes,
  record,
  repeatFlag,
  rows,
  scrubbed,
  without,
  withoutDeep,
} from './answer-kit.ts';

import type { Json, Shaper } from './answer-kit.ts';

const COMMENT_CLIP = 120;
const PROMPT_CLIP = 80;
const LONG_CLIP = 1000;

/** A frame in a list: where it is, how it was voted and what is said of it. */
const frameLine = (frame: Json, wsl: boolean): Json =>
  compact({
    ...frameRow(frame, wsl),
    vote: frame.vote,
    favorite: frame.favorite === true ? true : undefined,
    comment: clip(frame.comment, COMMENT_CLIP),
    prompt: clip(frame.prompt, PROMPT_CLIP),
  });

const framesList: Shaper = (result, run) => {
  const { opts } = run;
  const next =
    typeof result.nextCursor === 'string'
      ? `onart frames list${['project', 'vote', 'favorite', 'collection', 'trash', 'limit']
          .map((name) => repeatFlag(name, opts[name]))
          .join('')}${repeatFlag('cursor', result.nextCursor)}`
      : undefined;
  return compact({ frames: rows(result.items).map((frame) => frameLine(frame, run.wsl)), next }, [
    'frames',
  ]);
};

const framesGet: Shaper = (frame, run) =>
  compact({
    ...frameLine({ ...frame, prompt: undefined }, run.wsl),
    status: frame.status === 'active' ? undefined : frame.status,
    prompt: clip(frame.prompt, LONG_CLIP),
    negative: clip(frame.negative, LONG_CLIP),
    model: frame.model,
    profile: frame.profile,
    steps: frame.steps,
    cfg: frame.cfg,
    sampler: frame.sampler,
    scheduler: frame.scheduler,
    loras: rows(frame.loras).map((lora) => `${String(lora.name)}:${String(lora.strength)}`),
    from: frame.parentId,
    projectId: frame.projectId,
    threadId: frame.threadId,
    turnId: frame.turnId,
    mode: frame.mode,
    author: frame.author,
    style: frame.style,
    strength: frame.strength,
    params: frame.params,
    transparent: frame.transparent === true ? true : undefined,
    refs: Array.isArray(frame.refs) ? frame.refs.length : undefined,
    init: frame.init === undefined ? undefined : true,
    mask: frame.mask === undefined ? undefined : true,
    upload: record(frame.upload).name,
    createdAt: frame.createdAt,
    warnings: frame.warnings,
  });

/** The settings without the folders of this PC. */
const settings: Shaper = (result) =>
  Object.fromEntries(Object.entries(result).filter(([key]) => !key.startsWith('paths.')));

const workspace: Shaper = (result) => compact({ id: result.id, name: result.name });

const changed: Shaper = (result) => ({ changed: rows(result.items).length });

const comment: Shaper = (frame) => compact({ id: frame.id, comment: frame.comment });

const purged: Shaper = (result) =>
  compact({
    purged: result.purged,
    unreachable: result.unreachable,
    unsettled: result.unsettled,
    unreadable: result.unreadable,
  });

const removed: Shaper = (result) =>
  compact({
    removed: rows(result.removed).length,
    freedMb: megabytes(result.freedBytes),
    kept: rows(result.kept).length,
    broken: result.broken,
    undo: result.holdId,
  });

const llmHub: Shaper = (result, run) => {
  const { opts } = run;
  const next =
    typeof result.next === 'number'
      ? `onart llm hub${repeatFlag('search', opts.search)}${repeatFlag('installed', opts.installed)}${repeatFlag('provider', opts.provider)}${repeatFlag('cursor', result.next)}`
      : undefined;
  return compact(
    {
      total: result.total,
      repos: rows(result.items).map((repo) => {
        const quant = record(repo.recommended ?? repo.smallest);
        return {
          repo: repo.repo,
          provider: repo.provider,
          params: repo.params,
          vision: repo.vision === true ? true : undefined,
          quant: quant.label,
          gb: gigabytes(quant.bytes),
          fit: repo.fit,
          installed: repo.installed === true ? true : undefined,
        };
      }),
      next,
    },
    ['repos'],
  );
};

/** A helper row as an agent needs it: its id, what it is, where its file stands and why it cannot be used, no page or dates. */
const helperRow = (row: Json): Json =>
  compact({
    id: row.id,
    name: row.name,
    provider: row.provider,
    scale: row.scale,
    license: row.licenseClass,
    mb: megabytes(row.bytes),
    state: record(row.state).state,
    byHand: record(row.state).byHand === true ? true : undefined,
    crown: row.crown === true ? true : undefined,
    advised: row.advised === true ? true : undefined,
    reason: row.reason,
    // a preview decoder: the installed models it fits (their ids), else its family in words
    fits: Array.isArray(row.fits) ? rows(row.fits).map((model) => model.id) : undefined,
    family: row.family,
  });

const helpers: Shaper = (result, run) => {
  const { opts } = run;
  const next =
    typeof result.next === 'number'
      ? `onart helpers${['kind', 'for', 'narrow', 'sort', 'installed', 'provider', 'limit']
          .map((name) => repeatFlag(name, opts[name]))
          .join('')}${repeatFlag('cursor', result.next)}`
      : undefined;
  return compact({ total: result.total, helpers: rows(result.items).map(helperRow), next }, [
    'helpers',
  ]);
};

const presets: Shaper = (result) => ({
  presets: rows(result.presets).map((preset) =>
    compact({
      id: preset.id,
      kind: preset.kind,
      name: preset.name,
      text: clip(preset.text, PROMPT_CLIP),
      project: preset.projectId,
      builtin: preset.builtin === true ? true : undefined,
    }),
  ),
});

const project: Shaper = (result) =>
  compact({ slug: result.slug, name: result.name, pinned: result.pinnedAt !== undefined });

/** The fields that name a folder of this PC: a project's output root, a workspace's place and storage root. */
const PC_FOLDERS = ['outputRoot', 'storageRoot', 'folder', 'place'] as const;

/** A project or a workspace, or a list of them, with no folder of this PC (`--full` keeps them). */
const noFolders: Shaper = (result) => withoutDeep(result, PC_FOLDERS);

/** `environment`: the engine's state without where it lives. */
const environment: Shaper = (result) => without(result, ['home']);

/** `loras`: the installed LoRAs without the file each one is. */
const lorasList: Shaper = (result) => ({
  ...result,
  loras: rows(result.loras).map((lora) => without(lora, ['path'])),
});

/** A frame as the card's acts answer it: its picture's file, not the sidecar beside it or the folder it was trashed from. */
const framePlain = (frame: Json): Json => ({
  ...without(frame, ['files', 'trashedFrom']),
  files: { image: record(frame.files).image },
  ...(frame.trashedFrom === undefined ? {} : { trashedFrom: without(frame.trashedFrom, ['path']) }),
});

/** An act on frames answers the frames, each with its picture's file alone. */
const framesPlain: Shaper = (result) => ({ ...result, items: rows(result.items).map(framePlain) });

/** An act on one frame answers the frame, with its picture's file alone. */
const onePlain: Shaper = framePlain;

/** A place or a row of `onart disk` with no folder: its identity keys carry the folder, so they go too. */
const diskRow = (row: Json): Json => {
  const { free } = row;
  return {
    ...without(row, ['path', 'key', 'place', 'free']),
    ...(free === undefined ? {} : { free: without(free, ['root', 'path']) }),
  };
};

/** `disk`: the kinds, drives and rows by what they are, with no folder of this PC (`--full` keeps the places' paths). */
const disk: Shaper = (result) => ({
  ...result,
  kinds: rows(result.kinds).map((kind) => ({ ...kind, places: rows(kind.places).map(diskRow) })),
  items: rows(result.items).map(diskRow),
});

const written: Shaper = (result) =>
  compact({
    prompt: result.positive,
    note: result.note,
    pictures: result.pictures,
    blind: result.blind,
  });

/** The default answers of the gallery, library, install and prompt commands, by command path. */
export const LIBRARY_ANSWERS: Readonly<Record<string, Shaper>> = {
  'frames.list': framesList,
  'frames.get': framesGet,
  'frames.vote': changed,
  'frames.trash': changed,
  'frames.restore': changed,
  'frames.move': changed,
  'frames.comment': comment,
  'frames.purge': purged,
  'llm.hub': llmHub,
  helpers,
  'models.remove': removed,
  'loras.remove': removed,
  'llm.remove': removed,
  'preset.list': presets,
  settings,
  'settings.set': settings,
  'workspace.rename': workspace,
  'project.rename': project,
  'project.pin': project,
  'project.add': noFolders,
  'project.relocate': noFolders,
  'project.undelete': noFolders,
  'project.move': noFolders,
  'workspace.list': noFolders,
  'workspace.add': noFolders,
  'workspace.show': noFolders,
  'workspace.place': noFolders,
  'workspace.order': noFolders,
  'workspace.look': noFolders,
  api: scrubbed,
  environment,
  loras: lorasList,
  'frames.favorite': framesPlain,
  'frames.duplicate': framesPlain,
  'frames.order': framesPlain,
  'frames.versions': framesPlain,
  'frames.crop': onePlain,
  'frames.main': onePlain,
  'frames.detach': onePlain,
  disk,
  'prompt.write': written,
  'prompt.describe': written,
};
