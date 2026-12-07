import { CA_CERT_PATH, DEFAULT_SERVER_PORT } from '@onart/contracts';
import { computed } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { copyWithToast } from '../../shared/ui/index.ts';
import { useSettings } from './queries.ts';

/**
 * The address rows of «Мережа» and the top bar's QR popover: the address the PC has now
 * (`networkInForce.phoneUrls`, also while the access is off, when it does not answer yet; what works, so a pick of the switch
 * shifts nothing; the first one is the home network's, there is no choice), its copy with a toast, and the PC's own address
 * with its copy and «Відкрити в браузері». The addresses of other devices are https (they come by the https door alone); the PC's own
 * is the loopback one over http, always. The studio's root (`rootFingerprint`, its download) is offered beside them.
 */
export function useAddress() {
  const settings = useSettings();
  const inForce = computed(() => settings.data.value?.networkInForce);
  const urls = computed(() => inForce.value?.phoneUrls ?? []);
  const address = computed(() => urls.value[0]);

  /** Copies the address in view and says whether it worked (an http page has no clipboard). */
  async function copyAddress(): Promise<void> {
    const url = address.value;
    if (url === undefined) {
      return;
    }
    await copyWithToast(url, w().web.entities.settings.copied.address);
  }

  /** The name the studio holds (`https://onart.local:<https port>`) for other devices, else undefined. */
  const nameUrl = computed(() => inForce.value?.nameUrl);

  const port = computed(
    () => inForce.value?.port ?? settings.data.value?.network.port ?? DEFAULT_SERVER_PORT,
  );

  /** The PC's own address: the loopback one on the studio's own port over plain http (the studio's name serves other devices, on https only). */
  const pcUrl = computed(() => `http://127.0.0.1:${String(port.value)}`);

  /** The SHA-256 fingerprint of the root a device installs, once the studio made it. */
  const rootFingerprint = computed(() => inForce.value?.rootFingerprint);

  /** Copies the root's fingerprint, with the same feedback as {@link copyAddress}. */
  async function copyFingerprint(): Promise<void> {
    if (rootFingerprint.value !== undefined) {
      await copyWithToast(rootFingerprint.value, w().web.entities.settings.copied.fingerprint);
    }
  }

  /** Saves the root as a file, from the address this page came from (the studio gives it out on both of its doors). */
  function downloadRoot(): void {
    const link = document.createElement('a');
    link.href = CA_CERT_PATH;
    link.download = 'onart-root.crt';
    link.click();
  }

  /** Copies the PC's own address, with the same feedback as {@link copyAddress}. */
  async function copyPc(): Promise<void> {
    await copyWithToast(pcUrl.value, w().web.entities.settings.copied.address);
  }

  /** Opens the PC's address in the browser: the shell sends a new window to the system browser, a tab opens a new tab. */
  function openPc(): void {
    window.open(pcUrl.value, '_blank', 'noopener');
  }

  return {
    nameUrl,
    pcUrl,
    address,
    copyAddress,
    copyPc,
    openPc,
    rootFingerprint,
    copyFingerprint,
    downloadRoot,
  };
}
