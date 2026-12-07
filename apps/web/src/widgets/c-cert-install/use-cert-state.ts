import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { certState, measureTrust, needsMeasure } from './cert-view.ts';

import type { CertTrust } from './cert-view.ts';

/**
 * The install notice's state for this page: another device over https is measured once when the page opens, and again whenever the page
 * comes back to the front while the root is not trusted (a person who installed it in Settings returns to this tab). The PC and a page
 * over plain http are never measured.
 */
export function useCertState() {
  const trust = ref<CertTrust | null>(null);
  const context = () => ({
    hostname: window.location.hostname,
    protocol: window.location.protocol,
    trust: trust.value,
  });
  const state = computed(() => certState(context()));
  let alive = true;

  async function measure(): Promise<void> {
    if (!needsMeasure(certState({ ...context(), trust: null }))) {
      return;
    }
    const answer = await measureTrust(
      'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    );
    if (alive) {
      trust.value = answer;
    }
  }

  function onVisible(): void {
    if (document.visibilityState === 'visible' && state.value !== 'trusted') {
      void measure();
    }
  }

  onMounted(() => {
    void measure();
    document.addEventListener('visibilitychange', onVisible);
  });
  onBeforeUnmount(() => {
    alive = false;
    document.removeEventListener('visibilitychange', onVisible);
  });

  return { state };
}
