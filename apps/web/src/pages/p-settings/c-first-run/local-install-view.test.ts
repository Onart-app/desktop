import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { formatGb, formatWholeGb, freeRoomLabel } from '../../../shared/lib/index.ts';
import { footerView, localInstallView, shortRoom } from './local-install-view.ts';

import type { FolderFacts, LocalInstallFacts, PartFact, PartState } from './local-install-view.ts';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const words = () => w().web.pages.pSettings.firstRun;

const part = (id: PartFact['id'], bytes: number, state: PartState = 'missing'): PartFact => ({
  id,
  name: id,
  bytes,
  state,
  fraction: 0,
});

/** The four parts all missing on a card that fits, with room on one drive. */
const FACTS: LocalInstallFacts = {
  parts: [
    part('comfy', 4 * GB),
    part('llama', GB / 2),
    part('image', 16 * GB),
    part('assistant', 3 * GB),
  ],
  gpu: { name: 'GPU', memoryMb: 24_576 },
  tier: 'good',
  thresholdMb: 8192,
  engineDisk: { drive: 'E:', freeMb: 500_000 },
  modelsDisk: { drive: 'E:', freeMb: 500_000 },
  folder: null,
};
const withStates = (...states: PartState[]): LocalInstallFacts => ({
  ...FACTS,
  parts: FACTS.parts.map((one, at) => ({ ...one, state: states[at] ?? one.state })),
});

describe('localInstallView', () => {
  it('sums only what is still to fetch, in the install button', () => {
    expect(localInstallView(FACTS).install?.label).toBe(words().install(formatGb(23.5 * GB)));
    const some = localInstallView(withStates('installed', 'running', 'queued'));
    expect(some.install?.label).toBe(words().install(formatGb(3 * GB)));
    expect(some.started).toBe(true);
  });

  it('a screen with some parts here and the rest still missing has not started: the install stays and sums the rest', () => {
    const some = localInstallView(withStates('installed'));
    expect(some.started).toBe(false);
    expect(some.install?.label).toBe(words().install(formatGb(19.5 * GB)));
    expect(footerView(1, some, false)).toMatchObject({ skip: true, primary: { kind: 'install' } });
  });

  it('offers no install once every part is here', () => {
    const done = localInstallView(withStates('installed', 'installed', 'installed', 'installed'));
    expect(done.install).toBeNull();
    expect(done.started).toBe(true);
  });

  it('shows a running part as what is fetched of what is to be, and a failed one in words of its own', () => {
    const view = localInstallView({
      ...FACTS,
      parts: [{ ...part('comfy', 4 * GB, 'running'), fraction: 0.5 }, part('llama', GB, 'failed')],
    });
    expect(view.parts[0]?.figure).toBe(words().of(formatGb(2 * GB), formatGb(4 * GB)));
    expect(view.parts[1]?.figure).toBeNull();
    expect(view.parts[1]?.line).toBe(w().web.entities.environment.installFailed);
  });

  it('says a card the fit rule does not fit with the rule’s own threshold, and stands the install quiet', () => {
    const view = localInstallView({ ...FACTS, tier: 'none' });
    expect(view.warning).toBe(words().noFit(formatWholeGb(8)));
    expect(view.gpu).toBeNull();
    expect(view.install?.quiet).toBe(true);
    expect(localInstallView(FACTS).install?.quiet).toBe(false);
  });

  it('names the card and its memory for a card that fits', () => {
    expect(localInstallView(FACTS).gpu).toEqual(['GPU', '24GB']);
  });
});

describe('localInstallView: the folder row', () => {
  const folder = (own: Partial<FolderFacts> = {}): FolderFacts => ({
    path: 'D:\\Studio\\local',
    free: 186 * GB,
    refused: null,
    picking: false,
    canPick: true,
    ...own,
  });
  const withFolder = (own: Partial<FolderFacts> = {}, facts = FACTS): LocalInstallFacts => ({
    ...facts,
    folder: folder(own),
  });
  const t = () => words().folder;

  it('shows the folder in force with the room on its drive and a change the install does not wait for', () => {
    const view = localInstallView(withFolder());
    expect(view.folder).toEqual({
      name: t().name,
      path: 'D:\\Studio\\local',
      free: freeRoomLabel(186 * GB),
      refusal: null,
      pick: { busy: false, reason: undefined },
    });
    expect(view.install?.disabled).toBe(false);
  });

  it('draws no row while the studio has not said which folder the engines and the models lie in', () => {
    expect(localInstallView(FACTS).folder).toBeNull();
  });

  it('a pick that is being judged breathes and gives no reason; on the phone or in a browser tab the row has no button', () => {
    expect(localInstallView(withFolder({ picking: true })).folder?.pick).toEqual({
      busy: true,
      reason: undefined,
    });
    expect(localInstallView(withFolder({ canPick: false })).folder?.pick).toBeNull();
  });

  it('a folder in force with no room for what is left says what is needed there and disables the install', () => {
    const view = localInstallView(
      withFolder(
        { free: 100 * MB },
        {
          ...FACTS,
          engineDisk: { drive: 'E:', freeMb: 100 },
          modelsDisk: { drive: 'E:', freeMb: 100 },
        },
      ),
    );
    expect(view.folder?.refusal).toBe(t().noRoom(formatGb(23.5 * GB)));
    expect(view.install?.disabled).toBe(true);
  });

  it.each([
    [{ kind: 'room' }, t().noRoom(formatGb(23.5 * GB))],
    [{ kind: 'write' }, t().readOnly],
    [{ kind: 'long' }, t().tooLong],
    [{ kind: 'rule', line: 'the folder rules say no' }, 'the folder rules say no'],
  ] as const)(
    'a refused pick stays in the row with its cause and disables the install: %j',
    (problem, line) => {
      const view = localInstallView(
        withFolder({ path: 'F:\\Pick', free: 12 * GB, refused: problem }),
      );
      expect(view.folder).toMatchObject({ path: 'F:\\Pick', refusal: line });
      expect(view.install?.disabled).toBe(true);
    },
  );

  it('refuses the change with the reason while a part is on its way, or once one is installed, and a part on its way wins', () => {
    const reason = (...states: PartState[]) =>
      localInstallView(withFolder({}, withStates(...states))).folder?.pick?.reason;
    expect(reason('queued')).toBe(t().busy);
    expect(reason('installed', 'running')).toBe(t().busy);
    expect(reason('installed')).toBe(t().holds);
    expect(reason('missing')).toBeUndefined();
  });
});

describe('shortRoom', () => {
  it('adds the engines and the models up when they share a drive, and judges each drive alone when they do not', () => {
    const together = shortRoom(
      FACTS.parts,
      { drive: 'E:', freeMb: 20 * 1024 },
      { drive: 'E:', freeMb: 20 * 1024 },
    );
    expect(together).toEqual({ need: 23.5 * GB, free: 20 * GB });
    const apart = shortRoom(
      FACTS.parts,
      { drive: 'E:', freeMb: 20 * 1024 },
      { drive: 'F:', freeMb: 20 * 1024 },
    );
    expect(apart, 'the engines (4.5GB) and the models (19GB) each fit their own drive').toBeNull();
    const small = shortRoom(
      FACTS.parts,
      { drive: 'E:', freeMb: 20 * 1024 },
      { drive: 'F:', freeMb: 10 * 1024 },
    );
    expect(small).toEqual({ need: 19 * GB, free: 10 * GB });
  });

  it('judges nothing for a drive that was not read', () => {
    expect(shortRoom(FACTS.parts, null, null)).toBeNull();
  });
});

describe('footerView', () => {
  const fits = localInstallView(FACTS);
  const none = localInstallView({ ...FACTS, tier: 'none' });
  const started = localInstallView(withStates('running'));

  it('the first screen not started: the install is the primary and the skip stands beside it', () => {
    expect(footerView(1, fits, false)).toMatchObject({
      skip: true,
      back: false,
      primary: { kind: 'install', disabled: false },
    });
  });

  it('the first screen on a card that does not fit: «Далі» is the primary, the install quiet, no skip', () => {
    expect(footerView(1, none, false)).toMatchObject({
      skip: false,
      quietInstall: none.install?.label,
      primary: { kind: 'next' },
    });
  });

  it('the first screen started or on a short drive', () => {
    expect(footerView(1, started, false)).toMatchObject({ skip: false, primary: { kind: 'next' } });
    const short = localInstallView({
      ...FACTS,
      engineDisk: { drive: 'E:', freeMb: 1 },
      modelsDisk: null,
    });
    expect(footerView(1, short, false).primary).toMatchObject({ kind: 'install', disabled: true });
    expect(footerView(1, short, false).skip).toBe(true);
  });

  it('the servers screen: only the skip until something is connected, then «Далі»', () => {
    expect(footerView(2, fits, false)).toMatchObject({ back: true, skip: true, primary: null });
    expect(footerView(2, fits, true)).toMatchObject({ skip: false, primary: { kind: 'next' } });
  });

  it('the agents screen ends the window', () => {
    expect(footerView(3, fits, false)).toMatchObject({ skip: false, primary: { kind: 'done' } });
  });
});
