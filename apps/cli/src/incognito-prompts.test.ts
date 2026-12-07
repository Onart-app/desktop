import {
  agentProcedure,
  CLI_ERROR_CODES,
  DOOR_REFUSAL,
  ERROR_CODES,
  EXIT_CODES,
  USER_ONLY_PROCEDURES,
  SKIP_REFUSAL,
} from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { fakeStudio, gen, seen, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { INSTRUCTIONS } from './mcp/instructions.ts';
import { ONART_TOOLS, TOOLS } from './mcp/server.ts';
import { testTool } from './mcp/testing/tool-context.ts';
import { apiChangeTool, apiReadTool } from './mcp/tools/api.ts';
import { runStudio } from './mcp/tools/studio.ts';
import { apiListCommand, procedureRows } from './api-command.ts';
import { groupsText } from './api-help.ts';
import { withHints } from './error-hints.ts';
import { commandReference, helpFor, subcommandsOf } from './help-render.ts';
import { rootText } from './help-root.ts';
import { buildProgram } from './program.ts';
import { procedureReference } from './skill-reference.ts';

import type { Command } from 'commander';

afterEach(stopFakeStudio);

/** An answer with the name it echoed turned into `<name>`, so two answers differ only by the name they were given. */
const nameless = (value: unknown, name: string): string =>
  JSON.stringify(value).replaceAll(name, '<name>');

const studio = () => fakeStudio(studioRoutes({}));

/** Each door gets `anonymous` and then a name nobody has; the two answers must be one answer. */
describe('the anonymous session’s prompt set is not there for an agent', () => {
  it('`onart prompts --workspace`: reading, setting and flipping answer as an unknown workspace', async () => {
    const url = await studio();
    for (const flags of [[], ['edit', '--text', 'x'], ['--route', 'edit=on']]) {
      const anonymous = await gen(['prompts', ...flags, '--workspace', 'anonymous'], {
        ONART_URL: url,
      });
      const nobody = await gen(['prompts', ...flags, '--workspace', 'nobody'], { ONART_URL: url });
      expect(anonymous.exitCode).toBe(nobody.exitCode);
      expect(anonymous.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
      expect(nameless(anonymous.json, 'anonymous')).toBe(nameless(nobody.json, 'nobody'));
    }
    expect(seen.map((call) => call.url).filter((path) => path?.includes('/settings/'))).toEqual([]);
  });

  it('the MCP studio action `prompts` answers the same', async () => {
    const { tool } = testTool(await studio());
    const anonymous = await runStudio(
      { action: 'prompts', workspace: 'anonymous', use: 'standard' },
      tool,
    );
    const nobody = await runStudio(
      { action: 'prompts', workspace: 'nobody', use: 'standard' },
      tool,
    );
    expect(anonymous).toMatchObject({ exitCode: 1, error: { code: 'NOT_FOUND' } });
    expect(nameless(anonymous, 'anonymous')).toBe(nameless(nobody, 'nobody'));
  });

  it('`onart api` reads and sets as an unknown key, and sends nothing', async () => {
    const url = await studio();
    const call = (procedure: string, input: unknown) =>
      gen(['api', procedure, '--input', JSON.stringify(input)], { ONART_URL: url });
    const read = (name: string) => call('settings.prompts', { workspace: name });
    const write = (name: string) =>
      call('settings.set', { prompts: { assign: { [name]: 'standard' } } });

    for (const [door, call] of [
      ['read', read],
      ['write', write],
    ] as const) {
      const anonymous = await call('anonymous');
      const nobody = await call('nobody');
      expect(anonymous.json, door).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(nameless(anonymous.json, 'anonymous')).toBe(nameless(nobody.json, 'nobody'));
      expect(anonymous.exitCode).toBe(nobody.exitCode);
    }
    expect(seen).toHaveLength(0);
  });

  it('the MCP api tools answer the same', async () => {
    const { tool } = testTool(await studio());
    const read = (workspace: string) =>
      apiReadTool.run({ procedure: 'settings.prompts', input: { workspace } }, tool);
    const write = (name: string) =>
      apiChangeTool.run(
        {
          procedure: 'settings.set',
          input: { prompts: { assign: { [name]: 'standard' } } },
        },
        tool,
      );
    for (const door of [read, write]) {
      const anonymous = await door('anonymous');
      const nobody = await door('nobody');
      expect(anonymous).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
      expect(nameless(anonymous, 'anonymous')).toBe(nameless(nobody, 'nobody'));
    }
    expect(seen).toHaveLength(0);
  });

  it('no procedure listing, schema or help an agent reads mentions the session', () => {
    expect(
      procedureRows().filter((row) => JSON.stringify(row).toLowerCase().includes('anonymous')),
    ).toEqual([]);
    expect(JSON.stringify(apiListCommand('nobody')).toLowerCase()).not.toContain('anonymous');
  });

  it('no help, tool description, instruction, reference or refusal an agent reads names the session', () => {
    const everyCommand = (command: Command): Command[] => [
      command,
      ...subcommandsOf(command).flatMap(everyCommand),
    ];
    const program = buildProgram(
      { env: {}, cwd: 'E:\\x', stdout: () => undefined, stderr: () => undefined },
      { done: () => undefined, plain: () => undefined, help: () => undefined },
    );
    const refusals = [...Object.values(ERROR_CODES), ...Object.values(CLI_ERROR_CODES)].flatMap(
      (code) =>
        [...Object.values(DOOR_REFUSAL), ...Object.values(SKIP_REFUSAL)].map((reason) => {
          const hinted = withHints(
            {
              exitCode: EXIT_CODES.invalidInput,
              error: { code, message: 'x', details: { reason } },
            },
            { argv: [], path: [], usage: undefined },
          );
          return [reason, hinted.error.details?.hint];
        }),
    );
    const texts = [
      rootText(''),
      groupsText(),
      commandReference(program),
      procedureReference(),
      INSTRUCTIONS,
      ...subcommandsOf(program).flatMap(everyCommand).map(helpFor),
      ...[...TOOLS, ...ONART_TOOLS].map((tool) =>
        JSON.stringify([tool.name, tool.title, tool.description, z.toJSONSchema(tool.input)]),
      ),
      // the refusals an agent is told, with their codes (the session's own procedures are unknown to an agent: it is never told their reason)
      ...Object.entries(USER_ONLY_PROCEDURES)
        .filter(([name]) => agentProcedure(name) !== undefined)
        .map(([, reason]) => reason),
      ...Object.values(DOOR_REFUSAL),
      ...Object.values(ERROR_CODES),
      ...Object.values(CLI_ERROR_CODES),
      JSON.stringify(refusals),
    ];
    expect(texts.length).toBeGreaterThan(150);
    expect(texts.filter((text) => /anonymous|incognito/i.test(text))).toEqual([]);
  });

  it('the session’s own procedures answer as procedures nobody has, on every door, and send nothing', async () => {
    const url = await studio();
    const { tool } = testTool(url);
    for (const name of ['start', 'status', 'end']) {
      const hidden = await gen(['api', `anonymous.${name}`], { ONART_URL: url });
      const nobody = await gen(['api', `nobody.${name}`], { ONART_URL: url });
      expect(hidden.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(nameless(hidden.json, 'anonymous')).toBe(nameless(nobody.json, 'nobody'));
      expect(hidden.exitCode).toBe(nobody.exitCode);
      const read = await apiReadTool.run({ procedure: `anonymous.${name}` }, tool);
      const none = await apiReadTool.run({ procedure: `nobody.${name}` }, tool);
      expect(nameless(read, 'anonymous')).toBe(nameless(none, 'nobody'));
    }
    const hidden = await gen(['api', '--list', 'anonymous'], {});
    const nobody = await gen(['api', '--list', 'nobody'], {});
    expect(nameless(hidden.json, 'anonymous')).toBe(nameless(nobody.json, 'nobody'));
    expect(seen).toHaveLength(0);
  });
});
