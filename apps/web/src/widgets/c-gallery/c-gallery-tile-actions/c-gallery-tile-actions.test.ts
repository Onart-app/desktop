import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import CGalleryTileActions from './index.vue';

afterEach(() => {
  document.body.replaceChildren();
});

// a wrapper left mounted would patch the cleared body later (an unhandled «insertBefore of null» under load)
enableAutoUnmount(afterEach);

const buttons = (canPurge: boolean): (string | undefined)[] =>
  mount(CGalleryTileActions, {
    props: { canPurge },
    attachTo: document.body,
  })
    .findAll('button')
    .map((button) => button.attributes('data-testid'));

describe('a trash tile’s quick actions', () => {
  it('are «Відновити» alone where the device may not delete for good', () => {
    expect(buttons(false)).toEqual(['tile-restore']);
  });

  it('add the red «Видалити назавжди» where it may', () => {
    expect(buttons(true)).toEqual(['tile-restore', 'tile-purge']);
  });
});
