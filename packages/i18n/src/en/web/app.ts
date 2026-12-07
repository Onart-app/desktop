import type { app as ukSibling } from '../../uk/web/app.ts';
import type { Words } from '../../words.ts';

/** The English words of `web/app`: the shell's field menu, the watches that speak off screen, the reload offer. */
export const app = {
  textMenu: {
    cut: 'Cut',
    paste: 'Paste',
  },
  galleryMoved: 'Gallery moved',
  galleryMoveFailed: 'The move failed',
  noteLeft: (author: string): string => `${author} left a note`,
  modelsDownloaded: 'Models downloaded',
  loraDownloaded: 'LoRA downloaded',
  llmDownloaded: 'Model downloaded',
  newVersion: 'A new version of the interface is available',
  reload: 'Reload',
} satisfies Words<typeof ukSibling>;
