import { w } from '../../shared/i18n/index.ts';
import { frameFileUrl } from '../../shared/lib/index.ts';

import type { ExportFormat } from '../../shared/lib/index.ts';
import type { Frame } from '@onart/contracts';

/** How a save ended: written through the dialog, handed to the browser's downloads, or abandoned. */
export type SaveOutcome = 'saved' | 'downloaded' | 'cancelled';

/** The part of a File System Access file handle the save needs. */
interface SaveHandle {
  name: string;
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

/** The File System Access API's save dialog (`window.showSaveFilePicker`), where the browser has it. */
export type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<SaveHandle>;

/** What `saveFrameAs` reaches the browser through; tests pass fakes. */
export interface SaveDeps {
  picker: SavePicker | undefined;
  fetch: (url: string) => Promise<Pick<Response, 'ok' | 'status' | 'blob'>>;
  /** Starts a download of `url` named `name` (an `<a download>` click). */
  download: (url: string, name: string) => void;
}

/** One file type of the save dialog. */
interface SaveType {
  format: ExportFormat;
  description: string;
  mime: string;
  extensions: string[];
}

/** The save dialog's file types, in the order it lists them; the first is what an unknown name saves as. */
const types = (): readonly SaveType[] => [
  {
    format: 'png',
    description: w().web.widgets.cPreview.pngWithMeta,
    mime: 'image/png',
    extensions: ['.png'],
  },
  { format: 'jpeg', description: 'JPEG', mime: 'image/jpeg', extensions: ['.jpg', '.jpeg'] },
  { format: 'webp', description: 'WebP', mime: 'image/webp', extensions: ['.webp'] },
];

/** The format a file name asks for by its extension; `fallback` (PNG unless told) for any other. */
export function formatOfName(name: string, fallback: ExportFormat = 'png'): ExportFormat {
  const lower = name.toLowerCase();
  return (
    types().find((type) => type.extensions.some((ext) => lower.endsWith(ext)))?.format ?? fallback
  );
}

/** What `saveFrameAs` needs of a frame; `origin` tells an uploaded picture (kept as it came) from a generated PNG. */
export type SavableFrame = Pick<Frame, 'id' | 'files'> & { origin?: Frame['origin'] };

/**
 * The dialog's file types for `frame`, the first being the default. A generated frame is a PNG with the studio's
 * metadata. An uploaded picture has no metadata to carry: plain «PNG», and the format it is stored in comes first
 * (the save gives the user's own file back unless they pick another type).
 */
function typesFor(frame: SavableFrame): readonly SaveType[] {
  if (frame.origin !== 'imported') {
    return types();
  }
  const stored = formatOfName(frame.files.image.win);
  const plain = types().map((type) =>
    type.format === 'png' ? { ...type, description: 'PNG' } : type,
  );
  return [
    ...plain.filter((type) => type.format === stored),
    ...plain.filter((type) => type.format !== stored),
  ];
}

const baseName = (frame: Pick<Frame, 'files'>): string => {
  const path = frame.files.image.win;
  return path.slice(path.lastIndexOf('\\') + 1).replace(/\.[^.]+$/, '');
};

/** The browser's own save dialog and downloads. */
function browserSaveDeps(): SaveDeps {
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  return {
    picker: picker?.bind(window),
    fetch: (url) => fetch(url),
    download: (url, name) => {
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
    },
  };
}

/**
 * «Зберегти як…»: a real save dialog over the frame's file, in the format the user picks
 * by file type or extension (PNG with the studio's metadata, JPEG, WebP — encoded by
 * `GET /files/<id>?format=…&download=1`). Where the browser has no File System Access API the
 * PNG goes to its downloads through a link. An uploaded picture (`origin: 'imported'`) is offered in the format it is
 * stored in, as plain «PNG» when that is PNG. Closing the dialog is `cancelled`, not an error.
 * Call it straight from the click: the dialog needs the user's gesture.
 * @throws {Error} when the studio does not serve the file.
 */
export async function saveFrameAs(
  frame: SavableFrame,
  deps: SaveDeps = browserSaveDeps(),
): Promise<SaveOutcome> {
  const base = baseName(frame);
  const types = typesFor(frame);
  const [primary] = types;
  const first = primary ?? { format: 'png' as const, extensions: ['.png'] };
  const extension = first.extensions[0] ?? '.png';
  if (deps.picker === undefined) {
    deps.download(
      frameFileUrl(frame.id, { format: first.format, download: true }),
      `${base}${extension}`,
    );
    return 'downloaded';
  }
  let handle: SaveHandle;
  try {
    handle = await deps.picker({
      suggestedName: `${base}${extension}`,
      types: types.map((type) => ({
        description: type.description,
        accept: { [type.mime]: type.extensions },
      })),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return 'cancelled';
    }
    throw error;
  }
  const response = await deps.fetch(
    frameFileUrl(frame.id, { format: formatOfName(handle.name, first.format), download: true }),
  );
  if (!response.ok) {
    throw new Error(`The studio answered ${String(response.status)} for the frame's file`);
  }
  const writable = await handle.createWritable();
  await writable.write(await response.blob());
  await writable.close();
  return 'saved';
}
