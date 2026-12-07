import { describe, expect, it } from 'vitest';

import { ARCHS_BUILD, engineRuns, llamaEngineOf, notAssistantOf } from './engine-archs.ts';

describe('engineRuns', () => {
  it('marks a name the literal lacks, unless the running build is newer than the literal', () => {
    expect(engineRuns('gemma4')).toBe(true);
    expect(engineRuns('brand-new-arch')).toBe(false);
    expect(engineRuns('brand-new-arch', ARCHS_BUILD)).toBe(false);
    expect(engineRuns('brand-new-arch', ARCHS_BUILD + 1)).toBe(true);
    expect(engineRuns(undefined)).toBe(true);
  });

  it('marks a name the running build is older than: it was added after that build, though the literal lists it', () => {
    expect(engineRuns('kolibri1', 11620)).toBe(false); // listed at b11900, absent at b11620
    expect(engineRuns('kolibri1', 11621)).toBe(true); // the build may be past its arrival: nothing is claimed
    expect(engineRuns('kolibri1', ARCHS_BUILD)).toBe(true);
    expect(engineRuns('kolibri1')).toBe(true); // a build that was not read judges nothing
    expect(engineRuns('gemma4', 11620)).toBe(true); // a name older than the dated ones
  });
});

describe('notAssistantOf', () => {
  it('says an embedding or speech architecture does not chat, by the header where it speaks and by the name otherwise', () => {
    expect(notAssistantOf({ architecture: 'bert' })).toBe('embedding');
    expect(notAssistantOf({ architecture: 'qwen3', poolingType: 3 })).toBe('embedding');
    expect(notAssistantOf({ architecture: 'qwen3tts' })).toBe('speech');
  });

  it('judges nothing it has not read, and nothing that chats', () => {
    expect(notAssistantOf(undefined)).toBeUndefined();
    expect(notAssistantOf({ architecture: 'qwen35', poolingType: 0 })).toBeUndefined();
    expect(notAssistantOf({ architecture: 'gemma4' })).toBeUndefined();
  });
});

describe('llamaEngineOf', () => {
  it('reads no exe as not supplied, a build older than the pinned one as an update, and a build that was not read or no pin as none', () => {
    expect(llamaEngineOf(false, undefined, ARCHS_BUILD)).toEqual({
      state: 'not-supplied',
      pinned: ARCHS_BUILD,
    });
    expect(llamaEngineOf(true, ARCHS_BUILD - 1, ARCHS_BUILD)).toEqual({
      state: 'supplied',
      build: ARCHS_BUILD - 1,
      update: true,
      pinned: ARCHS_BUILD,
    });
    expect(llamaEngineOf(true, ARCHS_BUILD, ARCHS_BUILD)).toMatchObject({ update: false });
    expect(llamaEngineOf(true, ARCHS_BUILD + 1, ARCHS_BUILD)).toMatchObject({ update: false });
    expect(llamaEngineOf(true, undefined, ARCHS_BUILD)).toMatchObject({ update: false });
    expect(llamaEngineOf(true, ARCHS_BUILD - 1)).toEqual({
      state: 'supplied',
      build: ARCHS_BUILD - 1,
      update: false,
    });
  });
});
