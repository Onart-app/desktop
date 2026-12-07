// The local-models entity: the kinds of model «Локальні моделі» holds (the image models, the LoRAs, the assistant's and the three helper kinds), the type
// the tab shows and the select that chooses it, and where an old section id leads.

export { CLOUD_SECTION, isHelperType, LOCAL_SECTION, sectionTarget } from './local-type.ts';
export type { SectionTarget } from './local-type.ts';
export { useLocalTypeStore } from './stores.ts';
export { default as CLocalTypeHead } from './c-local-type-head/index.vue';
export { default as CLocalTypeSelect } from './c-local-type-select/index.vue';
