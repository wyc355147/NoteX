# NoteX for Android

A local-first, privacy-focused notes and mail application for Android.

[![Platform](https://img.shields.io/badge/platform-Android-3DDC84)](https://www.android.com)
[![minSdk](https://img.shields.io/badge/minSdk-24-blue)](https://developer.android.com)
[![targetSdk](https://img.shields.io/badge/targetSdk-35-blue)](https://developer.android.com)
[![License](https://img.shields.io/badge/license-GPL--3.0-orange)](LICENSE)
[![Build](https://github.com/wyc355147/NoteX/actions/workflows/build.yml/badge.svg)](https://github.com/wyc355147/NoteX/actions/workflows/build.yml)

## Features

- **Notes** — Markdown editing with a live preview, tags, colors, pinning, and archiving.
- **Mail** — in-app mail with unread tracking, selection actions, and message reading.
- **Privacy Space** — separate protected space with its own notes, mail, locked by password/biometrics.
- **Backup & Restore** — encrypted whole-space import/export, plus settings import/export.
- **Trash** — soft-delete with retention control and one-tap recovery.
- **Privacy-first** — no accounts, no analytics, no network traffic; everything stays on device.

## Architecture

A clean multi-module Android project (Kotlin + Kotlin DSL):

| Module | Role |
| --- | --- |
| `app` | Application shell: MainActivity, WebView host, activity result / picker launcher |
| `core:common` | Shared primitives (results, dispatchers, common helpers) |
| `core:model` | Domain models (`Note`, `Tag`, `Mail`, `Settings`, …) |
| `core:database` | Room database, entities, DAOs (the single data layer) |
| `core:crypto` | Key management (Android Keystore KBKDF), XXTEA, backup codecs |
| `core:storage` | File storage / asset storage services |
| `core:security` | App lock, privacy space gating, auth state |
| `data` | Repositories implementing the domain interfaces |
| `domain` | Use cases and repository interfaces |
| `feature:*` | Native feature screens (currently thin; migration in progress) |
| `webview` | The JS bridge host and native-call routing |
| `i18n` | In-app localization resources (zh-CN, en, ja, ru, zh-TW) |
| `nativeui` | Shared native UI utilities (blur, theme tokens) |
| `engine` | Markdown engine and rendering primitives |

The current display layer is a WebView for the note list, editor, settings, etc.; the JS bridge contract lives in [bridge contract](docs/en/bridge-contract.md).

> The 30+ interface API contract (`docs/en/bridge-contract.md`) is being reorganized into 32 domain contracts with explicit permission levels, error codes, and response shapes. See the contract document for the live status.

## Build

Requirements: Android SDK (compileSdk 35), JDK 21, Gradle 8.11.1. An ARM (aarch64) Android device with Termux-compatible environment is supported by the on-device toolchain used during development.

```bash
./gradlew assembleDebug        # debug
./gradlew assembleRelease      # release (needs signing config)
./gradlew testDebugUnitTest    # unit tests
```

On-device builds in this project use the local toolchain and helper scripts (see `migration/tools/build.sh` in the workspace, if present). CI builds `assembleDebug` on GitHub Actions.

## Testing

Unit tests use JUnit 4 + Robolectric + MockK (see `docs/en/development.md`). Domain/migration tests live next to the code; the vault migration path has regression tests for its golden vectors.

## Documentation

- [architecture](docs/en/architecture.md) — architecture and migration plan (9 phases)
- [bridge contract](docs/en/bridge-contract.md) — JS bridge contract (32 interfaces)
- [development conventions](docs/en/development.md) — engineering conventions
- CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, CHANGELOG.md

## Download

Grab the latest APK from [GitHub Releases](https://github.com/wyc355147/NoteX/releases).

## Languages

简体中文 · 繁體中文 · English · 日本語 · Русский — switch in **Settings → Appearance → Language**
or on the first onboarding step. The UI, notifications, agreements, and seed mail are all localised;
user content (note bodies, titles) is never translated.

## Project structure

```
app/                        Application shell (Kotlin): MainActivity, WebView host, pickers
core/                       Shared Kotlin modules: database, designsystem, ui
data/                       Repositories, migration, backup services
domain/                     Use cases and models
webview/                    Bridge, assets, native gateway
feature/                    Feature modules (settings, lock, privacy, vault)
assets/                     Frontend (HTML/CSS/JS) shipped inside the APK
docs/                       Bilingual engineering docs
i18n/                       Translation key tables (JSON source)
scripts/                    Build helpers and repository self-checks
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, conventions, quality gates, and review focus.
All contributors are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Third-party components

| Component | Use | License |
| --- | --- | --- |
| [markdown-it](https://github.com/markdown-it/markdown-it) | Markdown rendering | MIT |
| [LXGW WenKai](https://github.com/lxgw/LxgwWenKai) | Body text font | SIL Open Font License 1.1 |
| [MiSans](https://hyperos.mi.com/font) | UI font | MiSans font license |

The full list is in [`docs/en/third-party.md`](docs/en/third-party.md) and the in-app **Open-source
licenses** page.

## Acknowledgements

Thanks to everyone who reported issues, suggested improvements, or contributed code.

## License

NoteX is licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE).

You may use, modify and redistribute the project freely; if you distribute a modified version it must also be open-sourced under GPL-3.0.
