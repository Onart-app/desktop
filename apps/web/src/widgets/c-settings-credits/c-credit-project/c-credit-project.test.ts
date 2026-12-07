import { w } from '../../../shared/i18n/index.ts';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { CTooltip } from '../../../shared/ui/index.ts';
import { byRole } from '../../../testing/by-role.ts';
import CCreditProject from './index.vue';

enableAutoUnmount(afterEach);

const REPO = 'https://github.com/example/onart';
const DONATE = 'https://donate.example/onart';

const block = (donateUrl: string) =>
  mount(CCreditProject, { props: { repoUrl: REPO, donateUrl }, attachTo: document.body });

describe('the project block', () => {
  it('with a donation address: the white link button opens it in a new tab, and the money line shows', () => {
    const wrapper = block(DONATE);
    const support = byRole(document.body, 'link', w().common.supportProject);
    expect(support?.getAttribute('href')).toBe(DONATE);
    expect(support?.getAttribute('target')).toBe('_blank');
    expect(support?.getAttribute('aria-disabled')).toBeNull();
    expect(byRole(document.body, 'button', w().common.supportProject)).toBeNull();
    expect(wrapper.find('[data-testid="credits-call"]').exists()).toBe(true);
    expect(wrapper.findComponent(CTooltip).props('text')).toBe('');
  });

  it('without one: the button is disabled and says why, opens nothing, and no money line shows', () => {
    const wrapper = block('');
    const support = byRole(document.body, 'button', w().common.supportProject);
    expect(support?.getAttribute('aria-disabled')).toBe('true');
    expect(support?.hasAttribute('href')).toBe(false);
    expect(byRole(document.body, 'link', w().common.supportProject)).toBeNull();
    expect(wrapper.findComponent(CTooltip).props('text')).toBe(w().common.noDonationService);
    expect(wrapper.find('[data-testid="credits-call"]').exists()).toBe(false);
  });
});
