import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { MaybeRefOrGetter } from 'vue';

/**
 * Every model file and where it stands (`models.files` with no input: the models with a file on disk or queued, and the post-processing).
 * It refetches on window focus, so a damaged copy the user moved away shows as missing without a reload, and it is never trusted fresh:
 * `app/event-cache.ts` patches the queue's progress into it from `models.download` events and invalidates it when a file ends. The first
 * answer reads every model root for the files (by name and size) and can take a while, so a caller that does not show it yet (the catalog tab) passes `enabled` false.
 */
export function useModelFiles(enabled: MaybeRefOrGetter<boolean> = true) {
  const { orpc } = useStudioApi();
  return useQuery({
    ...orpc.models.files.queryOptions(),
    staleTime: 0,
    refetchOnWindowFocus: true,
    enabled: computed(() => toValue(enabled)),
  });
}

/**
 * The files of the named models whatever their state (`models.files` `{ models }`: a catalog card's «Файли»); the same overlay patches
 * and refetches as {@link useModelFiles} reach it, since the listing's key holds the input.
 */
export function useModelFilesOf(models: MaybeRefOrGetter<readonly string[]>) {
  const { orpc } = useStudioApi();
  return useQuery({
    ...orpc.models.files.queryOptions({
      input: computed(() => ({ models: [...toValue(models)] })),
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}
