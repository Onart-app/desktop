import { h, toHandlers } from 'vue';

import CPageGroup from './c-page-group/index.vue';
import CPageRow from './c-page-row/index.vue';

import type { CatalogStats, HeadMark } from '../c-catalog-card/catalog-card-types.ts';
import type { Provider } from '@onart/contracts';
import type { Component, VNode } from 'vue';

/** One component of a page and what it is given: its props and its listeners (`update:modelValue`, `click`…). */
export interface PageCell {
  /** Stable among its siblings (the list's `key`). */
  key: string;
  is: Component;
  props?: Readonly<Record<string, unknown>>;
  on?: Readonly<Record<string, (...args: never[]) => void>>;
}

/** The head of a page: ← (not on the phone), the name, the end of the row. `action` is the page's one trailing button; `tabs` is a second line under the head. */
export interface PageHeadSpec {
  /** ← is `data-<testPrefix>-back` and `<testPrefix>-back`; the name is `<testPrefix>-detail-title`. */
  testPrefix: string;
  title: string;
  url?: string | undefined;
  stats?: CatalogStats | undefined;
  provider?: Provider | undefined;
  marks?: readonly HeadMark[] | undefined;
  phone?: boolean | undefined;
  action?: PageCell | undefined;
  tabs?: PageCell | undefined;
}

/**
 * A row of a page: `cells` (1 to 3 cells side by side, a vertical hairline between them), a `block` (any components, inset by the page; `pair` puts two in equal
 * columns that stack on a narrow panel) or a `group` (a title over its own rows).
 */
export type PageRowSpec =
  | { kind: 'cells'; key: string; cells: readonly PageCell[] }
  | { kind: 'block'; key: string; items: readonly PageCell[]; pair?: boolean }
  | { kind: 'group'; key: string; title: string; rows: readonly PageRowSpec[] };

/** A page as data: a pure view builds it, `<c-page :spec>` draws it. */
export interface PageSpec {
  head?: PageHeadSpec | undefined;
  rows: readonly PageRowSpec[];
}

/** One cell as a vnode: its component with its props and listeners. */
function renderCell(cell: PageCell): VNode {
  return h(cell.is, { key: cell.key, ...cell.props, ...toHandlers(cell.on ?? {}) });
}

/** The rows of a spec as vnodes of `c-page-row` and `c-page-group`, the same ones a template of `<c-page-row>` children makes. */
export function renderRows(rows: readonly PageRowSpec[]): VNode[] {
  return rows.map((row) => {
    if (row.kind === 'group') {
      return h(CPageGroup, { key: row.key, title: row.title }, () => renderRows(row.rows));
    }
    if (row.kind === 'cells') {
      const cells = Math.min(Math.max(row.cells.length, 1), 3) as 1 | 2 | 3;
      return h(CPageRow, { key: row.key, cells }, () => row.cells.map(renderCell));
    }
    return h(CPageRow, { key: row.key, pair: row.pair === true }, () => row.items.map(renderCell));
  });
}
