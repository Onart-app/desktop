import { computed } from 'vue';

import { useHelper } from '../../entities/llm/index.ts';
import { helperOutOf, useMemoryStatus } from '../../entities/memory/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { usePanelMemoryModels } from './panel-memory.ts';

import type { LlmServerStatus, MemoryPart } from '@onart/contracts';
import type { ComputedRef } from 'vue';

/** The words of the «Асистент» cell this module reads: why it has nothing to pick, whether it was never set up, why its start is not ready. */
interface CellWords {
  empty: string | null;
  notSetUp: boolean;
  reason: string | null;
}

/**
 * Why a call to the assistant would fail before it is sent: it was never set up or has no connection (`unset`), its start failed
 * (`failed`), it has no model or no engine to run (`no-model`, `no-engine`), or it is out of memory under a type that loads by hand
 * (`absent`). `text` says it in the assistant's own words and `failed` marks a cause the user cannot answer with one press (the bell keeps it).
 */
export interface AssistantGap {
  kind: 'unset' | 'failed' | 'no-model' | 'no-engine' | 'absent';
  text: string;
  failed: boolean;
}

/** What {@link assistantGapOf} reads: the cell's words, the studio's server status and the memory's row of the assistant. */
export interface AssistantFacts {
  cell: CellWords | null;
  server: LlmServerStatus | undefined;
  part: MemoryPart | undefined;
}

/**
 * The «Асистент» cell's cause as a sentence: «Асистент не налаштовано», or the cell's short state led by the assistant's name
 * («Асистент: немає зʼєднання з сервером»).
 */
export function missingWord(cell: Pick<CellWords, 'empty' | 'notSetUp'>): string | null {
  const { empty } = cell;
  if (empty === null) {
    return null;
  }
  return cell.notSetUp
    ? empty
    : `${w().common.assistant}: ${empty.charAt(0).toLowerCase()}${empty.slice(1)}`;
}

/**
 * Why the assistant cannot answer now, or null when a call may go (or nothing is known yet: a reading that has not arrived never stops
 * a call). The causes are the ones the studio would refuse with, read from what the panel already holds, so no request goes that is sure to
 * fail: a setup the cell calls missing, a start that failed, no model or no engine, a part out of memory under a manual type.
 */
export function assistantGapOf({ cell, server, part }: AssistantFacts): AssistantGap | null {
  const words = w().web.features.compose.helper;
  const missing = cell === null ? null : missingWord(cell);
  if (missing !== null) {
    return { kind: 'unset', text: missing, failed: false };
  }
  if (server?.source === 'studio') {
    if (server.state === 'failed') {
      return { kind: 'failed', text: cell?.reason ?? words.failed, failed: true };
    }
    if (server.state === 'no-model') {
      return { kind: 'no-model', text: words.noModel, failed: false };
    }
    if (server.state === 'no-engine') {
      return { kind: 'no-engine', text: words.noEngine, failed: true };
    }
  }
  return helperOutOf(part) ? { kind: 'absent', text: words.notLoaded, failed: false } : null;
}

/** The assistant's gap as the panel reads it now (the settings, the server and the memory's reading), for the presses that would call it. */
export function useAssistantGap(): ComputedRef<AssistantGap | null> {
  const helper = useHelper();
  const memory = useMemoryStatus(
    computed<number | false>(() => false),
    usePanelMemoryModels(),
  );
  return computed(() =>
    helper.saved.value === null
      ? null
      : assistantGapOf({
          cell: helper.cell.value,
          server: helper.server.data.value,
          part: memory.data.value?.parts.find((part) => part.role === 'llm'),
        }),
  );
}
