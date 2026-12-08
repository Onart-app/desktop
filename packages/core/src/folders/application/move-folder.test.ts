import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import {
  ENGINE_NEW,
  ENGINE_OLD,
  LLAMA_NEW,
  LLAMA_OLD,
  NEW,
  OLD,
  world,
} from '../testing/move-world.ts';

import type { MoveJournalEntry } from './ports.ts';

describe('folders.move', () => {
  it('copies the models, checks them, switches live and deletes the old copies', async () => {
    const t = world();
    const first = await t.folders.move({ kind: 'models', to: NEW });
    expect(first).toMatchObject({ state: 'moving', kind: 'models', phase: 'copying', files: 3 });
    await settle();

    expect(t.folders.status()).toMatchObject({
      state: 'done',
      kind: 'models',
      files: 3,
      stayed: 0,
    });
    expect(t.files.read(`${NEW}\\checkpoints\\a.safetensors`)).toBe('weights-a');
    expect(t.files.disk.size).toBe(5); // the three copies and the two llama files beside the engine; no old model file is left
    expect(t.files.read(`${OLD}\\readme.txt`)).toBeUndefined();
    expect(t.files.made).toEqual([NEW]); // the new models folder is made, and marked, before the first copy
    expect(t.state.models).toBe(NEW);
    // the copies exist before the switch, the switch before the deletes
    expect(t.calls).toEqual(['hold', 'switch', 'release']);
    expect(t.journal.phases).toEqual(['filling', 'switched']);
    expect(t.journal.entry).toBeUndefined();
    expect(t.events().map((e) => (e.data as { phase?: string }).phase ?? 'end')).toEqual([
      'checking',
      'copying',
      'switching',
      'clearing',
      'end',
    ]);
  });

  it('keeps a source whose copy does not match and says what stayed', async () => {
    const t = world();
    // the copy at the target is damaged after the check that let the move on, before the clear
    t.state.onSwitch = () => {
      t.files.put(`${NEW}\\loras\\b.safetensors`, 'damaged');
    };
    await t.folders.move({ kind: 'models', to: NEW });
    await settle();

    expect(t.folders.status()).toMatchObject({ state: 'done', stayed: 1 });
    expect(t.files.read(`${OLD}\\loras\\b.safetensors`)).toBe('weights-b!');
    expect(t.files.read(`${OLD}\\checkpoints\\a.safetensors`)).toBeUndefined();
  });

  it('fails a copy that breaks, switches nothing and leaves every source', async () => {
    const t = world();
    t.files.failOn = 'loras';
    await t.folders.move({ kind: 'models', to: NEW });
    await settle();

    expect(t.folders.status()).toMatchObject({
      state: 'failed',
      cause: 'copy',
      copied: 1,
      stayed: 3,
    });
    expect(t.state.models).toBe(OLD);
    expect(t.calls).not.toContain('switch');
    expect(t.disk.removed).toEqual([]);
    expect(t.journal.entry).toBeUndefined();
  });

  it('refuses while the kind is in use, and lets one move run at a time across kinds', async () => {
    const t = world();
    t.state.busy = 'a job runs';
    await expect(t.folders.move({ kind: 'models', to: NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    t.state.busy = undefined;
    let open!: () => void;
    t.state.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const running = t.folders.move({ kind: 'models', to: NEW });
    await expect(t.folders.move({ kind: 'engine', to: ENGINE_NEW })).rejects.toMatchObject({
      details: { reason: 'running' },
    });
    open();
    await running;
    await settle();
    t.state.galleryMoving = true;
    await expect(t.folders.move({ kind: 'engine', to: ENGINE_NEW })).rejects.toMatchObject({
      details: { reason: 'running' },
    });
  });

  it('refuses a new folder that lies in the folder it leaves or holds it, before anything is held', async () => {
    const t = world();
    await expect(t.folders.move({ kind: 'models', to: `${OLD}\\new` })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'to', reason: 'inside', what: 'models' },
    });
    t.state.models = 'E:\\Store\\Models';
    await expect(t.folders.move({ kind: 'models', to: 'E:\\Store' })).rejects.toMatchObject({
      details: { key: 'to', reason: 'holds', what: 'models' },
    });
    expect(t.calls).toEqual([]);
  });

  it('moves only the folder in force: a from that names another folder is refused and nothing is touched', async () => {
    const t = world();
    await expect(
      t.folders.move({ kind: 'models', from: 'C:\\Comfy\\models', to: NEW }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'from', reason: 'not-in-force' },
    });
    t.state.models = undefined;
    await expect(t.folders.move({ kind: 'models', from: OLD, to: NEW })).rejects.toMatchObject({
      details: { key: 'from', reason: 'none' },
    });
    expect(t.calls).toEqual([]);
    expect(t.files.written).toEqual([]);
  });

  it('stops before the switch when cancelled, and leaves the old folder in force', async () => {
    const t = world();
    let open!: () => void;
    t.state.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const starting = t.folders.move({ kind: 'models', to: NEW });
    const refused = expect(starting).rejects.toMatchObject({ code: 'CANCELLED' });
    t.folders.cancel();
    open();
    await refused;

    expect(t.folders.status()).toEqual({ state: 'idle' });
    expect(t.calls).toEqual(['hold', 'release']);
    expect(t.state.models).toBe(OLD);
    expect(t.files.read(`${OLD}\\readme.txt`)).toBe('notes');
    expect(t.journal.entry).toBeUndefined();
  });

  it('rebuilds the engine at the target instead of copying, and clears the old home by its list', async () => {
    const t = world();
    const first = await t.folders.move({ kind: 'engine', to: ENGINE_NEW });
    expect(first).toMatchObject({ phase: 'rebuilding', bytes: 4_000 });
    await settle();

    expect(t.calls).toEqual([
      'hold',
      `rebuild ${ENGINE_NEW}`,
      'switch',
      `clear ${ENGINE_OLD}`,
      'release',
    ]);
    expect(t.files.written).toEqual([]);
    expect(t.folders.status()).toMatchObject({ state: 'done', kind: 'engine', stayed: 2 });
  });

  it('refuses a move of a folder that holds nothing of ours, and leaves no trace of it', async () => {
    const t = world();
    t.state.models = 'E:\\Empty';
    await expect(t.folders.move({ kind: 'models', to: NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'nothing-to-move' },
    });
    expect(t.calls).toEqual([]);
    expect(t.journal.phases).toEqual([]);
    expect(t.events()).toEqual([]);
    expect(t.folders.status()).toEqual({ state: 'idle' });
    expect(t.state.models).toBe('E:\\Empty');
  });

  it('refuses the engine move when the old home holds no engine and nothing beside it, and rebuilds nothing', async () => {
    const t = world();
    t.state.engineHeld = false;
    await expect(t.folders.move({ kind: 'engine', to: ENGINE_NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'nothing-to-move' },
    });
    expect(t.calls).toEqual([]);
  });

  it('carries only llama.cpp when the old home holds no engine: no rebuild at the target', async () => {
    const t = world();
    t.state.engineHeld = false;
    t.state.llama = true;
    const first = await t.folders.move({ kind: 'engine', to: ENGINE_NEW });
    expect(first).toMatchObject({ phase: 'copying', files: 2, bytes: 10 });
    await settle();

    expect(t.calls.some((call) => call.startsWith('rebuild'))).toBe(false);
    expect(t.folders.status()).toMatchObject({ state: 'done', kind: 'engine' });
    expect(t.files.read(`${LLAMA_NEW}\\llama-server.exe`)).toBe('server');
  });

  it('refuses the engine of a folder the studio does not own: nothing copied, nothing cleared', async () => {
    const t = world();
    t.state.notOwned = "the engine folder is another checkout's";
    await expect(t.folders.move({ kind: 'engine', to: ENGINE_NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-owned' },
    });
    expect(t.calls).toEqual([]);
    expect(t.files.written).toEqual([]);
    expect(t.journal.entry).toBeUndefined();
  });

  it('moves the llama folder with the engine: copied and checked, cleared by its own files, a file it did not copy stays', async () => {
    const t = world();
    t.state.llama = true;
    t.state.onSwitch = () => {
      t.files.put(`${LLAMA_OLD}\\mine.txt`, 'his own file');
    };
    const first = await t.folders.move({ kind: 'engine', to: ENGINE_NEW });
    expect(first).toMatchObject({ files: 2 });
    await settle();

    expect(t.files.read(`${LLAMA_NEW}\\llama-server.exe`)).toBe('server');
    expect(t.files.read(`${LLAMA_NEW}\\ggml.dll`)).toBe('ggml');
    expect(t.files.read(`${LLAMA_OLD}\\llama-server.exe`)).toBeUndefined();
    expect(t.files.read(`${LLAMA_OLD}\\mine.txt`)).toBe('his own file');
    expect(t.folders.status()).toMatchObject({ state: 'done', kind: 'engine', stayed: 3 });
  });

  it('keeps the old llama files when its copy breaks: nothing switches', async () => {
    const t = world();
    t.state.llama = true;
    t.files.failOn = 'ggml';
    await t.folders.move({ kind: 'engine', to: ENGINE_NEW });
    await settle();

    expect(t.folders.status()).toMatchObject({ state: 'failed', cause: 'copy' });
    expect(t.calls).not.toContain('switch');
    expect(t.files.read(`${LLAMA_OLD}\\ggml.dll`)).toBe('ggml');
    expect(t.files.read(`${LLAMA_OLD}\\llama-server.exe`)).toBe('server');
  });
});

describe('folders.guard', () => {
  it('refuses a writer of the folder while its move runs, and lets the others and the next one through', async () => {
    const t = world();
    expect(t.folders.guard('models', () => 'ok')).toBe('ok');
    let open!: () => void;
    t.state.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const running = t.folders.move({ kind: 'models', to: NEW });
    expect(() => t.folders.guard('models', () => 'ok')).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'moving' } }) as Error,
    );
    expect(t.folders.guard('engine', () => 'ok')).toBe('ok');
    open();
    await running;
    await settle();
    expect(t.folders.guard('models', () => 'ok')).toBe('ok');
  });
});

describe('folders.move: the journal at a restart', () => {
  const entry = (phase: MoveJournalEntry['phase']): MoveJournalEntry => ({
    kind: 'models',
    from: OLD,
    to: NEW,
    phase,
  });

  it('before the switch the old folder stays in force and its files stay', async () => {
    const t = world({ journal: entry('filling') });
    t.files.put(`${NEW}\\readme.txt`, 'notes');
    await t.folders.resume();

    expect(t.journal.entry).toBeUndefined();
    expect(t.state.models).toBe(OLD);
    expect(t.files.read(`${OLD}\\readme.txt`)).toBe('notes');
  });

  it('after the switch the clear goes on, and only files whose copy matched go', async () => {
    const t = world({ journal: entry('switched') });
    t.state.models = NEW;
    t.files.put(`${NEW}\\checkpoints\\a.safetensors`, 'weights-a');
    t.files.put(`${NEW}\\readme.txt`, 'notes');
    await t.folders.resume();

    expect(t.files.read(`${OLD}\\checkpoints\\a.safetensors`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\readme.txt`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\loras\\b.safetensors`)).toBe('weights-b!'); // never copied: it stays
    expect(t.journal.entry).toBeUndefined();
  });

  it('refuses a new move while the clear it resumes runs, so its end cannot erase the new journal', async () => {
    const t = world({ journal: entry('switched') });
    t.state.models = NEW;
    const resuming = t.folders.resume();
    await expect(t.folders.move({ kind: 'models', to: 'G:\\Models' })).rejects.toMatchObject({
      details: { reason: 'running' },
    });
    expect(t.folders.running()).toBe(true);
    await resuming;
    expect(t.folders.running()).toBe(false);
  });

  it('hands the gallery its own entry to end, and clears nothing itself', async () => {
    const left: MoveJournalEntry = {
      kind: 'gallery',
      from: 'E:\\G',
      to: 'F:\\G',
      phase: 'switched',
    };
    const t = world({ journal: left });
    await t.folders.resume();

    expect(t.galleryResumed).toEqual([left]);
    expect(t.disk.removed).toEqual([]);
  });

  it('a stop between the switch and the journal word counts as switched', async () => {
    const t = world({ journal: entry('filling') });
    t.state.models = NEW;
    t.files.put(`${NEW}\\readme.txt`, 'notes');
    await t.folders.resume();

    expect(t.files.read(`${OLD}\\readme.txt`)).toBeUndefined();
  });
});
