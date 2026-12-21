/**
 * Pure helpers for the in-app updater: download progress and the text shown to
 * the user. The Tauri updater plugin does the network, signature and install work.
 */

/** Same shape as the updater plugin's DownloadEvent, kept here so core has no Tauri import. */
export type DownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export interface DownloadProgress {
  downloaded: number;
  /** Null when the server sent no Content-Length. */
  total: number | null;
  isFinished: boolean;
}

/** Release notes longer than this are cut so the dialog stays readable. */
export const MAX_NOTES_CHARS = 2000;
/**
 * The release body (and so latest.json's notes) ends with install help for the
 * GitHub page; text from this marker on is not shown in the app.
 */
export const INSTALL_HELP_MARKER = '<!-- install -->';
const BYTES_PER_MB = 1024 * 1024;

export const NO_PROGRESS: DownloadProgress = { downloaded: 0, total: null, isFinished: false };

export function nextProgress(progress: DownloadProgress, e: DownloadEvent): DownloadProgress {
  switch (e.event) {
    case 'Started': {
      const length = e.data.contentLength;
      return { downloaded: 0, total: length && length > 0 ? length : null, isFinished: false };
    }
    case 'Progress':
      return { ...progress, downloaded: progress.downloaded + e.data.chunkLength };
    case 'Finished':
      return { ...progress, isFinished: true };
  }
}

/** Percent only when the size is known; never shows 100% before the download really finished. */
export function progressText(progress: DownloadProgress): string {
  if (progress.isFinished) return 'Update downloaded';
  if (progress.total === null) return `Downloading update… ${(progress.downloaded / BYTES_PER_MB).toFixed(1)} MB`;
  const percent = Math.min(99, Math.floor((progress.downloaded / progress.total) * 100));
  return `Downloading update… ${percent}%`;
}

export function updateMessage(currentVersion: string, nextVersion: string, notes: string | undefined): string {
  const head = `Pictus ${nextVersion} is available. You have ${currentVersion}.`;
  const text = (notes ?? '').split(INSTALL_HELP_MARKER)[0].trim();
  if (!text) return head;
  const shown = text.length > MAX_NOTES_CHARS ? `${text.slice(0, MAX_NOTES_CHARS).trimEnd()}…` : text;
  return `${head}\n\nWhat's new:\n${shown}`;
}
