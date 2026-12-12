# Roadmap: Next Stage and Next Release

- Status: maintained
- Last updated: 2026-12-13
- Purpose: track completion of the native-standardization work, remaining items and the next release goals. Task lists only; no timelines.

## 1. Current completion

| Stage | Content | Status |
| --- | --- | --- |
| 0 | Repository normalization, backup, toolchain | Done |
| 1 | Multi-module skeleton (app/webview/data/core) and CI | Done |
| 2 | Native data layer (Room/DataStore/encryption/migrator) | Done |
| 3 | Bridge protocol (`notex.*` domains) and front-end data switching | Done |
| 4 | Front-end origin migration (WebViewAssetLoader) | Done |
| 5 | Backup/search/update/app-lock/mail/statistics native work | Mostly done (see section 2) |
| 6 | Convergence and release | In progress |
| 7 | Internationalization (5 locales, front end and native) | Done |

## 2. Remaining work

### 2.1 Native wrap-up
- [ ] Backup import: verify full-import (replace mode) on device; add failure-rollback tests.
- [ ] Statistics: ledger writes vs engine consistency (unit tests exist; add device regression).
- [ ] Privacy system: assess folding it into the native data layer (today a separate front-end page).
- [ ] Mail: dual-write verification between `MailStore` and the native library (device).

### 2.2 Display layer
- [ ] Keep the editor (rich-text interaction) on front-end JS as decided; optimize performance and regress.
- [ ] i18n: Japanese/Russian/Traditional translations of the agreement body (English is done).
- [ ] TalkBack and large-font regression.

### 2.3 Quality
- [ ] CI gates: `scripts/i18n_audit.py --strict`, `check_native_i18n.py`, `check_docs.py` green.
- [ ] Device regression matrix: 4 locales × 8 pages × dialog/toast sampling.
- [ ] Performance baseline: cold start, page switching, search, backup export timings.

### 2.4 Release
- [ ] Version bump and CHANGELOG update.
- [ ] Sync the release repository (`发行/`) with the GitHub repository.
- [ ] Store assets (icon/screenshots/description) in all locales.

## 3. Next release goals

| Version | Goal |
| --- | --- |
| v2.0.0-alpha02 | Finish 2.1/2.2/2.3; device regression green; release repository open-sourced |
| v2.0.0-beta | Store readiness (assets, privacy policy link, localized description) |
| v2.0.0 | Stable release |

## 4. Risks and dependencies
- The full-import backup mode affects data safety heavily: keep dual-write checks and failure alerts, never delete old data automatically.
- Translating the agreement body involves document copies; keep them in sync with the real agreement text.
- Keeping the editor on JS means the front end remains the display-layer mainstay; future performance work must happen on the JS side.
