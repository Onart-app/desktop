import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, buildBridge } from './bridge.ts';
import { studioOrigin } from './guards.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { words } from './speech.ts';
import { fakeShell } from './testing/fakes.ts';

const ORIGIN = studioOrigin(9240);
const PAGE = `${ORIGIN}/app/`;

describe('pickFile', () => {
  it('opens the open-file dialog for a zip, answers the chosen file and nothing for a stranger or a refused caller', async () => {
    const fake = fakeShell();
    registerBridgeHandlers(fake.ports, () => ORIGIN);
    const { ipc, dialogs } = fake;
    dialogs.files = ['E:\\Move\\Onart-settings.zip'];
    expect(await ipc.invoke(BRIDGE_CHANNELS.pickFile, PAGE, 'transfer', 'E:\\Move')).toBe(
      'E:\\Move\\Onart-settings.zip',
    );
    const titles = words().dataFolderBox;
    expect(dialogs.pickedFiles).toEqual([
      {
        title: titles.fileTitles.transfer,
        filter: { name: titles.zipFiles, extensions: ['zip'] },
        defaultPath: 'E:\\Move',
      },
    ]);
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.pickFile, 'https://evil.example/', 'transfer'),
    ).toBeNull();
    expect(await ipc.invoke(BRIDGE_CHANNELS.pickFile, PAGE, 'C:\\Windows')).toBeNull();
    expect(dialogs.pickedFiles).toHaveLength(1);
    dialogs.files = [];
    expect(await ipc.invoke(BRIDGE_CHANNELS.pickFile, PAGE, 'transfer')).toBeNull();
    dialogs.pickFails = true;
    expect(await ipc.invoke(BRIDGE_CHANNELS.pickFile, PAGE, 'transfer')).toBeNull();
  });

  it('sends the start folder over the channel only when the page gave one', async () => {
    const sent: unknown[][] = [];
    const bridge = buildBridge({
      invoke: (channel, ...args) => {
        sent.push([channel, ...args]);
        return Promise.resolve(null);
      },
    });
    await bridge.pickFile('transfer');
    await bridge.pickFile('transfer', 'E:\\Move');
    expect(sent).toEqual([
      [BRIDGE_CHANNELS.pickFile, 'transfer'],
      [BRIDGE_CHANNELS.pickFile, 'transfer', 'E:\\Move'],
    ]);
  });
});
