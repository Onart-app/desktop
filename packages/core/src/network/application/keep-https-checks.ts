import { HTTPS_CHECK_LIMIT } from '@onart/contracts';

import type { HttpsCheckEntry, HttpsCheckReport } from '@onart/contracts';
import type { Clock } from '../../system/index.ts';

/** The check runs the devices posted: in memory, the newest {@link HTTPS_CHECK_LIMIT} of them. */
export interface HttpsChecks {
  /** Keeps one run, stamped with the time, the device's address and whether the `Secure` cookie came back with it. */
  record(report: HttpsCheckReport, from: string, cookieSentBack: boolean): HttpsCheckEntry;
  /** The runs kept, newest first. */
  list(): readonly HttpsCheckEntry[];
}

/** Builds the keeper of the check runs; the runs go with the process (the studio's log holds each as it arrives). */
export const keepHttpsChecks = ({ clock }: { clock: Clock }): HttpsChecks => {
  const entries: HttpsCheckEntry[] = [];
  return {
    record: (report, from, cookieSentBack) => {
      const entry: HttpsCheckEntry = {
        ...report,
        at: clock.now().toISOString(),
        from,
        cookieSentBack,
      };
      entries.unshift(entry);
      entries.length = Math.min(entries.length, HTTPS_CHECK_LIMIT);
      return entry;
    },
    list: () => entries,
  };
};
