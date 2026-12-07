import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { PORT_WORDS } from '../../shared/lib/index.ts';
import {
  agentName,
  codePieces,
  commandWords,
  callTime,
  checkPort,
  maintenanceView,
  messagePatch,
  portDraft,
  refusalWords,
  cliView,
  connectOf,
  skillPath,
  skillStub,
  visibleCalls,
} from './agent-view.ts';

import { AGENT_CLIENTS } from './agent-clients.ts';

import type { AgentCall, AgentOutcome, AgentPaths } from '@onart/contracts';

describe('checkPort', () => {
  it('takes the empty text as the default and a good port as itself', () => {
    expect(checkPort('')).toEqual({ ok: true, port: 9243 });
    expect(checkPort(' 9300 ')).toEqual({ ok: true, port: 9300 });
  });

  it('refuses what is no port, the Figma range and the ranges the contract keeps back', () => {
    const refusal = w().web.widgets.cSettingsAgent.portRefusal;
    expect(checkPort('abc')).toMatchObject({ ok: false, text: PORT_WORDS.number });
    expect(checkPort('70000')).toMatchObject({ ok: false, text: PORT_WORDS.number });
    expect(checkPort('9225')).toMatchObject({ ok: false, text: PORT_WORDS.figma });
    expect(checkPort('9242')).toMatchObject({ ok: false, text: refusal.reserved });
    expect(checkPort('9270')).toMatchObject({ ok: false, text: refusal.reserved });
  });
});

describe('refusalWords and portDraft', () => {
  it('words the studio’s typed reasons and falls back to «Порт не прийнято»', () => {
    const refusal = w().web.widgets.cSettingsAgent.portRefusal;
    const fallback = w().web.shared.lib.portField.studio;
    expect(refusalWords({ data: { reason: 'studio-port' } })).toBe(refusal.studioPort);
    expect(refusalWords({ data: { reason: 'engine-port' } })).toBe(refusal.enginePort);
    expect(refusalWords({ data: { issues: [] } })).toBe(fallback);
    expect(refusalWords(new Error('x'))).toBe(fallback);
  });

  it('leaves the default port as the empty draft', () => {
    expect(portDraft(9243)).toBe('');
    expect(portDraft(9300)).toBe('9300');
  });
});

describe('connectOf', () => {
  const url = 'http://127.0.0.1:9243/mcp';
  const registered: AgentPaths = {
    cli: '"D:\\Program Files\\node.exe" D:\\Apps\\Onart\\cli.ts',
    command: 'registered',
    skill: 'D:\\Apps\\Onart\\SKILL.md',
  };
  const failed: AgentPaths = { ...registered, command: 'failed' };

  it('says `onart` once the command is registered, the absolute command line while it is not, and nothing for a build with no CLI', () => {
    expect(cliView(registered).blocks.map((one) => one.text)).toEqual(['onart status']);
    expect(cliView(failed).blocks.map((one) => one.text)).toEqual([
      '"D:\\Program Files\\node.exe" D:\\Apps\\Onart\\cli.ts status',
    ]);
    expect(skillPath(registered)).toBe('D:\\Apps\\Onart\\SKILL.md');
    expect(skillStub('---\nname: onart\n---\n', registered)).toContain('\nonart skill\n');
    expect(skillStub('---\nname: onart\n---\n', failed)).toContain(
      '\n"D:\\Program Files\\node.exe" D:\\Apps\\Onart\\cli.ts skill\n',
    );
    expect(cliView(undefined).blocks).toEqual([]);
    expect(connectOf('command', url, undefined).blocks).toEqual([]);
    expect(skillPath(undefined)).toBeUndefined();
  });

  it('every agent and way shows its blocks with the address, the header and the command filled in (short or absolute), the JSON ones parse, and Claude Desktop sends the address to «MCP-командою»', () => {
    for (const client of AGENT_CLIENTS) {
      const address = connectOf('url', url, registered, client.id);
      if (address.note === undefined) {
        const text = address.blocks.map((one) => one.text).join('\n');
        expect(text, client.name).toContain(url);
        expect(text, client.name).toContain('x-onart-agent');
        expect(text, client.name).toContain('my-project');
      }
      for (const paths of [registered, failed]) {
        const command = connectOf('command', url, paths, client.id);
        if (command.note === undefined) {
          const text = command.blocks.map((one) => one.text).join('\n');
          expect(text, client.name).toContain('mcp');
          expect(text, client.name).toContain(paths === registered ? 'onart' : 'cli.ts');
        }
      }
      for (const way of ['url', 'command'] as const) {
        for (const one of connectOf(way, url, registered, client.id).blocks) {
          if (one.text.startsWith('{')) {
            expect(() => void JSON.parse(one.text), `${client.name} ${one.id}`).not.toThrow();
          }
        }
      }
    }
    const desktop = connectOf('url', url, registered, 'claude-desktop');
    expect(desktop.blocks).toEqual([]);
    expect(desktop.note).toContain(`«${w().web.widgets.cSettingsAgent.ways.command}»`);
  });
});

describe('cliView', () => {
  const registered: AgentPaths = { cli: 'onart', command: 'registered', skill: 'SKILL.md' };

  it('gives every agent the command, then under the skill row its project folder, its user folder in the Windows form and the files it reads', () => {
    for (const client of AGENT_CLIENTS) {
      const view = connectOf('cli', 'http://127.0.0.1:9243/mcp', registered, client.id);
      expect(
        view.blocks.map((one) => one.id),
        client.name,
      ).toEqual(['cli']);
      expect(
        view.tail?.map((one) => one.id),
        client.name,
      ).toEqual(['cli-skill-project', 'cli-skill-user', 'cli-instructions']);
      const [project, user, instructions] = view.tail ?? [];
      expect(project?.text, client.name).toMatch(/^\.[a-z]+\/skills\/onart\/$/);
      expect(user?.text, client.name).toMatch(/^%USERPROFILE%\\\.[a-z.\\]+\\skills\\onart\\$/);
      expect(instructions?.text, client.name).toContain('.');
    }
  });

  it('names the part of the app that runs commands only for the agent that has one, and keeps the open standard for the generic agent', () => {
    const noted = AGENT_CLIENTS.filter((client) => client.cli.only !== undefined);
    expect(noted.map((client) => client.id)).toEqual(['claude-desktop']);
    expect(cliView(registered, 'claude-desktop').note).toBe(noted[0]?.cli.only);
    expect(cliView(registered, 'codex').note).toBeUndefined();
    expect(cliView(registered).tail?.map((one) => one.text)).toEqual([
      '.agents/skills/onart/',
      '%USERPROFILE%\\.agents\\skills\\onart\\',
      'AGENTS.md',
    ]);
  });
});

describe('commandWords', () => {
  it('takes quotes off a word that holds a space and splits the rest at spaces', () => {
    expect(commandWords('"C:\\Program Files\\node.exe" C:\\cli.ts')).toEqual([
      'C:\\Program Files\\node.exe',
      'C:\\cli.ts',
    ]);
    expect(commandWords('/mnt/d/bin/onart')).toEqual(['/mnt/d/bin/onart']);
  });
});

describe('the log words', () => {
  it('shows today as a clock with seconds and another day with its date', () => {
    const at = new Date(2026, 9, 19, 14, 3, 7);
    const iso = at.toISOString();
    expect(callTime(iso, new Date(2026, 9, 19, 20, 0, 0))).toBe('14:03:07');
    expect(callTime(iso, new Date(2026, 9, 20, 9, 0, 0))).toBe('19.10 14:03');
  });
});

describe('visibleCalls', () => {
  const call = (seq: number, outcome: AgentOutcome): AgentCall => ({ seq, outcome }) as AgentCall;
  const calls = [call(1, 'ok'), call(2, 'NOT_FOUND'), call(3, 'ok')];

  it('shows every call, or only the ones that ended in an error', () => {
    expect(visibleCalls(calls, 'all')).toBe(calls);
    expect(visibleCalls(calls, 'errors').map((one) => one.seq)).toEqual([2]);
  });
});

describe('codePieces', () => {
  it('cuts a text into words and the spaces between them, so only a space can break a line', () => {
    expect(codePieces('--header "x-onart-agent: my-project"')).toEqual([
      { text: '--header', space: false },
      { text: ' ', space: true },
      { text: '"x-onart-agent:', space: false },
      { text: ' ', space: true },
      { text: 'my-project"', space: false },
    ]);
    expect(
      codePieces('{\n  "a": 1\n}')
        .map((one) => one.text)
        .join(''),
    ).toBe('{\n  "a": 1\n}');
  });
});

describe('agentName', () => {
  it('drops the agent: prefix and shows nothing for the default authors', () => {
    expect(agentName('agent:fern')).toBe('fern');
    expect(agentName('site')).toBe('site');
    for (const none of ['cli', 'mcp', 'agent:mcp', 'agent:cli']) {
      expect(agentName(none)).toBe('');
    }
  });
});

describe('maintenanceView', () => {
  it('reads as off with no message until the studio sends it', () => {
    expect(maintenanceView(undefined)).toEqual({ on: false, message: '' });
    expect(maintenanceView({ enabled: false, message: '' })).toEqual({ on: false, message: '' });
  });

  it('carries the user’s message while on', () => {
    expect(maintenanceView({ enabled: true, message: 'Back at 18:00' })).toEqual({
      on: true,
      message: 'Back at 18:00',
    });
  });
});

describe('messagePatch', () => {
  it('commits the trimmed message as the one key that changed', () => {
    expect(messagePatch('  Back at 18:00 ', { message: '' })).toEqual({
      agent: { maintenance: { message: 'Back at 18:00' } },
    });
    expect(messagePatch('', { message: 'Back at 18:00' })).toEqual({
      agent: { maintenance: { message: '' } },
    });
  });

  it('sends nothing when the field was left as it was', () => {
    expect(messagePatch('Back at 18:00 ', { message: 'Back at 18:00' })).toBeNull();
    expect(messagePatch('', undefined)).toBeNull();
  });
});
