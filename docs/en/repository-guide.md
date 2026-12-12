<!--
  @file repository-guide.md
  @description How the two-repository model works, language policy, and the release checklist
  @version 1.0.0
-->
# Repository guide

This document is the source of truth for **how the repository is organised**. The architecture
document explains how the app is built; this one explains how the *repository itself* is run.

## 1. Two repositories, one source of truth

Note 𝗫 keeps two repository shapes with deliberately different jobs:

| | Local working repo | GitHub release repo |
|---|---|---|
| Audience | The maintainers, during development | Contributors and end users |
| Contains | Everything: local paths, throwaway scripts, experiment branches, analysis output | A clean, reproducible subset: source, bilingual docs, build files, CI, licence |
| Editing | Edit freely; this is the source of truth | **Never edit by hand** — it is a generated artefact |
| Path sensitivity | May contain machine-specific absolute paths | Must contain zero machine-specific absolute paths |

The release repository is produced by a one-way export:

```sh
python3 scripts/export_release_repo.py --out /path/to/note-x-github --verify
```

`export_release_repo.py` uses an **allow-list** of top-level entries (`RELEASE_INCLUDE`) and a
deny-list of paths and suffixes (`RELEASE_EXCLUDE`, `EXCLUDE_SUFFIXES`). Because the list is an
allow-list, a new local artefact can never leak into the release by accident. `--verify` re-runs
every repository check on the exported copy so a bad export cannot be published.

Rules:

1. All changes land in the local working repo first.
2. Re-run the export after every change that should reach GitHub.
3. Never push a hand-edited commit to the release repository; regenerate it instead.

## 2. Language policy (Chinese baseline + four translations)

The **app** ships in five languages, all first-class: Simplified Chinese (`zh-CN`, baseline),
English (`en`), Japanese (`ja`), Russian (`ru`) and Traditional Chinese (`zh-TW`). The
**documentation** is bilingual (Chinese + English). A feature is not done until it is usable in
every supported app language and documented in both documentation languages.

| Layer | Chinese source | Translation counterpart | Guard |
|---|---|---|---|
| Product docs | `README.zh-CN.md`, `docs/zh-CN/*.md` | `README.md`, `docs/en/*.md` | `scripts/check_docs.py` (pairing) |
| Contributing / policies | `*.zh-CN.md` | `*.md` | `scripts/check_docs.py` (pairing) |
| Frontend UI | Chinese literals in HTML/JS | `i18n/{en,ja,ru,zh-TW}.json` → `i18n/{en,ja,ru,zh-TW}.js` | `scripts/i18n_build.py --check` |
| Frontend hard-coded strings | — | baseline snapshot | `scripts/i18n_audit.py --check` |
| Native UI | `res/values/strings.xml` | `res/values-{en,ja,ru,zh-TW}/strings.xml` | `scripts/check_native_i18n.py --check` |

Consequences:

- Every user-facing string must live in a resource file, never inline in code. The native layer
  forbids Chinese literals in Kotlin outright; the web layer audits them against a baseline.
- `values` and `values-en`/`values-ja`/`values-ru`/`values-zh-TW` must have identical
  `<string name>` keys. `check_native_i18n.py` fails on a missing key so a translated build can
  never silently fall back to Chinese.
- Language selection is `auto | zh-CN | en | ja | ru | zh-TW`; `auto` follows the system locale.
  `i18nBoot.js` resolves the first-frame language from a plaintext preference (`yunji.lang`) so
  the UI does not flash the wrong language; the authoritative value remains
  `settings.language` (`js/core/i18n.js:setLanguage`).
- The language selector always shows endonyms (简体中文 / English / 日本語 / Русский / 繁體中文)
  so users can find their language from any current UI language. The full contributor flow for
  editing or adding a language is in `docs/en/development.md` §10.

## 3. Self-check suite

All checks run in CI on every push and pull request, and locally with one command each:

```sh
python3 scripts/check_docs.py             # Markdown links, doc pairs, file headers
python3 scripts/i18n_build.py --check     # Translation coverage must be 100%
python3 scripts/i18n_audit.py --check     # Hard-coded strings match the baseline
python3 scripts/check_native_i18n.py --check  # Kotlin literals + values/values-en parity
./gradlew assembleDebug                   # Debug build
```

`scripts/export_release_repo.py --verify` runs the four Python checks on the exported copy.
CI wiring lives in `.github/workflows/build.yml` (jobs `docs` and `build`).

## 4. Adding a feature — the review checklist

1. Update the docs for **both** languages in the same commit.
2. Add every new visible string to the i18n resources (`en.json` for the web layer, both
   `strings.xml` files for the native layer). No inline literals.
3. Run all four Python checks plus `./gradlew assembleDebug`.
4. Keep the diff reviewable; unrelated cleanups go in separate commits.
5. Re-export the release repository and confirm `--verify` passes.

## 5. What is intentionally not in the release repo

- `app/build`, `.gradle`, `.kotlin` — build output.
- `local.properties`, machine-specific signing paths — local configuration.
- Python caches (`__pycache__/`), temporary drafts, analysis notes — working artefacts.
- Signing material. Release signing is configured through the `NOTEX_KEYSTORE`,
  `NOTEX_STOREPASS` and `NOTEX_KEYPASS` environment variables; no keystore is committed.

Fonts under `app/src/main/assets/asset/` **are** included: CSS and `webapp.json` reference them,
and a fresh clone must build into a usable APK without extra downloads.
