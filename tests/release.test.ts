import { describe, expect, it } from 'vitest';
import {
  checkRelease,
  isNewer,
  keyIdOf,
  notesFor,
  replaceVersion,
  VERSION_FILES,
  WINDOWS_KEY,
} from '../scripts/release-lib.mjs';

/** Builds a Tauri-style key or signature: base64 of "comment\n" + base64(2 alg bytes + 8 id bytes + payload). */
function minisign(keyIdHex: string, payloadBytes: number): string {
  const id = (keyIdHex.match(/../g) ?? []).map((h) => parseInt(h, 16));
  const raw = [...'Ed'].map((c) => c.charCodeAt(0)).concat(id, new Array<number>(payloadBytes).fill(7));
  return btoa(`untrusted comment: test\n${btoa(String.fromCharCode(...raw))}\n`);
}

const TRUSTED_ID = '0102030405060708';
/** How keyIdOf prints TRUSTED_ID: minisign stores ids little-endian. */
const TRUSTED_SHOWN = '0807060504030201';
const PUBKEY = minisign(TRUSTED_ID, 32);
const SIG = minisign(TRUSTED_ID, 64);
const FILE = 'Pictus_0.2.0_x64-setup.exe';

const RELEASE_URL = 'https://github.com/xiinthanh/Pictus/releases/download/v0.2.0';

interface Variant {
  version?: string;
  notes?: string;
  file?: string;
  signature?: string;
  hasWindows?: boolean;
  assetNames?: string[];
  sigs?: Record<string, string>;
}

function release(v: Variant = {}) {
  const file = v.file ?? FILE;
  const signature = v.signature ?? SIG;
  const platforms: Record<string, { url: string; signature: string }> =
    v.hasWindows === false ? {} : { [WINDOWS_KEY]: { url: `${RELEASE_URL}/${file}`, signature } };
  return {
    tag: 'v0.2.0',
    manifest: {
      version: v.version ?? '0.2.0',
      notes: v.notes ?? '- Faster export',
      platforms,
    },
    assetNames: v.assetNames ?? [file, `${file}.sig`, 'latest.json'],
    sigs: v.sigs ?? { [`${file}.sig`]: signature },
    pubkey: PUBKEY,
  };
}

describe('verify-release', () => {
  it('accepts a complete release signed with the trusted key', () => {
    expect(checkRelease(release())).toEqual([]);
  });

  it('reads the key id from a key and from a signature', () => {
    expect(keyIdOf(PUBKEY)).toBe(TRUSTED_SHOWN);
    expect(keyIdOf(SIG)).toBe(TRUSTED_SHOWN);
  });

  it('rejects a signature from another key', () => {
    const r = release({ signature: minisign('ffffffffffffffff', 64) });
    expect(checkRelease(r)).toEqual([`Signed with key FFFFFFFFFFFFFFFF, but the app trusts key ${TRUSTED_SHOWN}`]);
  });

  it('rejects a version that does not match the tag', () => {
    expect(checkRelease(release({ version: '0.1.9' }))).toEqual(['latest.json version is "0.1.9", expected "0.2.0"']);
  });

  it('rejects an MSI installer', () => {
    const msi = 'Pictus_0.2.0_x64_en-US.msi';
    expect(checkRelease(release({ file: msi }))).toEqual([`Installer ${msi} is not the NSIS _x64-setup.exe`]);
  });

  it('rejects a missing installer, signature file or notes', () => {
    expect(checkRelease(release({ notes: '', assetNames: [], sigs: {} }))).toEqual([
      'latest.json has no release notes',
      `Installer ${FILE} is not among the release assets`,
      `Signature file ${FILE}.sig is missing`,
    ]);
  });

  it('rejects a .sig file that differs from latest.json', () => {
    const r = release({ sigs: { [`${FILE}.sig`]: minisign(TRUSTED_ID, 63) } });
    expect(checkRelease(r)).toEqual([`latest.json signature differs from ${FILE}.sig`]);
  });

  it('rejects a manifest without a Windows entry', () => {
    expect(checkRelease(release({ hasWindows: false }))).toEqual([`latest.json has no "${WINDOWS_KEY}" entry`]);
  });

  it('reports a malformed signature instead of crashing', () => {
    expect(checkRelease(release({ signature: 'not-a-signature' }))).toEqual([
      'Could not read the signature or public key: Not a minisign key or signature',
    ]);
  });
});

describe('bump-version', () => {
  const [pkg, conf, cargo, lock] = VERSION_FILES;

  it('compares X.Y.Z numerically', () => {
    expect(isNewer('0.10.0', '0.9.0')).toBe(true);
    expect(isNewer('1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
  });

  it('changes only the first version in JSON files', () => {
    const text = '{\n  "version": "0.1.0",\n  "deps": { "version": "9.9.9" }\n}';
    expect(replaceVersion(text, pkg.pattern, '0.2.0', pkg.path)).toEqual({
      text: '{\n  "version": "0.2.0",\n  "deps": { "version": "9.9.9" }\n}',
      old: '0.1.0',
    });
    expect(replaceVersion(text, conf.pattern, '0.2.0', conf.path).old).toBe('0.1.0');
  });

  it("changes the package version in Cargo.toml, not a dependency's", () => {
    const text = '[package]\nname = "pictus"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1" }\n';
    expect(replaceVersion(text, cargo.pattern, '0.2.0', cargo.path).text).toBe(
      '[package]\nname = "pictus"\nversion = "0.2.0"\n\n[dependencies]\nserde = { version = "1" }\n',
    );
  });

  it("changes pictus's entry in Cargo.lock only", () => {
    const text = '[[package]]\nname = "pico"\nversion = "0.1.0"\n\n[[package]]\nname = "pictus"\nversion = "0.1.0"\n';
    expect(replaceVersion(text, lock.pattern, '0.2.0', lock.path).text).toBe(
      '[[package]]\nname = "pico"\nversion = "0.1.0"\n\n[[package]]\nname = "pictus"\nversion = "0.2.0"\n',
    );
  });

  it('fails clearly when a file has no version line', () => {
    expect(() => replaceVersion('{}', pkg.pattern, '0.2.0', 'package.json')).toThrow(
      /No version line found in package.json/,
    );
  });

  it('keeps notes already written for the version and restarts stale ones', () => {
    expect(notesFor('# Pictus 0.2.0\n\n- New\n', '0.2.0')).toBe('# Pictus 0.2.0\n\n- New\n');
    expect(notesFor('# Pictus 0.1.0\n\n- Old\n', '0.2.0')).toBe('# Pictus 0.2.0\n\n-\n');
    expect(notesFor('', '0.2.0')).toBe('# Pictus 0.2.0\n\n-\n');
  });
});
