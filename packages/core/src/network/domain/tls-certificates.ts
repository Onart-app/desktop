/** The studio's root certificate as other devices install it: public, nothing secret in it. */
export interface TlsRoot {
  /** The certificate, PEM. */
  readonly certPem: string;
  /** SHA-256 of its DER, hex pairs joined by colons, upper case: what a person compares on a device. */
  readonly fingerprint: string;
  readonly notAfter: Date;
}

/** The certificate the https listener presents, with its key: it goes to the listener and nowhere else. */
export interface TlsLeaf {
  readonly certPem: string;
  /** The private key, PEM: never in an answer, an event or a log. */
  readonly keyPem: string;
  /** The names it carries (addresses and DNS names), sorted. */
  readonly names: readonly string[];
  readonly notAfter: Date;
}
