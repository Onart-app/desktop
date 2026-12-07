import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useActStore, useFinishedStore, useNotificationStore } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { endDecision, folderLeftOfRefusal, unsavedOfRefusal } from './anonymous.ts';

import type { AnonymousSession } from '@onart/contracts';

const words = () => w().web.entities.workspace.anonymous;

/**
 * The question of an end (UI state, Pinia): how many pictures «Завершити сеанс? Усі N зображень буде видалено назавжди» names, or
 * null while none is asked. The question lives here so that one `c-anonymous-end`, the page's, draws it whichever control asked.
 */
export const useAnonymousQuestion = defineStore('anonymous-question', () => {
  const unsaved = ref<number | null>(null);
  return { unsaved };
});

/** Whether an anonymous session lives (`anonymous.status`), kept fresh by `workspace.changed`. */
export function useAnonymousStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.anonymous.status.queryOptions());
}

/**
 * The anonymous session's own lists: its action history, its finished jobs and its notifications live on its side while
 * it is folded, and when it ends, by this window's hand or another's, they go. Call it once, in the page.
 */
export function useSessionEnd(): void {
  const acts = useActStore();
  const finished = useFinishedStore();
  const notifications = useNotificationStore();
  const status = useAnonymousStatus();
  watch(
    () => status.data.value?.active,
    (active, was) => {
      if (was === true && active === false) {
        acts.dropSession();
        finished.dropSession();
        notifications.dropSession();
      }
    },
  );
}

/** What the acts on the anonymous session hand back to the session head and the head menu's «Анонімний сеанс» row. */
interface AnonymousActions {
  /** Starts the session, or enters the live one (idempotent); resolves it once its project is in the list, or `null` after a toast. */
  start: () => Promise<AnonymousSession | null>;
  /** Asks to end it: with frames not kept the one question opens, with none the session ends at once. */
  requestEnd: () => Promise<void>;
  /** The question said yes: ends it and deletes what is not kept. */
  confirmEnd: () => Promise<void>;
}

/**
 * The acts on the anonymous session with their words (only the user's hand ends it). The lists the acts
 * change are asked again at once (the events say the same later). An end whose answer is the refusal `unsaved` (frames came
 * in since the status was read) asks the question with the server's count. Call it in `setup`.
 */
export function useAnonymousSession(): AnonymousActions {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const question = useAnonymousQuestion();

  const refresh = () =>
    Promise.all(
      [orpc.workspaces.key(), orpc.projects.key(), orpc.anonymous.key(), orpc.frames.key()].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );

  async function start(): Promise<AnonymousSession | null> {
    try {
      const session = await client.anonymous.start();
      // the project must be in the list before the page opens it, or the page would not find it
      await refresh();
      return session;
    } catch {
      showToast({ text: words().startFailed, failed: true });
      return null;
    }
  }

  async function finish(discard: boolean): Promise<void> {
    try {
      await client.anonymous.end({ discard });
    } catch (error) {
      const unsaved = unsavedOfRefusal(error);
      if (unsaved !== null) {
        question.unsaved = unsaved;
        return;
      }
      if (!folderLeftOfRefusal(error)) {
        showToast({ text: words().endFailed, failed: true });
        return;
      }
      // the session is over, only its folder stayed: the lists change all the same
      showToast({ text: words().folderLeft, failed: true });
    }
    await refresh();
  }

  async function requestEnd(): Promise<void> {
    let decision;
    try {
      decision = endDecision(await client.anonymous.status());
    } catch {
      showToast({ text: words().endFailed, failed: true });
      return;
    }
    if (decision.kind === 'ask') {
      question.unsaved = decision.unsaved;
    } else if (decision.kind === 'end') {
      await finish(false);
    } else {
      await refresh();
    }
  }

  async function confirmEnd(): Promise<void> {
    question.unsaved = null;
    await finish(true);
  }

  return { start, requestEnd, confirmEnd };
}
