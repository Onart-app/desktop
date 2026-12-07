/**
 * Whether `hostname` is this computer (`localhost`, `127.x.x.x`, `::1`): the studio is open in a tab or the
 * shell on its own PC, not from a phone over the network. Plain names and addresses only, no DNS.
 */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
}
