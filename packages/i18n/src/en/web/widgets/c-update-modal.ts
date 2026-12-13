import type { cUpdateModal as ukSibling } from '../../../uk/web/widgets/c-update-modal.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-update-modal`. */
export const cUpdateModal = {
  title: 'Update available',
  later: 'Later',
  published: (day: string): string => `out ${day}`,
  act: {
    preparing: 'Starting the update',
    waiting: (holds: string): string => `Waiting for this to finish: ${holds}`,
    downloading: 'Downloading the installer',
    verifying: 'Checking the installer',
    keeping: (running: string): string => `Keeping ${running} so you can go back`,
    copying: 'Saving copies of the database and settings',
    stopping: 'Installing: the app closes and opens again by itself',
    engine: (index: number, total: number): string =>
      total === 0
        ? 'Updating the local engine'
        : `Updating the local engine: step ${String(index)} of ${String(total)}`,
  },
} satisfies Words<typeof ukSibling>;
