/** The address the tests run on: this PC. */
export const HOME_URL = 'http://localhost:3000/';

/**
 * Makes the page look as if it was opened from `where` (happy-dom's `setURL`): a bare host name (`'localhost'`, `'192.168.1.20'`) is
 * served on port 3000, a whole address is taken as it is. The PC itself or a phone on the network: the sections judge the device by it.
 */
export function setHost(where: string): void {
  const url = where.includes('://') ? where : `http://${where}:3000/`;
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url);
}
