// Checks a (draft) GitHub release before it is published, i.e. before installed copies see it.
// Usage: node scripts/verify-release.mjs v0.2.0     (needs the GitHub CLI `gh`, logged in)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRelease, REPO, SETUP_SUFFIX } from './release-lib.mjs';

const TAG_RE = /^v\d+\.\d+\.\d+$/;

function gh(args) {
  return execFileSync('gh', [...args, '-R', REPO], { encoding: 'utf8' });
}

function main(tag) {
  if (!tag || !TAG_RE.test(tag)) {
    throw new Error(`Give the tag, e.g. node scripts/verify-release.mjs v0.2.0 (got "${tag ?? ''}")`);
  }
  const info = JSON.parse(gh(['release', 'view', tag, '--json', 'assets,isDraft']));
  const assetNames = info.assets.map((a) => a.name);
  const dir = mkdtempSync(join(tmpdir(), 'pictus-release-'));
  try {
    gh(['release', 'download', tag, '-p', 'latest.json', '-p', `*${SETUP_SUFFIX}.sig`, '-D', dir]);
    const manifest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    const sigNames = assetNames.filter((n) => n.endsWith(`${SETUP_SUFFIX}.sig`));
    const sigs = Object.fromEntries(sigNames.map((n) => [n, readFileSync(join(dir, n), 'utf8')]));
    const pubkey = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
    const problems = checkRelease({ tag, manifest, assetNames, sigs, pubkey });
    console.log(`${tag}: ${info.isDraft ? 'draft' : 'PUBLISHED'}, assets: ${assetNames.join(', ')}`);
    if (problems.length) {
      console.error(`Do not publish. Problems:\n- ${problems.join('\n- ')}`);
      process.exitCode = 1;
    } else {
      console.log(`OK: latest.json ${manifest.version} points to a signed NSIS installer with the trusted key.`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  main(process.argv[2]);
} catch (e) {
  console.error(`verify-release: ${e.message}`);
  process.exit(1);
}
