import { computed, ref } from 'vue';

/** The models a server's or a service's page shows before «Ще N». */
const MODELS_SHOWN = 8;

/**
 * The first eight of a page's models and how many «Ще N» holds back; `all` set shows the rest in place. Call it in `setup`.
 */
export function useModelsShown<T>(models: () => readonly T[]) {
  const all = ref(false);
  return {
    all,
    listed: computed(() => (all.value ? models() : models().slice(0, MODELS_SHOWN))),
    more: computed(() => (all.value ? 0 : Math.max(0, models().length - MODELS_SHOWN))),
  };
}
