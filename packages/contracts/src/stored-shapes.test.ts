import { describe, expect, it } from 'vitest';

import { AgentCallSchema } from './agent.ts';
import { DetailBoxSchema } from './area-mask.ts';
import { AreaPictureSchema } from './area-pictures.ts';
import { AssetSchema } from './asset.ts';
import { BoardNoteSchema } from './board.ts';
import { CollectionSchema } from './collection.ts';
import { DraftPatchSchema } from './draft.ts';
import { FrameSchema, FrameSidecarSchema } from './frame.ts';
import { HubInstallSchema } from './hub-install.ts';
import { JobProgressSchema, JobSchema } from './job.ts';
import { JobSettledSchema } from './job-settled.ts';
import { PresetSchema, SavedProfileSchema } from './library.ts';
import { LocalModelsFileSchema } from './local-model.ts';
import { PostProcessWorkSchema } from './postprocess.ts';
import { ProjectSchema } from './project.ts';
import { SpendEntrySchema } from './remote-price.ts';
import { ResolvedJobSchema } from './resolved-job.ts';
import { NetworkNoticeSchema } from './settings.ts';
import { TemplateEntrySchema } from './template-entry.ts';
import { ThreadSchema } from './thread.ts';
import { TurnSchema } from './turn.ts';
import { WorkspaceSchema } from './workspace.ts';

import type { z } from 'zod';

type Node = z.core.$ZodType;

const ROOT = '(root)';

/** The strict objects (an object with a `never` catchall) inside `schema`, as dotted paths; each node is visited once. */
function strictObjectsIn(schema: Node): string[] {
  const found: string[] = [];
  const seen = new Set<Node>();
  const visit = (node: Node, path: string): void => {
    if (seen.has(node)) {
      return;
    }
    seen.add(node);
    const def = node._zod.def as unknown as Record<string, unknown>;
    if (def.type === 'object') {
      if ((def.catchall as Node | undefined)?._zod.def.type === 'never') {
        found.push(path === '' ? ROOT : path);
      }
      for (const [key, child] of Object.entries(def.shape as Record<string, Node>)) {
        visit(child, `${path}.${key}`);
      }
    }
    const lazy = def.getter as (() => Node) | undefined;
    const children = [
      def.innerType,
      def.element,
      def.in,
      def.out,
      def.keyType,
      def.valueType,
      def.left,
      def.right,
      lazy?.(),
      ...((def.options as Node[] | undefined) ?? []),
      ...((def.items as Node[] | undefined) ?? []),
    ].filter((child): child is Node => child !== undefined);
    for (const child of children) {
      visit(child, path);
    }
  };
  visit(schema, '');
  return found;
}

/**
 * Every shape of ours that the studio reads back from its own files or database, with its read site: a record an older build must
 * still read after a newer one wrote it, so no strict object may sit inside one but the named ones. Emitted shapes (a procedure's
 * output, an event) are not stored here. The settings file lives in the server, where its own tests hold its read.
 */
const STORED: Record<string, Node> = {
  // the frame's row (`sqlite/frame-row.ts`) and its sidecar (`core/frames/application/reconcile-keeps.ts`)
  Frame: FrameSchema,
  FrameSidecar: FrameSidecarSchema,
  // the job row's columns (`sqlite/job-repository.ts`)
  Job: JobSchema,
  JobProgress: JobProgressSchema,
  JobSettled: JobSettledSchema,
  ResolvedJob: ResolvedJobSchema,
  PostProcessWork: PostProcessWorkSchema,
  // `sqlite/asset-repository.ts`, `board-repository.ts`, `collection-repository.ts`
  Asset: AssetSchema,
  BoardNote: BoardNoteSchema,
  Collection: CollectionSchema,
  // `sqlite/library-repositories.ts`
  SavedProfile: SavedProfileSchema,
  Preset: PresetSchema,
  // `sqlite/project-repository.ts`, `thread-repository.ts`, `turn-repository.ts`, `workspace-repository.ts`
  Project: ProjectSchema,
  Thread: ThreadSchema,
  Turn: TurnSchema,
  Workspace: WorkspaceSchema,
  // `sqlite/agent-call-store.ts`, `spend-store.ts`
  AgentCall: AgentCallSchema,
  SpendEntry: SpendEntrySchema,
  // `core/generation/application/draft.ts`, `infra/template-catalog/hub-install-store.ts`, `infra/models/local-model-files.ts`
  DraftPatch: DraftPatchSchema,
  HubInstall: HubInstallSchema,
  LocalModelsFile: LocalModelsFileSchema,
  // `infra/template-catalog/entry-store.ts`
  TemplateEntry: TemplateEntrySchema,
  // `infra/files/area-pictures.ts` (the index of a kept folder) and `infra/network/network-record-file.ts`
  AreaPicture: AreaPictureSchema,
  DetailBox: DetailBoxSchema,
  NetworkNotice: NetworkNoticeSchema,
};

/**
 * The strict objects a stored shape keeps on purpose, by their path (a path covers what lies under it): each is also authored input
 * (a request, a draft written by `draft.set`, a manifest), so a typo in it must still fail at its door, and every stored read of
 * the shape goes through `parseStored`, which drops what a newer build added.
 */
const STRICT_ON_PURPOSE: Record<string, { paths: string[]; why: string; read: string }> = {
  Turn: {
    paths: ['.request'],
    why: 'the request parts are the authored GenerationRequest',
    read: 'sqlite/turn-repository.ts',
  },
  ResolvedJob: {
    paths: ['.boxes'],
    why: 'a layout box is authored in a request',
    read: 'sqlite/job-repository.ts',
  },
  DraftPatch: {
    paths: [ROOT, '.loras', '.size', '.mask', '.boxes'],
    why: 'the draft is authored by draft.set, and its parts are the request parts',
    read: 'core/generation/application/draft.ts',
  },
  HubInstall: {
    paths: ['.read.signature'],
    why: 'a file signature is authored in a manifest',
    read: 'template-catalog/hub-install-store.ts',
  },
  LocalModelsFile: {
    paths: ['.files.read.signature'],
    why: 'a file signature is authored in a manifest',
    read: 'models/local-model-files.ts',
  },
  TemplateEntry: {
    paths: [ROOT, '.manifest', '.graph', '.bindings', '.graphs'],
    why: 'the importer authors an entry with this shape; a typo in it must fail',
    read: 'template-catalog/entry-store.ts',
  },
};

const covers = (allowed: string, path: string): boolean =>
  allowed === ROOT ? path === ROOT : path === allowed || path.startsWith(`${allowed}.`);

const strictOutsideAllowList = (name: string, schema: Node): string[] =>
  strictObjectsIn(schema).filter(
    (path) => !(STRICT_ON_PURPOSE[name]?.paths ?? []).some((allowed) => covers(allowed, path)),
  );

describe('the stored shapes', () => {
  it('hold no strict object but the named ones', () => {
    const found = Object.entries(STORED)
      .map(([name, schema]) => ({ name, strict: strictOutsideAllowList(name, schema) }))
      .filter(({ strict }) => strict.length > 0);
    expect(found).toEqual([]);
  });

  it('name no strict object the shape no longer holds, and say why and where each is read', () => {
    for (const [name, allowed] of Object.entries(STRICT_ON_PURPOSE)) {
      const schema = STORED[name];
      const held = schema === undefined ? [] : strictObjectsIn(schema);
      for (const path of allowed.paths) {
        expect(held.some((found) => covers(path, found))).toBe(true);
      }
      expect(allowed.why).not.toBe('');
      expect(allowed.read).toContain('/');
    }
  });
});
