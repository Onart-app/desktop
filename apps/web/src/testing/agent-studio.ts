import { mcpUrl } from '@onart/contracts';

import { fakeSettingsStudio } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  AgentCall,
  AgentCallsInput,
  AgentPaths,
  AgentSettingsPatch,
  AgentSkill,
  AgentStatus,
  MaintenanceSettings,
  Settings,
} from '@onart/contracts';

/** Where the fake studio's CLI and skill are (`agent.status`'s `paths`): a root nothing else in the tests spells. */
const AGENT_PATHS: AgentPaths = {
  cli: 'D:\\Apps\\Onart\\node.exe D:\\Apps\\Onart\\cli.ts',
  command: 'registered',
  skill: 'D:\\Apps\\Onart\\skill\\SKILL.md',
};

/** A studio that also answers `agent.status`, `agent.calls`, `agent.skill` and `settings.set` for `agent`, for tests of the «Агент» section. */
export interface AgentStudio extends SettingsStudio {
  /** What `agent.status` answers; change it with `setStatus`, which also sends the `agent.mcp` event. */
  status: AgentStatus;
  /** The call log, newest first; `pushCall` adds a row and sends `agent.call`. */
  calls: AgentCall[];
  /** The skill `agent.skill` answers, or null for a build with none (`NOT_FOUND`). */
  skill: AgentSkill | null;
  /** The `agent` patch of every `settings.set`, in order. */
  sets: AgentSettingsPatch[];
  /** How many times `agent.retry` was called. */
  retries: number;
  /** What the next `agent.retry` leaves the status as (default: it listens); the status is changed and `agent.mcp` is sent either way. */
  retryResult: Partial<AgentStatus>;
  /** The `before` of every `agent.calls` call, in order (undefined = the newest page). */
  pages: (number | undefined)[];
  /** The next `settings.set` is refused (once) with `INVALID_INPUT` and the typed `data` (none: oRPC `issues`). */
  refuseNextSet: (data?: { key: string; reason: string }) => void;
  /** Sends the `settings.changed` event for the settings now stored (a `settings.set` of `agent.maintenance` does it itself). */
  announceSettings: () => void;
  /** Changes the status and sends `agent.mcp`. */
  setStatus: (change: Partial<AgentStatus>) => void;
  /** Adds a call on top of the log and sends `agent.call`; a `seq` already in the log replaces that row. */
  pushCall: (call: AgentCall) => void;
}

/** One log row: the newest by default; `seq` makes the rest. */
export function fakeCall(seq: number, change: Partial<AgentCall> = {}): AgentCall {
  const second = String(seq % 60).padStart(2, '0');
  return {
    seq,
    id: `call-${String(seq).padStart(8, '0')}`,
    startedAt: `2026-10-19T10:00:${second}.000Z`,
    endedAt: `2026-10-19T10:00:${second}.400Z`,
    channel: 'mcp',
    agent: 'agent:site',
    action: 'generate.submit',
    procedures: 1,
    outcome: 'ok',
    durationMs: 400,
    turnId: null,
    ...change,
  };
}

/** The refusal the next `settings.set` makes (once), or null. */
interface Refusal {
  data?: { key: string; reason: string };
}

/** The stored «Обслуговування» with a `settings.set` patch on top (off and empty before the first one). */
function maintenanceAfter(
  settings: Settings,
  patch: NonNullable<AgentSettingsPatch['maintenance']>,
): MaintenanceSettings {
  const stored = settings.agent?.maintenance ?? { enabled: false, message: '' };
  return { enabled: patch.enabled ?? stored.enabled, message: patch.message ?? stored.message };
}

/** Puts the agent procedures and `settings.set` for `agent` on the studio's client. */
function graftAgent(studio: AgentStudio, take: () => Refusal | null): void {
  const feed = studio.gallery.studio;
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const set = ({ agent = {} }: { agent?: AgentSettingsPatch }) => {
    studio.sets.push(structuredClone(agent));
    const refusal = take();
    if (refusal !== null) {
      const data = refusal.data ?? { issues: [] };
      return Promise.reject(Object.assign(new Error('refused'), { code: 'INVALID_INPUT', data }));
    }
    const { enabled, port } = agent.mcp ?? {};
    const next = { enabled: enabled ?? studio.status.enabled, port: port ?? studio.status.port };
    studio.setStatus({
      ...next,
      state: next.enabled ? 'listening' : 'off',
      url: mcpUrl(next.port),
    });
    if (agent.maintenance !== undefined) {
      studio.settings = {
        ...studio.settings,
        agent: { mcp: next, maintenance: maintenanceAfter(studio.settings, agent.maintenance) },
      };
      studio.announceSettings();
    }
    return Promise.resolve({
      ...structuredClone(studio.settings),
      agent: { mcp: next, maintenance: studio.settings.agent?.maintenance },
    });
  };
  const calls = (input: AgentCallsInput) => {
    studio.pages.push(input.before);
    const older = studio.calls.filter(
      (one) => input.before === undefined || one.seq < input.before,
    );
    const limit = input.limit ?? 50;
    return Promise.resolve({
      calls: structuredClone(older.slice(0, limit)),
      more: older.length > limit,
    });
  };
  feed.client = {
    ...client,
    settings: { ...client.settings, set },
    agent: {
      status: () => Promise.resolve(structuredClone(studio.status)),
      calls,
      retry: () => {
        studio.retries += 1;
        studio.setStatus({ state: 'listening', ...studio.retryResult });
        return Promise.resolve(structuredClone(studio.status));
      },
      skill: () =>
        studio.skill === null
          ? Promise.reject(Object.assign(new Error('none'), { code: 'NOT_FOUND' }))
          : Promise.resolve(structuredClone(studio.skill)),
    },
  } as unknown as StudioClient;
}

/**
 * `fakeSettingsStudio` plus the agent procedures. Starts with the switch off on port 9243 and an empty log; `settings.set`
 * applies `agent.mcp.enabled` (state `listening` / `off`) and `agent.mcp.port` and sends `agent.mcp`, as the studio does, and stores `agent.maintenance` into the settings `settings.get` answers (with `settings.changed`).
 */
export function fakeAgentStudio(): AgentStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let refusal: Refusal | null = null;
  let eventId = 3000;
  const emit = (type: string, data: unknown): void => {
    eventId += 1;
    feed.emit({ id: eventId, type, at: '2026-10-19T10:00:00.000Z', data });
  };
  const studio: AgentStudio = {
    ...base,
    status: { enabled: false, state: 'off', port: 9243, url: mcpUrl(9243), paths: AGENT_PATHS },
    calls: [],
    skill: { name: 'onart', text: '---\nname: onart\n---\n\n# Onart\n' },
    sets: [],
    pages: [],
    retries: 0,
    retryResult: {},
    refuseNextSet: (data) => {
      refusal = data === undefined ? {} : { data };
    },
    announceSettings: () => {
      emit('settings.changed', structuredClone(studio.settings));
    },
    setStatus: (change) => {
      studio.status = { ...studio.status, ...change };
      emit('agent.mcp', structuredClone(studio.status));
    },
    pushCall: (call) => {
      const at = studio.calls.findIndex((one) => one.seq === call.seq);
      if (at >= 0) {
        studio.calls[at] = call;
      } else {
        studio.calls.unshift(call);
      }
      emit('agent.call', structuredClone(call));
    },
  };
  Object.defineProperty(studio, 'settings', {
    get: () => base.settings,
    set: (value: typeof base.settings) => {
      base.settings = value;
    },
    enumerable: true,
  });
  graftAgent(studio, () => {
    const one = refusal;
    refusal = null;
    return one;
  });
  return studio;
}
