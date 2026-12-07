import { describe, expect, it } from 'vitest';

import { eventStorable, eventWorkspaceOf } from './event-workspace.ts';

import type { EventPlace, EventPlaces } from './event-workspace.ts';
import type { EventDraft } from './event-envelope.ts';
import type { FrameId, WorkspaceId } from '@onart/contracts';

const NORMAL: EventPlace = { workspaceId: 'wsp_0000000000', anonymous: false };
const SESSION: EventPlace = { workspaceId: 'wsp_anonymous0', anonymous: true };

/** Frames `frm_aaaaaaaaaa` in the normal workspace and `frm_bbbbbbbbbb` in the session; nothing else is known. */
const places: EventPlaces = {
  project: (id) =>
    id === 'prj_sessionaaaa' ? SESSION : id === 'prj_normalaaaa' ? NORMAL : undefined,
  thread: () => undefined,
  frame: (id) => (id === 'frm_aaaaaaaaaa' ? NORMAL : id === 'frm_bbbbbbbbbb' ? SESSION : undefined),
  job: (id) => (id === 'job_sessionaaa' ? SESSION : id === 'job_normalaaaa' ? NORMAL : undefined),
  turn: () => undefined,
};

/** A `memory.changed` whose one part is in use by `jobId` (none: no part is in use). */
const memory = (jobId?: 'job_sessionaaa' | 'job_normalaaaa'): EventDraft =>
  ({
    type: 'memory.changed',
    data: {
      change: null,
      status: {
        parts: [
          { use: jobId === undefined ? null : { kind: 'job', jobId, loras: 0 } },
          { use: { kind: 'llm', taskId: 'llm_aaaaaaaaaa', doing: 'write' } },
        ],
      },
    },
  }) as unknown as EventDraft;

const updated = (ids: FrameId[]): EventDraft => ({
  type: 'frame.updated',
  data: { ids },
});

describe('eventWorkspaceOf', () => {
  it('places an event by the rows its data names, the session winning over a normal workspace', () => {
    expect(eventWorkspaceOf(updated(['frm_aaaaaaaaaa']), places)).toBe(NORMAL.workspaceId);
    expect(eventWorkspaceOf(updated(['frm_aaaaaaaaaa', 'frm_bbbbbbbbbb']), places)).toBe(
      SESSION.workspaceId,
    );
  });

  it('places frames.reordered by its project, the session’s staying the user’s alone', () => {
    const reordered = (projectId: 'prj_sessionaaaa' | 'prj_normalaaaa'): EventDraft => ({
      type: 'frames.reordered',
      data: { projectId },
    });
    expect(eventWorkspaceOf(reordered('prj_normalaaaa'), places)).toBe(NORMAL.workspaceId);
    expect(eventWorkspaceOf(reordered('prj_sessionaaaa'), places)).toBe(SESSION.workspaceId);
  });

  it('places frame.mainChanged by its project: a card of the session stays the user’s alone', () => {
    const changed = (projectId: 'prj_sessionaaaa' | 'prj_normalaaaa'): EventDraft =>
      ({
        type: 'frame.mainChanged',
        data: { cardId: 'frm_aaaaaaaaaa', projectId, previousId: 'frm_aaaaaaaaaa', main: {} },
      }) as unknown as EventDraft;
    expect(eventWorkspaceOf(changed('prj_normalaaaa'), places)).toBe(NORMAL.workspaceId);
    expect(eventWorkspaceOf(changed('prj_sessionaaaa'), places)).toBe(SESSION.workspaceId);
  });

  it('stores no memory status: a session job use of a part must not put its loads into studio.db', () => {
    expect(eventStorable(memory('job_sessionaaa'), places)).toBe(false);
    expect(eventStorable(memory(), places)).toBe(false);
  });

  it('places a queue status by the project of a helper call it lists (the label is a prompt line)', () => {
    const queue = (projectId?: 'prj_sessionaaaa'): EventDraft => ({
      type: 'queue.status',
      data: {
        paused: false,
        running: null,
        queued: 0,
        waitingGpu: 0,
        waitingModel: 0,
        loaded: [],
        warming: null,
        spell: null,
        turns: [],
        llm: [
          {
            id: 'llm_aaaaaaaaaa',
            kind: 'prompt',
            state: 'waiting',
            label: 'a marker prompt',
            author: 'user',
            createdAt: '2026-10-29T10:00:00.000Z',
            ...(projectId === undefined ? {} : { projectId }),
          },
        ],
      },
    });
    expect(eventWorkspaceOf(queue('prj_sessionaaaa'), places)).toBe(SESSION.workspaceId);
    expect(eventWorkspaceOf(queue(), places)).toBe(undefined);
  });

  it('stores no queue status that names a running job no store places: its job outlived the session’s purge', () => {
    const queue = (running: 'job_sessionaaa' | 'job_goneaaaaa' | null): EventDraft =>
      ({
        type: 'queue.status',
        data: { running, turns: [], llm: [] },
      }) as unknown as EventDraft;
    expect(eventStorable(queue('job_sessionaaa'), places)).toBe(true);
    expect(eventStorable(queue(null), places)).toBe(true);
    expect(eventStorable(queue('job_goneaaaaa'), places)).toBe(false);
  });

  it('leaves a studio-wide event and a row that is gone with no workspace, and keeps a draft’s own', () => {
    expect(eventWorkspaceOf(memory(), places)).toBe(undefined);
    expect(eventWorkspaceOf(updated(['frm_cccccccccc']), places)).toBe(undefined);
    const own = 'wsp_ownownown0' as WorkspaceId;
    expect(
      eventWorkspaceOf(
        {
          type: 'project.deleted',
          workspaceId: own,
          data: { id: 'prj_normalaaaa', frames: 0, assets: 0 },
        },
        places,
      ),
    ).toBe(own);
  });
});
