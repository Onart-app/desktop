import { describe, expect, it } from 'vitest';

import {
  AGENT_PLUMBING_PROCEDURES,
  ANY_HOST_PROCEDURES,
  USER_ONLY_PROCEDURES,
  PC_ONLY_PROCEDURES,
  agentRefusal,
  doorRefusal,
  isLoopbackHost,
  remoteDoorOf,
  RIGHT_PROCEDURES,
  needsWord,
} from './access.ts';
import { EFFECT_PROCEDURES, procedureEffect } from './procedure-effects.ts';
import { contractProcedures } from './api-procedures.ts';

describe('procedure access', () => {
  const all = contractProcedures().map((procedure) => procedure.name);
  const listedUnderRights = Object.values(RIGHT_PROCEDURES).flat();

  it('finds the contract procedures', () => {
    expect(all.length).toBeGreaterThan(40);
    expect(all).toContain('system.shutdown');
    expect(all).toContain('events');
  });

  it('puts every procedure under exactly one list: always the PC, one right, or any device', () => {
    const listed = [...PC_ONLY_PROCEDURES, ...listedUnderRights, ...ANY_HOST_PROCEDURES];
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...all].sort());
  });

  it('keeps what stops the studio, names a path or opens Explorer on the PC, whatever the rights say', () => {
    for (const name of [
      'system.shutdown',
      'system.switchDataFolder',
      'settings.dataFolderCheck',
      'gallery.move',
      'gallery.room',
      'frames.reveal',
      'frames.dragFile',
      'projects.relocate',
      'workspaces.setStorage',
      'loras.openFolder',
      'llm.openFolder',
      'models.openFolder',
      'helpers.openFolder',
      'settings.openFolder',
      // the MCP server's retry starts a process
      'agent.retry',
      'agent.report',
      'assets.import',
      'ui.command',
    ]) {
      expect(remoteDoorOf(name), name).toBe('pc');
    }
  });

  it('puts each right over its procedures, and each procedure of a right under it alone', () => {
    expect(remoteDoorOf('models.download')).toBe('models');
    expect(remoteDoorOf('loras.cancelDownload')).toBe('models');
    expect(remoteDoorOf('llm.deleteFile')).toBe('models');
    expect(remoteDoorOf('helpers.undoDelete')).toBe('models');
    expect(remoteDoorOf('system.startEngine')).toBe('engine');
    expect(remoteDoorOf('system.load')).toBe('engine');
    expect(remoteDoorOf('llm.restart')).toBe('engine');
    expect(remoteDoorOf('environment.install')).toBe('settings');
    expect(remoteDoorOf('settings.testLlm')).toBe('settings');
    expect(remoteDoorOf('frames.purge')).toBe('destroy');
    expect(remoteDoorOf('workspaces.delete')).toBe('destroy');
    for (const [right, names] of Object.entries(RIGHT_PROCEDURES)) {
      for (const name of names) {
        expect(remoteDoorOf(name, { history: {} }), name).toBe(right);
      }
    }
  });

  it('leaves reads open and puts every other call open to any device under generate', () => {
    for (const name of [
      'frames.list',
      'settings.get',
      'events',
      'jobs.get',
      'system.status',
      // browsing Hugging Face and the catalogs through the studio: a phone may look
      'loras.hubList',
      'models.catalog',
      'models.detail',
      'llm.hubList',
      'llm.installed',
      'llm.server',
      'agent.status',
      'agent.calls',
      'agent.skill',
    ]) {
      expect(remoteDoorOf(name), name).toBe('open');
    }
    for (const name of [
      'generate.submit',
      'jobs.cancel',
      'queue.clear',
      'memory.load',
      // bytes, not a path of the PC: a photo from the phone is its natural input
      'frames.import',
      'assets.upload',
      'projects.add',
      'anonymous.end',
    ]) {
      expect(remoteDoorOf(name), name).toBe('generate');
    }
  });

  it('keeps the network, the password, the rights and a path on the PC even in a settings.set a right would pass', () => {
    expect(remoteDoorOf('settings.set', { history: { depth: 30 } })).toBe('settings');
    expect(remoteDoorOf('settings.set', { llm: { temperature: 0.2 } })).toBe('settings');
    expect(remoteDoorOf('settings.set', { agent: { mcp: { enabled: true } } })).toBe('settings');
    for (const input of [
      { network: { lan: false } },
      { network: {} },
      { access: { passwordOn: false } },
      { remote: { rights: { destroy: true } } },
      { paths: { gallery: 'E:\\x' } },
      { agent: { mcp: { port: 9300 } } },
      { cloud: { agentsMaySpend: true } },
      { engine: { flags: ['--database-url', 'sqlite:///E:/x.db'] } },
      { history: { depth: 30 }, engine: { flags: [] } },
      { memory: { vramCapMb: 12_288 } },
      { memory: { ramCapMb: null } },
      { history: { depth: 30 }, remote: { rights: { models: true } } },
      null,
      undefined,
    ]) {
      expect(remoteDoorOf('settings.set', input), JSON.stringify(input)).toBe('pc');
    }
  });

  it('keeps a folder the caller names on the PC: projects.add with an outputRoot', () => {
    expect(remoteDoorOf('projects.add', { slug: 'x' })).toBe('generate');
    expect(remoteDoorOf('projects.add', { slug: 'x', outputRoot: 'E:\\x' })).toBe('pc');
  });

  it('opens nothing that no table lists', () => {
    expect(remoteDoorOf('nothing.here')).toBe('pc');
  });
});

describe("the agents' table", () => {
  const all = contractProcedures().map((procedure) => procedure.name);

  it('gives every procedure one effect, and every user-only row a procedure', () => {
    expect([...EFFECT_PROCEDURES].sort()).toEqual([...all].sort());
    expect(procedureEffect('frames.purge')).toBe('destroy');
    expect(Object.keys(USER_ONLY_PROCEDURES).filter((name) => !all.includes(name))).toEqual([]);
    expect(AGENT_PLUMBING_PROCEDURES.filter((name) => !(name in USER_ONLY_PROCEDURES))).toEqual([]);
  });

  it("closes to an agent the anonymous session, the drag file, the doors its tools call themselves, the window's own answers, the emptying of the trashes and the data folder's switch, and nothing else", () => {
    expect(Object.keys(USER_ONLY_PROCEDURES).sort()).toEqual(
      [
        'agent.report',
        'anonymous.end',
        'anonymous.start',
        'anonymous.status',
        'events',
        'frames.dragFile',
        'storage.emptyTrash',
        'storage.removeBuild',
        'system.switchDataFolder',
        'ui.log',
        'ui.reply',
      ].sort(),
    );
    expect(agentRefusal('ui.reply', { id: 'x', done: true })).toBeDefined();
    expect(agentRefusal('ui.command', { command: { kind: 'state' } })).toBeUndefined();
    expect(doorRefusal('anonymous.status', undefined)).toContain("the user's");
    expect(doorRefusal('events', undefined)).toBeDefined();
    // the doors call these two themselves: the server lets them through, the generic door does not
    expect(agentRefusal('events', undefined)).toBeUndefined();
    expect(agentRefusal('agent.report', { outcome: 'INTERNAL' })).toBeUndefined();
    expect(agentRefusal('anonymous.end', { discard: true })).toBeDefined();
    expect(agentRefusal('frames.dragFile', { id: 'frm_0000000000' })).toBeDefined();
  });

  it('refuses an agent the pick of a helper model (the settings key), and lets it set any other section', () => {
    expect(agentRefusal('settings.set', { helpers: { upscaler: '4x_Good.pth' } })).toContain(
      "the user's",
    );
    expect(agentRefusal('settings.set', { helpers: { degrid: 'on' } })).toBeDefined();
    expect(agentRefusal('settings.set', { previews: { decoder: 'taef1_decoder.pth' } })).toContain(
      "the user's",
    );
    expect(agentRefusal('settings.set', { previews: { sharp: true } })).toBeUndefined();
    expect(agentRefusal('settings.set', { llm: {} })).toBeUndefined();
  });

  it('refuses an agent the period of the trash: setting it arms the deletion of trashed frames for good', () => {
    expect(agentRefusal('settings.set', { storage: { trashAfterDays: 7 } })).toContain(
      "the user's",
    );
  });

  it("refuses an agent the cloud section: a provider key is a secret and the spending switch is the user's money", () => {
    expect(agentRefusal('settings.set', { cloud: { agentsMaySpend: true } })).toContain(
      "the user's",
    );
    expect(agentRefusal('settings.set', { cloud: { keys: { fal: 'k' } } })).toContain("the user's");
  });

  it('opens the rest: settings of every section, the stop of the studio, a frame in Explorer', () => {
    for (const section of ['access', 'network', 'agent', 'paths', 'llm']) {
      expect(agentRefusal('settings.set', { [section]: {} }), section).toBeUndefined();
    }
    expect(agentRefusal('system.shutdown', undefined)).toBeUndefined();
    expect(agentRefusal('frames.reveal', { id: 'frm_0000000000' })).toBeUndefined();
    expect(procedureEffect('system.shutdown')).toBe('change');
    expect(procedureEffect('jobs.cancel')).toBe('change');
  });

  it('refuses a forced stop to an agent: it stops the studio over work the user has open', () => {
    expect(agentRefusal('system.shutdown', { force: true })).toContain('force');
  });

  it('asks the word for each act with no way back, and for a purge of a project but not its trash', () => {
    const destroying = EFFECT_PROCEDURES.filter((name) => procedureEffect(name) === 'destroy');
    // the two that ask no word are closed to an agent altogether (`USER_ONLY_PROCEDURES`)
    expect(destroying.filter((name) => !needsWord(name, { purge: true }))).toEqual([
      'anonymous.end',
      'storage.emptyTrash',
      'storage.removeBuild',
    ]);
    expect(needsWord('gallery.move', { to: 'E:\\Gallery' })).toBe(true);
    expect(needsWord('projects.delete', { id: 'prj_0000000000' })).toBe(false);
    expect(needsWord('projects.delete', { id: 'prj_0000000000', ifEmpty: true })).toBe(false);
    expect(needsWord('projects.delete', { id: 'prj_0000000000', purge: true })).toBe(true);
    expect(needsWord('projects.undelete', { id: 'prj_0000000000' })).toBe(false);
    expect(needsWord('frames.trash', { ids: ['frm_0000000000'] })).toBe(false);
  });

  it('asks the word for a settings import and for a settings file that carries the keys, not for one that does not', () => {
    expect(needsWord('transfer.importSettings', { file: 'E:\\Move\\Onart-settings.zip' })).toBe(
      true,
    );
    expect(needsWord('transfer.exportSettings', { secrets: true })).toBe(true);
    expect(needsWord('transfer.exportSettings', { secrets: false })).toBe(false);
    expect(needsWord('transfer.exportSettings', {})).toBe(false);
  });
});

describe('isLoopbackHost', () => {
  it.each(['127.0.0.1', '127.0.0.1:9240', 'localhost:9240', 'LOCALHOST', '[::1]:9240'])(
    '%s is loopback',
    (host) => {
      expect(isLoopbackHost(host)).toBe(true);
    },
  );

  it.each([
    '',
    'pc.tailnet.ts.net',
    'pc.tailnet.ts.net:9240',
    '192.168.1.5:9240',
    'localhost.evil.com',
  ])('%j is not', (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});
