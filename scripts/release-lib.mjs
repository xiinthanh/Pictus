// Pure release checks shared by bump-version.mjs and verify-release.mjs. No Node APIs here,
// so tests/release.test.ts can type-check it (the app has no @types/node).

export const REPO = 'xiinthanh/Pictus';
export const NOTES_FILE = 'RELEASE_NOTES.md';
/** The key latest.json uses for Windows 64-bit; the app asks for exactly this one. */
export const WINDOWS_KEY = 'windows-x86_64';
export const SETUP_SUFFIX = '_x64-setup.exe';
/** Stable versions only: the updater has one channel. */
export const VERSION_RE = /^\d+\.\d+\.\d+$/;
const KEY_ID_START = 2;
const KEY_ID_END = 10;

/** Each file's version line, matched on its first occurrence so other entries stay untouched. */
export const VERSION_FILES = [
  { path: 'package.json', pattern: /("version":\s*")([^"]+)(")/ },
  { path: 'src-tauri/tauri.conf.json', pattern: /("version":\s*")([^"]+)(")/ },
  { path: 'src-tauri/Cargo.toml', pattern: /^(version\s*=\s*")([^"]+)(")/m },
  { path: 'src-tauri/Cargo.lock', pattern: /(name = "pictus"\r?\nversion = ")([^"]+)(")/ },
];

/**
 * @param {string} a
 * @param {string} b
 * @returns {boolean} true when a is a later X.Y.Z than b
 */
export function isNewer(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

/**
 * @param {string} text
 * @param {RegExp} pattern
 * @param {string} version
 * @param {string} path
 * @returns {{ text: string, old: string }}
 */
export function replaceVersion(text, pattern, version, path) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`No version line found in ${path}; expected it to match ${pattern}`);
  return { text: text.replace(pattern, `$1${version}$3`), old: match[2] };
}

/**
 * Keeps notes already written for this version; otherwise starts a fresh page.
 * @param {string} text
 * @param {string} version
 */
export function notesFor(text, version) {
  const heading = `# Pictus ${version}`;
  if (text.split(/\r?\n/, 1)[0] === heading) return text;
  return `${heading}\n\n-\n`;
}

/**
 * Tauri keys and signatures are base64 of a two-line minisign text; bytes 2..10 of the
 * second line's base64 are the key id. Matching ids prove the release was signed with
 * the key whose public half the app trusts.
 * @param {string} encoded
 * @returns {string} key id as upper-case hex, as minisign prints it
 */
export function keyIdOf(encoded) {
  const raw = decodeKeyLine(encoded);
  if (raw.length < KEY_ID_END) throw new Error('Not a minisign key or signature');
  // Stored little-endian; reversed so it reads like minisign's "public key: 87C8…" comment.
  const bytes = [...raw.slice(KEY_ID_START, KEY_ID_END)].reverse();
  return bytes
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/**
 * The raw bytes (as a binary string) of a minisign text's second line, or '' if it isn't one.
 * @param {string} encoded
 */
function decodeKeyLine(encoded) {
  try {
    return atob((atob(encoded.trim()).split('\n')[1] ?? '').trim());
  } catch {
    // atob throws on non-base64 input; the caller reports that as "not a key".
    return '';
  }
}

/**
 * @typedef {{ url?: string, signature?: string }} PlatformEntry
 * @typedef {{ version?: string, notes?: string, platforms?: Record<string, PlatformEntry> }} Manifest
 * @typedef {{ tag: string, manifest: Manifest, assetNames: string[], sigs: Record<string, string>, pubkey: string }} Release
 */

/**
 * @param {Release} release
 * @returns {string[]} problems; empty means the release is safe to publish
 */
export function checkRelease({ tag, manifest, assetNames, sigs, pubkey }) {
  const problems = [];
  const version = tag.replace(/^v/, '');
  if (manifest.version !== version)
    problems.push(`latest.json version is "${manifest.version}", expected "${version}"`);
  if (!(manifest.notes ?? '').trim()) problems.push('latest.json has no release notes');
  const windows = manifest.platforms?.[WINDOWS_KEY];
  if (!windows) return [...problems, `latest.json has no "${WINDOWS_KEY}" entry`];

  const url = windows.url ?? '';
  const signature = (windows.signature ?? '').trim();
  const file = decodeURIComponent(url.split('/').pop() ?? '');
  if (!url.startsWith(`https://github.com/${REPO}/releases/download/${tag}/`)) {
    problems.push(`Installer URL ${url} is not under this release (${tag})`);
  }
  if (!file.endsWith(SETUP_SUFFIX)) problems.push(`Installer ${file} is not the NSIS ${SETUP_SUFFIX}`);
  if (!assetNames.includes(file)) problems.push(`Installer ${file} is not among the release assets`);

  const sig = sigs[`${file}.sig`];
  if (sig === undefined) problems.push(`Signature file ${file}.sig is missing`);
  else if (sig.trim() !== signature) problems.push(`latest.json signature differs from ${file}.sig`);
  try {
    const signedBy = keyIdOf(signature);
    const trusted = keyIdOf(pubkey);
    if (signedBy !== trusted) problems.push(`Signed with key ${signedBy}, but the app trusts key ${trusted}`);
  } catch (e) {
    problems.push(`Could not read the signature or public key: ${e instanceof Error ? e.message : String(e)}`);
  }
  return problems;
}
