import { describe, expect, it } from 'vitest';
import {
  INSTALL_HELP_MARKER,
  MAX_NOTES_CHARS,
  NO_PROGRESS,
  nextProgress,
  progressText,
  updateMessage,
  type DownloadEvent,
} from '../src/lib/core/update';

function run(events: DownloadEvent[]) {
  return events.reduce(nextProgress, NO_PROGRESS);
}

describe('update download progress', () => {
  it('shows the percent of a known size', () => {
    const p = run([
      { event: 'Started', data: { contentLength: 200 } },
      { event: 'Progress', data: { chunkLength: 50 } },
      { event: 'Progress', data: { chunkLength: 35 } },
    ]);
    expect(progressText(p)).toBe('Downloading update… 42%');
  });

  it('never shows 100% before the download finished', () => {
    const p = run([
      { event: 'Started', data: { contentLength: 100 } },
      { event: 'Progress', data: { chunkLength: 100 } },
    ]);
    expect(progressText(p)).toBe('Downloading update… 99%');
    expect(progressText(nextProgress(p, { event: 'Finished' }))).toBe('Update downloaded');
  });

  it('shows megabytes when the size is unknown or zero', () => {
    const unknown = run([
      { event: 'Started', data: {} },
      { event: 'Progress', data: { chunkLength: 3 * 1024 * 1024 } },
    ]);
    expect(progressText(unknown)).toBe('Downloading update… 3.0 MB');
    const zero = run([{ event: 'Started', data: { contentLength: 0 } }]);
    expect(progressText(zero)).toBe('Downloading update… 0.0 MB');
  });

  it('starts from zero when a download restarts', () => {
    const p = run([
      { event: 'Started', data: { contentLength: 10 } },
      { event: 'Progress', data: { chunkLength: 8 } },
      { event: 'Started', data: { contentLength: 10 } },
    ]);
    expect(p.downloaded).toBe(0);
  });
});

describe('update message', () => {
  it('names both versions and the notes', () => {
    expect(updateMessage('0.1.0', '0.2.0', '- Faster export')).toBe(
      "Pictus 0.2.0 is available. You have 0.1.0.\n\nWhat's new:\n- Faster export",
    );
  });

  it('leaves out empty or missing notes', () => {
    expect(updateMessage('0.1.0', '0.2.0', undefined)).toBe('Pictus 0.2.0 is available. You have 0.1.0.');
    expect(updateMessage('0.1.0', '0.2.0', '  \n')).toBe('Pictus 0.2.0 is available. You have 0.1.0.');
  });

  it('drops the install help meant for the GitHub page', () => {
    const body = `- Faster export\n\n${INSTALL_HELP_MARKER}\n---\nDownload setup.exe below`;
    expect(updateMessage('0.1.0', '0.2.0', body)).toBe(
      "Pictus 0.2.0 is available. You have 0.1.0.\n\nWhat's new:\n- Faster export",
    );
  });

  it('cuts very long notes', () => {
    const text = updateMessage('0.1.0', '0.2.0', 'x'.repeat(MAX_NOTES_CHARS + 50));
    expect(text.endsWith(`${'x'.repeat(MAX_NOTES_CHARS)}…`)).toBe(true);
  });
});
