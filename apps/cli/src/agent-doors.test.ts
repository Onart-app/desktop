import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { agentProcedures, GENERIC_DOOR_PROCEDURES, USER_ONLY_PROCEDURES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

/** The sources of the doors: every `.ts` of this package but the tests and their harnesses. */
const doorSources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'testing' ? [] : doorSources(path);
    }
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [readFileSync(path, 'utf8')] : [];
  });

/** Whether `source` calls the procedure `name` by its own name: `client.group.proc(…)` or the dotted name as a string. */
const callsByName = (source: string, name: string): boolean => {
  const [group = '', proc = ''] = name.split('.');
  return new RegExp(String.raw`\.${group}\s*\.\s*${proc}\b|['"\x60]${group}\.${proc}['"\x60]`).test(
    source,
  );
};

/**
 * Whether `source` calls some procedure of `group` by a computed name (`client.queue[action]`, a template `queue.${action}`): it
 * cannot say which, so every procedure of the group counts as carried by it.
 */
const callsGroupByComputedName = (source: string, group: string): boolean =>
  new RegExp(String.raw`client\.${group}\[|\x60${group}\.\$\{`).test(source);

/**
 * What is wrong with the doors: an agent procedure that neither the commands and tools call nor the table lists, a row for a
 * procedure the contract does not have, and a row for a procedure that now has a door of its own.
 */
function doorGaps(
  procedures: readonly string[],
  source: string,
  table: Readonly<Record<string, string>>,
): string[] {
  const gaps: string[] = [];
  for (const name of procedures) {
    const group = name.split('.')[0] ?? name;
    const own = callsByName(source, name);
    const listed = Object.hasOwn(table, name);
    if (!own && !listed && !callsGroupByComputedName(source, group)) {
      gaps.push(
        `${name} has no door: add an \`onart\` command that calls it (skill add-rig-command) or a row with the reason in GENERIC_DOOR_PROCEDURES (packages/contracts/src/agent-doors.ts)`,
      );
    }
    if (own && listed) {
      gaps.push(
        `${name} has a door of its own now: delete its row from GENERIC_DOOR_PROCEDURES (packages/contracts/src/agent-doors.ts)`,
      );
    }
  }
  for (const name of Object.keys(table)) {
    if (!procedures.includes(name)) {
      gaps.push(
        `GENERIC_DOOR_PROCEDURES lists ${name}, which is no procedure an agent may call: delete the row`,
      );
    }
  }
  return gaps;
}

describe('the agents’ doors', () => {
  it('gives every procedure an agent may call its own door, or a row with the reason for the generic one', () => {
    const procedures = agentProcedures()
      .map((procedure) => procedure.name)
      .filter((name) => !Object.hasOwn(USER_ONLY_PROCEDURES, name));
    const source = doorSources(join(import.meta.dirname)).join('\n');
    expect(doorGaps(procedures, source, GENERIC_DOOR_PROCEDURES)).toEqual([]);
  });

  describe('refuses a gap, naming the procedure and the table', () => {
    const table = { 'loras.openFolder': 'a window control' };

    it('a new procedure with no command and no row', () => {
      const gaps = doorGaps(
        ['frames.list', 'frames.shuffle', 'loras.openFolder'],
        'client.frames.list(input)',
        table,
      );
      expect(gaps).toEqual([expect.stringContaining('frames.shuffle has no door') as string]);
      expect(gaps.join()).toContain('GENERIC_DOOR_PROCEDURES');
      expect(gaps.join()).toContain('add-rig-command');
    });

    it('a row whose procedure has gained a command', () => {
      const gaps = doorGaps(['loras.openFolder'], 'client.loras.openFolder({}, options)', table);
      expect(gaps).toEqual([
        expect.stringContaining('loras.openFolder has a door of its own') as string,
      ]);
    });

    it('a row for a procedure that is gone', () => {
      expect(doorGaps([], '', table)).toEqual([
        expect.stringContaining('lists loras.openFolder, which is no procedure') as string,
      ]);
    });

    it('accepts a group called by a computed name for every procedure of the group', () => {
      expect(doorGaps(['queue.pause', 'queue.resume'], 'client.queue[action](input)', {})).toEqual(
        [],
      );
    });
  });
});
