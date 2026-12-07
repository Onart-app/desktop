import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RIGHT_DEFAULT, RIGHT_MAX, RIGHT_MIN, useShellStore } from './shell-store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  localStorage.clear();
});

describe('the shell store', () => {
  it('keeps the right width inside its limits', () => {
    const shell = useShellStore();

    shell.setRightWidth(10_000);
    expect(shell.rightWidth).toBe(RIGHT_MAX);
    shell.setRightWidth(0);
    expect(shell.rightWidth).toBe(RIGHT_MIN);
    shell.setRightWidth(450.4);
    expect(shell.rightWidth).toBe(450);
  });

  it('toggles the projects panel on a desktop and a tablet alike, and leaves the right panel alone', () => {
    const shell = useShellStore();

    for (const layout of ['desktop', 'tablet'] as const) {
      shell.toggleLeft(layout);
      expect(shell.left).toBe(false);
      shell.toggleLeft(layout);
      expect(shell.left).toBe(true);
    }
    expect(shell.rightWidth).toBe(RIGHT_DEFAULT);
  });

  it('uses the left toggle for the drawer on a phone, and not for the panel', () => {
    const shell = useShellStore();

    shell.toggleLeft('phone');
    expect(shell.drawer).toBe(true);
    expect(shell.left).toBe(true);
    shell.toggleLeft('phone');
    expect(shell.drawer).toBe(false);
  });

  it('collapses the left panel on a compact first visit only', () => {
    const shell = useShellStore();

    shell.start(true);
    expect(shell.left).toBe(false);
    shell.left = true;
    shell.start(true);
    expect(shell.left).toBe(true);
  });

  it('does not remember the compact default as the user’s choice, and gives the panel back when the page widens', async () => {
    const shell = useShellStore();

    shell.start(true);
    shell.setRightWidth(500);
    await Promise.resolve();
    expect(JSON.parse(localStorage.getItem('onart.shell') ?? '{}')).toEqual({ rightWidth: 500 });

    shell.follow(false);
    expect(shell.left).toBe(true);
    shell.follow(true);
    expect(shell.left).toBe(false);
    await Promise.resolve();
    expect(JSON.parse(localStorage.getItem('onart.shell') ?? '{}')).toEqual({ rightWidth: 500 });
  });

  it('keeps a panel the user opened or closed when the page widens, and remembers it', async () => {
    const shell = useShellStore();

    shell.start(true);
    await Promise.resolve();
    shell.toggleLeft('desktop');
    await Promise.resolve();
    expect(shell.left).toBe(true);
    shell.follow(false);
    shell.follow(true);
    expect(shell.left).toBe(true);
    expect(JSON.parse(localStorage.getItem('onart.shell') ?? '{}')).toMatchObject({ left: true });
  });

  it('remembers the layout, and ignores what it cannot read', async () => {
    const shell = useShellStore();
    shell.left = false;
    shell.setRightWidth(500);
    await Promise.resolve();

    setActivePinia(createPinia());
    const again = useShellStore();
    expect(again.left).toBe(false);
    expect(again.rightWidth).toBe(500);

    localStorage.setItem('onart.shell', '{"left":"yes","rightWidth":1}');
    setActivePinia(createPinia());
    const broken = useShellStore();
    expect(broken.left).toBe(true);
    expect(broken.rightWidth).toBe(RIGHT_MIN);

    localStorage.setItem('onart.shell', 'not json');
    setActivePinia(createPinia());
    expect(useShellStore().rightWidth).toBe(RIGHT_DEFAULT);
  });

  it('ignores a saved `right`: an old hidden right panel must not hide anything now', async () => {
    localStorage.setItem('onart.shell', '{"left":true,"right":false,"rightWidth":500}');
    setActivePinia(createPinia());
    const shell = useShellStore();

    expect('right' in shell).toBe(false);
    expect(shell.rightWidth).toBe(500);
    shell.left = false;
    await Promise.resolve();
    expect(JSON.parse(localStorage.getItem('onart.shell') ?? '{}')).toEqual({
      left: false,
      rightWidth: 500,
    });
  });

  it('does not collapse the left panel on a compact start when the user chose to keep it open', () => {
    localStorage.setItem('onart.shell', '{"left":true}');
    setActivePinia(createPinia());
    const shell = useShellStore();

    shell.start(true);

    expect(shell.left).toBe(true);
  });
});
