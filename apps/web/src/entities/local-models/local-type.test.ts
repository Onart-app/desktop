import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { LOCAL_TYPE_ENTRIES, sectionTarget } from './local-type.ts';
import { useLocalTypeStore } from './stores.ts';

describe('where a section id leads', () => {
  it('reads an old catalog id as «Локальні моделі» at that type, and any other id as itself', () => {
    expect(sectionTarget('models')).toEqual({ section: 'local-models', type: 'models' });
    expect(sectionTarget('loras')).toEqual({ section: 'local-models', type: 'loras' });
    expect(sectionTarget('llm')).toEqual({ section: 'local-models', type: 'llm' });
    expect(sectionTarget('helpers')).toEqual({ section: 'local-models', type: 'helpers' });
    expect(sectionTarget('cutout')).toEqual({ section: 'local-models', type: 'cutout' });
    expect(sectionTarget('cloud')).toEqual({ section: 'cloud' });
    expect(sectionTarget('engine')).toEqual({ section: 'engine' });
  });
});

describe('the type select', () => {
  it('lists the two model types, a separator and the additional models (LoRA and the helper kinds)', () => {
    const rows = LOCAL_TYPE_ENTRIES.map((entry) =>
      typeof entry === 'string' ? entry : 'head' in entry ? `# ${entry.head}` : entry.label,
    );
    expect(rows).toEqual([
      w().common.sectionImageModels,
      w().common.sectionAssistant,
      'sep',
      'LoRA',
      w().common.upscale,
      w().common.restorer,
      w().common.cutout,
      w().common.previewDecoders,
    ]);
  });
});

describe('the type the tab shows', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('opens on the image models and keeps a pick', () => {
    const store = useLocalTypeStore();
    expect(store.type).toBe('models');
    store.pick('loras');
    expect(store.type).toBe('loras');
  });

  it('opens `helpers` on the helper kind shown last, the first when none was', () => {
    const store = useLocalTypeStore();
    store.pick('helpers');
    expect(store.type).toBe('upscaler');
    store.pick('cutout');
    store.pick('llm');
    store.pick('helpers');
    expect(store.type).toBe('upscaler');
    store.pick('preview-decoder');
    store.pick('helpers');
    expect(store.type).toBe('preview-decoder');
  });
});
