import { describe, expect, it, vi } from 'vitest';

import { USER_PATH_MAX } from '../domain/path-entry.ts';
import { makeMemoryRegisteredFolder } from '../testing/memory-registered-folder.ts';
import { makeMemoryUserPath } from '../testing/memory-user-path.ts';

import { makeCommandRegistration } from './command-registration.ts';

const FOLDER = 'E:\\Studio\\.cache\\onart-cmd';
const MOVED_FROM = 'D:\\Old\\Onart\\cmd';

const build = (path: ReturnType<typeof makeMemoryUserPath>, recorded?: string) => {
  const writeLaunchers = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  const registered = makeMemoryRegisteredFolder(recorded);
  return {
    writeLaunchers,
    onError,
    registered,
    registration: makeCommandRegistration({
      path,
      folder: FOLDER,
      registered,
      writeLaunchers,
      onError,
    }),
  };
};

describe('makeCommandRegistration', () => {
  it('adds the folder to the PATH once and records it: the second start finds both and writes nothing', async () => {
    const path = makeMemoryUserPath('%USERPROFILE%\\bin;C:\\Tools');
    const { registration, writeLaunchers, registered } = build(path);
    expect(registration.state()).toBe('none');
    expect(await registration.register()).toBe('registered');
    expect(path.text).toBe(`${FOLDER};%USERPROFILE%\\bin;C:\\Tools`);
    expect(registered.folder).toBe(FOLDER);
    expect(await registration.register()).toBe('registered');
    expect(path.writes).toHaveLength(1);
    expect(registered.writes).toHaveLength(1);
    expect(writeLaunchers).toHaveBeenCalledTimes(2);
  });

  it('starts a PATH from nothing when the user has none', async () => {
    const path = makeMemoryUserPath();
    await build(path).registration.register();
    expect(path.text).toBe(FOLDER);
  });

  it('takes the entry of the folder registered before off the PATH when the install moved, in the same write, and records the new one', async () => {
    const path = makeMemoryUserPath(`C:\\Tools;${MOVED_FROM};C:\\Other`);
    const { registration, registered } = build(path, MOVED_FROM);
    expect(await registration.register()).toBe('registered');
    expect(path.text).toBe(`${FOLDER};C:\\Tools;C:\\Other`);
    expect(path.writes).toHaveLength(1);
    expect(registered.folder).toBe(FOLDER);
  });

  it('keeps the old folder recorded while the PATH could not be changed, so the next start tries again', async () => {
    const path = makeMemoryUserPath(`C:\\Tools;${MOVED_FROM}`);
    path.failure = new Error('no registry');
    const { registration, registered } = build(path, MOVED_FROM);
    expect(await registration.register()).toBe('failed');
    expect(registered.folder).toBe(MOVED_FROM);
    expect(registered.writes).toEqual([]);
  });

  it('fails without throwing when the registry cannot be read, and leaves the PATH alone', async () => {
    const path = makeMemoryUserPath('C:\\a');
    path.failure = new Error('no registry');
    const { registration, onError } = build(path);
    expect(await registration.register()).toBe('failed');
    expect(registration.state()).toBe('failed');
    expect(onError).toHaveBeenCalledOnce();
    expect(path.text).toBe('C:\\a');
  });

  it('fails and writes nothing when the entry would take the PATH over the limit', async () => {
    const long = `C:\\${'a'.repeat(USER_PATH_MAX - FOLDER.length - 3)}`;
    const path = makeMemoryUserPath(long);
    const { registration, onError } = build(path);
    expect(await registration.register()).toBe('failed');
    expect(onError).toHaveBeenCalledOnce();
    expect(path.text).toBe(long);
  });

  it('puts nothing on the PATH when the launchers cannot be written', async () => {
    const path = makeMemoryUserPath('C:\\a');
    const writeLaunchers = vi.fn(() => Promise.reject(new Error('disk full')));
    const registered = makeMemoryRegisteredFolder();
    const registration = makeCommandRegistration({
      path,
      folder: FOLDER,
      registered,
      writeLaunchers,
      onError: vi.fn(),
    });
    expect(await registration.register()).toBe('failed');
    expect(path.writes).toEqual([]);
    expect(registered.writes).toEqual([]);
  });
});
