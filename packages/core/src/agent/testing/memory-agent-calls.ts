import type { AgentCallRepository } from '../application/ports.ts';
import type { AgentCall } from '@onart/contracts';

/** An in-memory {@link AgentCallRepository}: rows by `seq`, the way the SQLite table keeps them. */
export const makeMemoryAgentCalls = (): AgentCallRepository & { readonly rows: AgentCall[] } => {
  const rows: AgentCall[] = [];
  let seq = 0;
  return {
    rows,
    find: (id) => rows.find((row) => row.id === id),
    insert: (row) => {
      seq += 1;
      const inserted = { ...row, seq };
      rows.push(inserted);
      return inserted;
    },
    update: (row) => {
      const index = rows.findIndex((one) => one.id === row.id);
      if (index >= 0) {
        rows[index] = row;
      }
    },
    list: ({ before, limit }) =>
      rows
        .filter((row) => before === undefined || row.seq < before)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, limit),
    prune: ({ rows: keep, notBefore }) => {
      const newest = new Set(
        [...rows]
          .sort((a, b) => b.seq - a.seq)
          .slice(0, keep)
          .map((row) => row.seq),
      );
      const kept = rows.filter((row) => newest.has(row.seq) && row.startedAt >= notBefore);
      rows.splice(0, rows.length, ...kept);
    },
  };
};
