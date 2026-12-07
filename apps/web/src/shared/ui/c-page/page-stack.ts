import { Comment, Fragment, Text, h } from 'vue';

import CDivider from '../c-divider/index.vue';

import type { FunctionalComponent, VNode, VNodeArrayChildren } from 'vue';

declare module 'vue' {
  interface ComponentCustomOptions {
    /** Set by `c-page-row` and `c-page-group`: the page puts a hairline before such an item. */
    pageItem?: boolean;
  }
}

/** What a page's child is to the hairlines: a `row` (a `c-page-row` or `c-page-group`) or `free` (a block that brings its own look). */
export type PageItemKind = 'row' | 'free';

/**
 * Which items have a hairline above them: a row or group always, but the first item of a page with nothing above it; the first item under a head always (the head's
 * hairline); a free item never, so the parts of a block that stands on its own (a card, its facts, its status row) stay one block.
 */
export function linesBefore(kinds: readonly PageItemKind[], lead: boolean): boolean[] {
  return kinds.map((kind, at) => (at === 0 ? lead : kind === 'row'));
}

/** The vnodes under a slot's result, fragments opened, comments and blank text left out. */
function flattenSlot(children: VNodeArrayChildren | undefined): VNode[] {
  const out: VNode[] = [];
  for (const child of children ?? []) {
    if (Array.isArray(child)) {
      out.push(...flattenSlot(child));
    } else if (typeof child === 'object' && child !== null) {
      const node = child;
      if (node.type === Fragment) {
        out.push(...flattenSlot(node.children as VNodeArrayChildren));
      } else if (
        node.type !== Comment &&
        !(node.type === Text && typeof node.children === 'string' && node.children.trim() === '')
      ) {
        out.push(node);
      }
    }
  }
  return out;
}

const kindOf = (node: VNode): PageItemKind =>
  typeof node.type === 'object' && (node.type as { pageItem?: boolean }).pageItem === true
    ? 'row'
    : 'free';

/**
 * `<page-stack :lead="true" :nodes="…"><slot /></page-stack>` — the children of a page or a group with a full-width hairline (`c-divider`) before each
 * item that `linesBefore` says. The only place a hairline between rows is drawn, so a page cannot forget one or double it. `nodes` are the vnodes a
 * spec made; without them the default slot is the content. `lead` is true when something stands above the first item.
 */
export const PageStack: FunctionalComponent<{ lead?: boolean; nodes?: VNode[] | undefined }> = (
  props,
  { slots },
) => {
  const items = props.nodes ?? flattenSlot(slots.default?.());
  const lines = linesBefore(items.map(kindOf), props.lead === true);
  return items.flatMap((item, at) =>
    lines[at] === true ? [h(CDivider, { key: `line-${String(at)}` }), item] : [item],
  );
};
PageStack.props = ['lead', 'nodes'];
