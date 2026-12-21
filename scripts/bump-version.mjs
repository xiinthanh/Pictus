// Sets the release version everywhere the Release workflow checks it, and starts RELEASE_NOTES.md.
// Usage: node scripts/bump-version.mjs 0.2.0 [--dry-run]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNewer, NOTES_FILE, notesFor, replaceVersion, VERSION_FILES, VERSION_RE } from './release-lib.mjs';

function main(args) {
  const isDryRun = args.includes('--dry-run');
  const version = args.find((a) => !a.startsWith('--'));
  if (!version || !VERSION_RE.test(version)) {
    throw new Error(`Give the new version as X.Y.Z, e.g. node scripts/bump-version.mjs 0.2.0 (got "${version ?? ''}")`);
  }
  const updates = VERSION_FILES.map(({ path, pattern }) => ({
    path,
    ...replaceVersion(readFileSync(path, 'utf8'), pattern, version, path),
  }));
  const current = updates[0].old;
  const stale = updates.filter((u) => u.old !== current);
  if (stale.length) {
    const found = stale.map((u) => `${u.path} has ${u.old}`).join(', ');
    throw new Error(`Versions disagree: package.json has ${current}, ${found}. Fix them first.`);
  }
  if (!isNewer(version, current)) {
    throw new Error(`${version} is not newer than the current ${current}; installed copies would not update.`);
  }

  const notesBefore = existsSync(NOTES_FILE) ? readFileSync(NOTES_FILE, 'utf8') : '';
  const notes = notesFor(notesBefore, version);

  for (const u of updates) console.log(`${u.path}: ${u.old} -> ${version}`);
  console.log(`${NOTES_FILE}: ${notes === notesBefore ? 'kept' : 'started'} "# Pictus ${version}"`);
  if (isDryRun) {
    console.log('Dry run: nothing written.');
    return;
  }
  for (const u of updates) writeFileSync(u.path, u.text);
  if (notes !== notesBefore) writeFileSync(NOTES_FILE, notes);
  console.log(`Done. Write the notes in ${NOTES_FILE}, then open the "chore: release v${version}" PR.`);
}

try {
  if (!existsSync(join('src-tauri', 'tauri.conf.json'))) throw new Error('Run this from the Pictus repo root.');
  main(process.argv.slice(2));
} catch (e) {
  console.error(`bump-version: ${e.message}`);
  process.exit(1);
}
