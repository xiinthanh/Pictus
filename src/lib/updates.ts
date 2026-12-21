import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { confirmDiscard, whileBusy } from '$lib/actions';
import { NO_PROGRESS, nextProgress, progressText, updateMessage } from '$lib/core/update';
import { errorText } from '$lib/platform/files';
import { app } from '$lib/state/app.svelte';

const CHECK_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const STATUS_MS = 8000;
const RETRY_HINT = 'You can try again from Help → Check for updates.';

/** Downloaded and signature-checked, waiting until the user is ready to restart. */
let readyUpdate: Update | null = null;
let isRunning = false;

/**
 * Startup checks stay quiet: no dialog when up to date or offline, and no dialog
 * over another one (a second app.ask would orphan the first prompt).
 */
export async function checkForUpdates(isManual: boolean): Promise<void> {
  if (isRunning) {
    if (isManual) app.flash('Already checking for updates');
    return;
  }
  isRunning = true;
  try {
    if (readyUpdate) return await offerInstall(readyUpdate);
    const update = await findUpdate(isManual);
    if (!update) return;
    if (!isManual && (app.confirm || app.dialog)) {
      app.flash(`Pictus ${update.version} is available — Help → Check for updates`, STATUS_MS);
      return;
    }
    await offerDownload(update);
  } finally {
    isRunning = false;
  }
}

async function findUpdate(isManual: boolean): Promise<Update | null> {
  try {
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    if (!update && isManual) await tell('No updates', `You have the latest version of Pictus (${await getVersion()}).`);
    return update;
  } catch (e) {
    if (isManual) await tell('Could not check for updates', errorText(e));
    else app.flash(`Could not check for updates: ${errorText(e)}`, STATUS_MS);
    return null;
  }
}

async function offerDownload(update: Update): Promise<void> {
  const choice = await app.ask('Update available', updateMessage(update.currentVersion, update.version, update.body), [
    { id: 'cancel', label: 'Later' },
    { id: 'download', label: 'Download', isPrimary: true },
  ]);
  if (choice !== 'download') return;
  let progress = NO_PROGRESS;
  try {
    await update.download(
      (e) => {
        progress = nextProgress(progress, e);
        app.flash(progressText(progress), STATUS_MS);
      },
      { timeout: DOWNLOAD_TIMEOUT_MS },
    );
  } catch (e) {
    await tell('Could not download the update', `${errorText(e)}\n\n${RETRY_HINT}`);
    return;
  }
  readyUpdate = update;
  await offerInstall(update);
}

async function offerInstall(update: Update): Promise<void> {
  const choice = await app.ask(
    'Install update',
    `Pictus ${update.version} is ready. Pictus will close, install it and open again.`,
    [
      { id: 'cancel', label: 'Later' },
      { id: 'install', label: 'Install now', isPrimary: true },
    ],
  );
  if (choice !== 'install') {
    app.flash('Update ready — install it from Help → Check for updates', STATUS_MS);
    return;
  }
  // Busy from the unsaved-work question to the installer start, so no AI edit lands in between.
  await whileBusy(async () => {
    if (!(await confirmDiscard())) return;
    try {
      // On Windows the installer starts and Pictus exits inside install(); relaunch covers other systems.
      await update.install();
      await relaunch();
    } catch (e) {
      await tell('Could not install the update', `${errorText(e)}\n\n${RETRY_HINT}`);
    }
  });
}

async function tell(title: string, message: string): Promise<void> {
  await app.ask(title, message, [{ id: 'ok', label: 'OK', isPrimary: true }]);
}
