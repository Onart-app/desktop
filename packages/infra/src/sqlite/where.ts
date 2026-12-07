import type { SQLInputValue } from 'node:sqlite';

/** The `WHERE` clauses of one query and the parameters they bind, in order. */
export interface Where {
  /** Adds `column = ?` when `value` is given; nothing when it is not. */
  eq(column: string, value: SQLInputValue | undefined): void;
  /** Adds a clause with the parameters its `?` marks bind. */
  and(clause: string, ...params: SQLInputValue[]): void;
  /** The parameters to run the query with: those of the clauses, then `trailing` (a `LIMIT ?`, say). */
  bind(...trailing: SQLInputValue[]): SQLInputValue[];
  /** `WHERE a AND b`, or an empty string while there is no clause. */
  sql(): string;
}

/** An empty {@link Where}: the one way the repositories assemble an optional filter. */
export const makeWhere = (): Where => {
  const clauses: string[] = [];
  const params: SQLInputValue[] = [];
  return {
    bind: (...trailing) => [...params, ...trailing],
    eq: (column, value) => {
      if (value !== undefined) {
        clauses.push(`${column} = ?`);
        params.push(value);
      }
    },
    and: (clause, ...bound) => {
      clauses.push(clause);
      params.push(...bound);
    },
    sql: () => (clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`),
  };
};
