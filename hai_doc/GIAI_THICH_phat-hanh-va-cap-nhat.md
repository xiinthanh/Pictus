# What we built: releases and automatic updates for Pictus (plain-language explanation)

Written 2026-12-21, for someone who has never programmed. Branch `feat/release-updater`
(a **branch** is a separate copy of the project's history where you can make changes without
touching the main version, like a design option in Revit).

---

## 1. The big picture

**Before:** to give Pictus to someone, you built an installer (a `setup.exe` file that copies the
program onto a computer) and sent it. When you fixed a bug, every user had to download the new
installer again by hand. Most never would.

**Now:** it works like a drawing revision that reaches every site office by itself.

1. You decide "this is version 0.2.0" and write a short "what's new" text.
2. GitHub (the website where the project's code is stored) builds the installer for you,
   **signs** it, and puts it in a **draft release** (a release page only you can see).
3. You run one check command. If it says OK, you click **Publish**.
4. Every installed copy of Pictus checks GitHub when it starts. It sees 0.2.0, shows
   "Pictus 0.2.0 is available", downloads it, asks the user to save their model, installs it,
   and opens again.

**Signing** = stamping the installer with a secret stamp only you own. Every Pictus copy holds
the matching public "stamp shape" and refuses any update whose stamp doesn't match. So even if
someone broke into the download site, they could not push a fake update. (Like a P.E. seal on
drawings: anyone can check it, only you can apply it.)

The stamp comes in two halves:
- **Private key** = the seal itself. Secret. Lives only on your computer (`C:\Users\Admin\.tauri\pictus.key`)
  and in GitHub's locked storage for secrets. **If you lose it, installed copies can never update again.**
- **Public key** = the picture of the seal. Not secret. It is written inside Pictus so it can check stamps.

This is the same idea as your other program, Elpita, but Elpita had to build its update system
by hand. Pictus is built with **Tauri** (a toolkit for making desktop apps out of web pages), and
Tauri offers a ready-made, official update part, so we used that.

---

## 2. Words you'll see

| Word | Meaning |
|---|---|
| **Version** (0.2.0) | Three numbers: big change . new feature . bug fix. Must always go up. |
| **Tag** | A label stuck on one exact moment of the project ("this is v0.2.0"). Pushing a tag starts the release build. |
| **Push** | Upload your changes from your computer to GitHub. |
| **Workflow** | A recipe GitHub runs automatically on its own computers (build, test, upload). |
| **Release / draft** | A download page on GitHub. A draft is hidden; publishing makes it public. |
| **`latest.json`** | A tiny file in each release saying "newest version is X, here's the installer link and its stamp". Installed copies read this. |
| **Plugin** | A ready-made add-on part, like a family you load from a library instead of modelling it. |
| **Dependency** | An outside part the project uses (plugins are dependencies). |
| **Script** | A small program you run by typing one command. |
| **Test** | A small program that checks another program gives the right answer. Like an inspection checklist. |
| **Commit** | Saving a set of changes into the project history, with a message. Nothing is committed yet. |

---

## 3. File by file

Paths are relative to the project folder. "How to check" tells you what to look at or run yourself.
Commands are typed into a terminal (the black text window; in VS Code: **Terminal → New Terminal**)
inside the folder `D:\004. PERSONAL PROJECT\Pictus-release`.

### 3.1 The app's settings

**[src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json)**: Pictus's main settings sheet.
- *Changed:* added an `updater` section containing the public key (the long text starting `dW50…`),
  the web address where `latest.json` lives, and "install quietly with a small progress window" (`passive`).
- *Why:* this is how Pictus knows where to look for updates and how to verify them.
- *Check:* open the file, find `"plugins"`. The address should be
  `https://github.com/xiinthanh/Pictus/releases/latest/download/latest.json`.

**[src-tauri/tauri.release.conf.json](../src-tauri/tauri.release.conf.json)** (new): a small extra settings sheet.
- *Changed:* one switch: "also produce the signed update files".
- *Why:* that switch needs the private key. If it were in the main settings, every teammate's
  build would fail because they don't have your key. So only GitHub's release recipe uses this extra sheet.
- *Check:* it's 6 lines; you'll see `createUpdaterArtifacts: true`.

**[src-tauri/capabilities/default.json](../src-tauri/capabilities/default.json)**: the list of what the app's screen is allowed to do.
- *Changed:* added "may check/download/install updates" and "may restart the app".
- *Why:* Tauri blocks everything not on this list, for safety. Like site access permits.

### 3.2 The Rust part (the engine under the hood)

Pictus has two halves: the screen you see (written in **TypeScript**, a language for web pages)
and a small engine (written in **Rust**, a language for fast, safe programs) that talks to Windows.

**[src-tauri/Cargo.toml](../src-tauri/Cargo.toml)**: the engine's list of outside parts.
- *Changed:* added `tauri-plugin-updater` (does the update work) and `tauri-plugin-process` (can restart the app).

**[src-tauri/src/lib.rs](../src-tauri/src/lib.rs)**: where the engine starts.
- *Changed:* two lines that switch those two plugins on.

**[src-tauri/Cargo.lock](../src-tauri/Cargo.lock)** and **[pnpm-lock.yaml](../pnpm-lock.yaml)**: **lockfiles**,
auto-written lists of the exact version of every part, so every computer builds the same thing.
- *Changed:* new entries for the new plugins. (I removed some unrelated lines the tool had
  deleted by itself, so the change stays limited to what we need.)

**[package.json](../package.json)**: the screen side's list of outside parts.
- *Changed:* the screen-side halves of the same two plugins.

### 3.3 What the user sees

**[src/lib/updates.ts](../src/lib/updates.ts)** (new): the whole update conversation with the user.
- *What it does, step by step:*
  1. Ask GitHub "is there something newer?" (gives up after 10 seconds).
  2. If yes: show the version numbers and the "what's new" text, with **Later / Download**.
  3. Download, showing "Downloading update… 42%" at the bottom of the window. You can keep working.
     The stamp is checked when the download finishes.
  4. Ask **Later / Install now**. If Later, it remembers the downloaded file for this session.
  5. On Install now: ask to save unsaved changes (the same question as when closing Pictus).
     Cancel = nothing is installed. Then the installer runs, Pictus closes, and it reopens updated.
- *Quiet at startup:* when started automatically, it never shows "you're up to date" or error
  pop-ups. Problems only appear briefly in the status bar. It also won't pop up over another open dialog.
- *Why it waits for "save":* so nobody loses work. While installing, the AI connection is blocked
  from editing the model (same protection used when opening/saving files).

**[src/lib/core/update.ts](../src/lib/core/update.ts)** (new): small calculation helpers with no screen or internet involved.
- Turns download pieces into a percentage (never shows 100% until really finished).
- Builds the message text, cuts very long notes, and removes the "how to install" lines meant
  only for the GitHub page (everything after the hidden line `<!-- install -->`).
- *Why separate:* pure calculations can be tested automatically, without internet.

**[src/lib/ui/MenuBar.svelte](../src/lib/ui/MenuBar.svelte)**: the top menu bar.
- *Changed:* a new **Help** menu with **Check for updates…**.

**[src/routes/+page.svelte](../src/routes/+page.svelte)**: the main window.
- *Changed:* 3 seconds after Pictus opens, run the quiet check. Skipped while developing
  (`pnpm tauri dev`), so you aren't bothered while working on the code.

**[src/lib/actions.ts](../src/lib/actions.ts)**: file open/save logic.
- *Changed:* one word (`export`), so the update code can reuse the existing "block the AI while busy" protection.

### 3.4 The release recipe on GitHub

**[.github/workflows/release.yml](../.github/workflows/release.yml)**: the recipe GitHub runs when you push a tag like `v0.2.0`.
It already existed (it built installers). New steps:
1. **Read release notes:** takes the text from `RELEASE_NOTES.md`. Stops with a clear message if the
   file's first line isn't `# Pictus 0.2.0` (catches "forgot to write the notes").
2. **Check the signing key is set:** stops immediately if the secret key wasn't added to GitHub.
3. **Build:** now signs the installer and uploads `latest.json` and the stamp files (`.sig`).
   Updates use the `setup.exe` installer, never the `.msi` (the other installer type, which would
   install a second copy beside the first).
- *Check:* after pushing a tag, open the repository on GitHub → **Actions** tab → the "Release" run. Green = OK.

### 3.5 Helper scripts (you run these by hand)

**[scripts/bump-version.mjs](../scripts/bump-version.mjs)** (new): changes the version number everywhere at once.
- The version lives in 4 files; forgetting one used to break the release. This does all 4,
  refuses a number that isn't higher (old copies would ignore it), and creates `RELEASE_NOTES.md`.
- *Check it yourself (changes nothing):*
  ```
  node scripts/bump-version.mjs 0.2.0 --dry-run
  ```
  You should see 4 lines like `package.json: 0.1.0 -> 0.2.0` and `Dry run: nothing written.`

**[scripts/verify-release.mjs](../scripts/verify-release.mjs)** (new): inspects a draft release before you publish.
- Checks the version matches, the notes aren't empty, the link points to the right installer,
  the stamp files match, and **the stamp was made with the key Pictus trusts** (catches a wrong key
  stored on GitHub, the most likely silent mistake).
- *Use:* `node scripts/verify-release.mjs v0.2.0` → `OK…` means publish; `Do not publish…` lists what's wrong.

**[scripts/release-lib.mjs](../scripts/release-lib.mjs)** (new): the actual checking rules used by both scripts,
kept separate so the tests can check them.

### 3.6 Tests (automatic inspections)

**[tests/update.test.ts](../tests/update.test.ts)** (new, 8 checks): percentages, the "never 100% too early" rule,
message text, removing install lines, cutting long notes.

**[tests/release.test.ts](../tests/release.test.ts)** (new, 15 checks): the release checker catches a wrong key,
wrong version, `.msi` instead of `setup.exe`, missing files, broken stamps; the version script compares numbers
correctly (`0.10.0` is newer than `0.9.0`) and edits only the right line in each file.

- *Run all tests yourself:*
  ```
  pnpm test
  ```
  The last lines should say `Tests  198 passed (198)`.

### 3.7 Small rule change

**[eslint.config.js](../eslint.config.js)**: settings for **lint** (an automatic style checker that also catches common mistakes).
- *Changed:* scripts in `scripts/` are allowed to print text, because printing is their job.
  Normal app code is still not allowed to leave debug messages behind.

### 3.8 Documents

- **[hai_doc/QUY_TRINH_PHAT_HANH.md](QUY_TRINH_PHAT_HANH.md)** (new, Vietnamese): the full release procedure, key handling, troubleshooting.
- **[CONTRIBUTING.md](../CONTRIBUTING.md)** §5 (English, for the team): the short 5-step release checklist.

---

## 4. Outside the project folder

- `C:\Users\Admin\.tauri\pictus.key`: private key (secret).
- `C:\Users\Admin\.tauri\pictus.key.password`: its password (secret).
- `C:\Users\Admin\.tauri\pictus.key.pub`: public key (already copied into `tauri.conf.json`).

**To do:** copy these 3 files to a safe place (USB stick, password manager). Never put them in the project, a chat, or an email.

---

## 5. How to check everything yourself

| What | Command or action | Good result |
|---|---|---|
| Automatic tests | `pnpm test` | `198 passed` |
| Engine tests | `cd src-tauri` then `cargo test` | `test result: ok. 10 passed` |
| Style checker | `pnpm lint` | no `error` lines |
| Type checker (catches mismatched data) | `pnpm check` | `0 ERRORS` |
| Version script | `node scripts/bump-version.mjs 0.2.0 --dry-run` | 4 arrow lines + "nothing written" |
| See the menu | `pnpm tauri dev`, then click **Help** | "Check for updates…" appears |
| See every change | `git diff --stat` | the list of files above |

Already checked on 2026-12-21: all of the above passed. A signed installer was built on this
computer exactly the way GitHub will, and its stamp matched the key inside Pictus.

**Not yet checked (only possible after the first real release):** an old installed Pictus
actually updating itself and reopening. That's step 7 in `QUY_TRINH_PHAT_HANH.md`.

---

## 6. What's still needed before the first release

1. Back up the 3 key files.
2. The repository owner (`xiinthanh`, who has admin rights) adds 2 **secrets** (locked values GitHub
   gives to the recipe but never shows): `TAURI_SIGNING_PRIVATE_KEY` (content of `pictus.key`) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (content of `pictus.key.password`).
3. Save (commit) and upload (push) this branch, then merge it into `main` (combine it into the main version) through a pull request.
4. Follow the release steps in CONTRIBUTING §5.
